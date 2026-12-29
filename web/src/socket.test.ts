import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../server/game/protocol';
import { openRoom, retryDelay, serverOffset } from './socket';

describe('serverOffset', () => {
  it('trusts the sample with the lowest round trip', () => {
    const offset = serverOffset([
      { sent: 0, server: 9000, received: 800 },
      { sent: 1000, server: 6050, received: 1100 },
      { sent: 2000, server: 9999, received: 2400 },
    ]);
    expect(offset).toBe(5000);
  });

  it('is 0 before there is a sample', () => {
    expect(serverOffset([])).toBe(0);
  });
});

describe('retryDelay', () => {
  it.each([4403, 4404, 4409, 4429])('never comes back after %i', (code) => {
    expect(retryDelay(code, 0)).toBeNull();
  });

  it('backs off after a lost connection, up to 10 seconds', () => {
    expect([0, 1, 2, 3, 4, 5, 20].map((n) => retryDelay(1006, n))).toEqual([
      500, 1000, 2000, 4000, 8000, 10_000, 10_000,
    ]);
  });

  it('waits longer when the server is busy', () => {
    expect(retryDelay(1013, 0)).toBe(10_000);
  });
});

class FakeSocket {
  readyState = 0;
  sent: { type: string; sent?: number }[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

describe('openRoom', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
  });
  afterEach(() => vi.useRealTimers());

  function open() {
    const sockets: FakeSocket[] = [];
    const events = { onMessage: vi.fn(), onStatus: vi.fn(), onClosed: vi.fn() };
    const room = openRoom({
      create: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      ...events,
    });
    const last = () => sockets.at(-1) as FakeSocket;
    return { room, sockets, last, ...events };
  }

  it('joins first, then pings a few times, well within the rate limit', () => {
    const { last } = open();
    last().open();
    expect(last().sent[0]).toEqual({ type: 'join' });
    vi.advanceTimersByTime(2000);
    expect(last().sent.filter((m) => m.type === 'ping')).toHaveLength(5);
    expect(last().sent.length).toBeLessThan(20);
  });

  it("learns the server's clock from the pongs", () => {
    const { room, last, onMessage } = open();
    last().open();
    vi.advanceTimersByTime(100);
    last().receive({ type: 'pong', sent: 1000, server: 8050 });
    expect(room.serverNow()).toBe(1100 + 7000);
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('passes other messages on', () => {
    const { last, onMessage } = open();
    last().open();
    last().receive({ type: 'error', message: 'no clips' });
    expect(onMessage).toHaveBeenCalledWith({ type: 'error', message: 'no clips' });
  });

  it('reconnects with a growing delay and joins again', () => {
    const { sockets, last, onStatus } = open();
    last().open();
    last().drop(1006);
    expect(onStatus).toHaveBeenLastCalledWith('reconnecting');
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    last().drop(1006);
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
    last().open();
    expect(last().sent[0]).toEqual({ type: 'join' });
    expect(onStatus).toHaveBeenLastCalledWith('open');
  });

  it('gives up for good on a 44xx close and says why', () => {
    const { sockets, last, onClosed } = open();
    last().open();
    last().drop(4404, 'Room not found');
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(onClosed).toHaveBeenCalledWith('Room not found');
  });

  it('does not send while the connection is down', () => {
    const { room, last } = open();
    room.send({ type: 'next' });
    expect(last().sent).toEqual([]);
  });

  it('stays closed once the caller closes it', () => {
    const { room, sockets, last } = open();
    last().open();
    room.close();
    expect(last().closed).toBe(true);
    last().drop(1005);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});

/** One player's connection to a room: join, reconnect, and the server's clock. */
import type { ClientMessage, ServerMessage } from '../../server/game/protocol';

/** The player's clock when asking, the server's, and the player's on the answer. */
export type Sample = { sent: number; server: number; received: number };

/**
 * What to add to the player's clock to get the server's. The quickest round trip
 * leaves the least room for doubt.
 */
export function serverOffset(samples: Sample[]): number {
  let best: Sample | undefined;
  for (const sample of samples) {
    if (!best || sample.received - sample.sent < best.received - best.sent) best = sample;
  }
  return best ? best.server - (best.sent + best.received) / 2 : 0;
}

const BUSY = 1013;

/** How long to wait before reconnecting; null for a close that is final. */
export function retryDelay(code: number, attempt: number): number | null {
  if (code >= 4400 && code < 4500) return null;
  if (code === BUSY) return 10_000;
  return Math.min(500 * 2 ** attempt, 10_000);
}

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting';

/** What is used of a WebSocket. */
export type SocketLike = {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
};

export type RoomOptions = {
  create: () => SocketLike;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  /** The server will not have this player: do not come back. */
  onClosed: (reason: string) => void;
};

export type RoomSocket = {
  send(message: ClientMessage): void;
  serverNow(): number;
  close(): void;
};

const OPEN = 1;
/** Right after connecting, then now and again. The server allows 10 a second. */
const FIRST_PINGS = 5;
const PING_GAP_MS = 250;
const PING_EVERY_MS = 20_000;
const SAMPLES = 10;

export function openRoom({ create, onMessage, onStatus, onClosed }: RoomOptions): RoomSocket {
  let socket: SocketLike;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let pings: ReturnType<typeof setTimeout>[] = [];
  let samples: Sample[] = [];
  let offset = 0;
  let closed = false;

  function send(message: ClientMessage) {
    if (socket.readyState === OPEN) socket.send(JSON.stringify(message));
  }

  const ping = () => send({ type: 'ping', sent: Date.now() });

  function stopPings() {
    for (const timer of pings) clearTimeout(timer);
    pings = [];
  }

  function connect() {
    socket = create();
    socket.onopen = () => {
      onStatus('open');
      send({ type: 'join' });
      pings = Array.from({ length: FIRST_PINGS }, (_, i) => setTimeout(ping, i * PING_GAP_MS));
      pings.push(setInterval(ping, PING_EVERY_MS));
    };
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data) as ServerMessage;
      if (message.type === 'pong') {
        const sample = { sent: message.sent, server: message.server, received: Date.now() };
        samples = [...samples, sample].slice(-SAMPLES);
        offset = serverOffset(samples);
        return;
      }
      // Only a room that answers counts, so a socket closed at once still backs off.
      attempt = 0;
      onMessage(message);
    };
    socket.onclose = ({ code, reason }) => {
      stopPings();
      if (closed) return;
      const delay = retryDelay(code, attempt++);
      if (delay === null) {
        onClosed(reason);
        return;
      }
      onStatus('reconnecting');
      retry = setTimeout(connect, delay);
    };
  }

  onStatus('connecting');
  connect();

  return {
    send,
    serverNow: () => Date.now() + offset,
    close() {
      closed = true;
      clearTimeout(retry);
      stopPings();
      socket.close();
    },
  };
}

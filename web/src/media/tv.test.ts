import { describe, expect, it, vi } from 'vitest';
import { createApiLoader, playVideo, type YouTubeApi } from './tv';

type Events = ConstructorParameters<YouTubeApi['Player']>[1]['events'];

function fakeYouTube() {
  const players: FakePlayer[] = [];
  class FakePlayer {
    loadVideoById = vi.fn();
    stopVideo = vi.fn();
    destroy = vi.fn();
    events: Events;
    constructor(_element: unknown, options: { events: Events }) {
      this.events = options.events;
      players.push(this);
    }
  }
  return { api: { Player: FakePlayer } as unknown as YouTubeApi, players };
}

const element = {} as HTMLElement;
const events = () => ({ onError: vi.fn(), onBlocked: vi.fn() });
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('playVideo', () => {
  it('does not load YouTube for a song without a video', async () => {
    const load = vi.fn();
    playVideo(element, '', { load, ...events() });
    expect(load).not.toHaveBeenCalled();
  });

  it('plays the video once the player is ready, and stops it on leaving', async () => {
    const { api, players } = fakeYouTube();
    const stop = playVideo(element, 'abc', { load: async () => api, ...events() });
    await flush();
    players[0]?.events.onReady();
    expect(players[0]?.loadVideoById).toHaveBeenCalledWith('abc');
    stop();
    expect(players[0]?.stopVideo).toHaveBeenCalled();
    expect(players[0]?.destroy).toHaveBeenCalled();
  });

  it('makes no player when left before YouTube has loaded', async () => {
    const { api, players } = fakeYouTube();
    playVideo(element, 'abc', { load: async () => api, ...events() })();
    await flush();
    expect(players).toHaveLength(0);
  });

  it('leaves safely before the player is ready', async () => {
    const { api, players } = fakeYouTube();
    const stop = playVideo(element, 'abc', { load: async () => api, ...events() });
    await flush();
    Object.assign(players[0] ?? {}, { stopVideo: undefined });
    expect(stop).not.toThrow();
    players[0]?.events.onReady();
    expect(players[0]?.loadVideoById).not.toHaveBeenCalled();
  });

  it('reports a player error and blocked autoplay', async () => {
    const { api, players } = fakeYouTube();
    const heard = events();
    playVideo(element, 'abc', { load: async () => api, ...heard });
    await flush();
    players[0]?.events.onError();
    players[0]?.events.onAutoplayBlocked();
    expect(heard.onError).toHaveBeenCalled();
    expect(heard.onBlocked).toHaveBeenCalled();
  });

  it('reports YouTube not loading as an error', async () => {
    const heard = events();
    playVideo(element, 'abc', {
      load: async () => {
        throw new Error('blocked');
      },
      ...heard,
    });
    await flush();
    expect(heard.onError).toHaveBeenCalled();
  });
});

describe('createApiLoader', () => {
  function fakeWindow() {
    const scripts: { src: string; onerror: (() => void) | null; remove: () => void }[] = [];
    const win: { YT?: unknown; onYouTubeIframeAPIReady?: () => void; document: unknown } = {
      document: {
        createElement: () => ({ src: '', onerror: null, remove: vi.fn() }),
        head: { append: (script: (typeof scripts)[number]) => scripts.push(script) },
      },
    };
    return { win: win as unknown as Window, raw: win, scripts };
  }

  it('adds the script once and resolves when YouTube says it is ready', async () => {
    const { win, raw, scripts } = fakeWindow();
    const load = createApiLoader(win);
    expect(scripts).toHaveLength(0);
    const [first, second] = [load(), load()];
    expect(scripts.map((s) => s.src)).toEqual(['https://www.youtube.com/iframe_api']);
    raw.YT = { Player: 'player' };
    raw.onYouTubeIframeAPIReady?.();
    await expect(first).resolves.toEqual({ Player: 'player' });
    await expect(second).resolves.toEqual({ Player: 'player' });
  });

  it('rejects when the script cannot load, and tries again next time', async () => {
    const { win, scripts } = fakeWindow();
    const load = createApiLoader(win);
    const first = load();
    scripts[0]?.onerror?.();
    await expect(first).rejects.toThrow();
    load().catch(() => {});
    expect(scripts).toHaveLength(2);
  });

  it('rejects when YouTube never answers', async () => {
    vi.useFakeTimers();
    const load = createApiLoader(fakeWindow().win);
    const result = expect(load()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    vi.useRealTimers();
  });
});

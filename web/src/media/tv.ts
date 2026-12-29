/**
 * The bus TV: YouTube's IFrame player, loaded only for a song that has a video.
 * The player must stay visible, so the screen gives it its own uncovered box.
 */

type Player = {
  loadVideoById(id: string): void;
  stopVideo(): void;
  destroy(): void;
};

/** What is used of `window.YT`. */
export type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      width: string;
      height: string;
      playerVars: Record<string, number>;
      events: { onReady(): void; onError(): void; onAutoplayBlocked(): void };
    },
  ) => Player;
};

const SCRIPT = 'https://www.youtube.com/iframe_api';
const LOAD_MS = 10_000;

type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };

/** Adds YouTube's script once. A failure is forgotten, so the next song tries again. */
export function createApiLoader(win: Window): () => Promise<YouTubeApi> {
  const page = win as YouTubeWindow;
  let loading: Promise<YouTubeApi> | undefined;
  return () => {
    loading ??= new Promise<YouTubeApi>((resolve, reject) => {
      const script = page.document.createElement('script');
      const fail = () => {
        clearTimeout(timer);
        script.remove();
        loading = undefined;
        reject(new Error('YouTube could not be loaded'));
      };
      const timer = setTimeout(fail, LOAD_MS);
      page.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        if (page.YT) resolve(page.YT);
        else fail();
      };
      script.onerror = fail;
      script.src = SCRIPT;
      page.document.head.append(script);
    });
    return loading;
  };
}

export type VideoOptions = {
  load: () => Promise<YouTubeApi>;
  onError: () => void;
  onBlocked: () => void;
};

/** Plays `videoId` in place of `element`. The returned function stops it. */
export function playVideo(
  element: HTMLElement,
  videoId: string,
  { load, onError, onBlocked }: VideoOptions,
): () => void {
  if (!videoId) return () => {};
  let player: Player | undefined;
  let stopped = false;
  load()
    .then((api) => {
      if (stopped) return;
      player = new api.Player(element, {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: () => {
            if (!stopped) player?.loadVideoById(videoId);
          },
          onError,
          onAutoplayBlocked: onBlocked,
        },
      });
    })
    .catch(() => {
      if (!stopped) onError();
    });
  return () => {
    stopped = true;
    // The methods appear only once the player is ready.
    player?.stopVideo?.();
    player?.destroy?.();
  };
}

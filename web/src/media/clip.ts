/** The 30-second preview, kept in step with the server's clock. */
import type { PlayerView } from '../../../server/game/protocol';

const CLIP_SECONDS = 30;
/** Seeking is heard, so once going only a clip further out than this is moved. */
const DRIFT_SECONDS = 1;
/** As it starts, it can be set closely: buffering has usually made it late. */
const START_DRIFT_SECONDS = 0.25;

/** Where the clip should be, in seconds from 0 to 30. */
export function clipPosition(startsAt: number, serverNow: number): number {
  return Math.min(CLIP_SECONDS, Math.max(0, (serverNow - startsAt) / 1000));
}

export type ClipPlan = {
  url: string;
  playing: boolean;
  /** Seconds into the clip; null to leave it where it is. */
  at: number | null;
  loop: boolean;
  phase: PlayerView['phase'];
};

/** What should be heard at this moment, or null for nothing. */
export function clipPlan(
  view: PlayerView,
  serverNow: number,
  videoFailed: boolean,
): ClipPlan | null {
  if (view.phase === 'reveal' && view.reveal) {
    const { previewUrl, youtubeId } = view.reveal;
    if (youtubeId && !videoFailed) return null;
    return { url: previewUrl, playing: true, at: null, loop: true, phase: view.phase };
  }
  const { previewUrl, startsAt } = view;
  if ((view.phase !== 'countdown' && view.phase !== 'playing') || !previewUrl || !startsAt) {
    return null;
  }
  const at = clipPosition(startsAt, serverNow);
  return {
    url: previewUrl,
    playing: serverNow >= startsAt && at < CLIP_SECONDS,
    at,
    loop: false,
    phase: view.phase,
  };
}

/** What is used of an HTMLAudioElement. */
export type AudioLike = {
  src: string;
  currentTime: number;
  loop: boolean;
  readonly paused: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: 'playing' | 'waiting' | 'error', listener: () => void): void;
};

export type ClipEvents = {
  /** The browser wants a click before it will play sound. */
  onBlocked: (blocked: boolean) => void;
  /** The clip could not be loaded. */
  onFailed: (failed: boolean) => void;
};

/** A tenth of a second of nothing, so that a click can unlock sound. */
const SILENCE = `data:audio/wav;base64,${btoa(
  `RIFF\x44\x03\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x20\x03\0\0${'\x80'.repeat(800)}`,
)}`;

export function createClip(
  audio: AudioLike,
  events: ClipEvents,
  now: () => number = () => performance.now(),
) {
  let url: string | null = null;
  let plan: ClipPlan | null = null;
  let plannedAt = 0;
  let blocked = false;
  let failed = false;
  /** Sound is coming out, as opposed to starting or buffering. */
  let moving = false;
  /** The next start has yet to be put in step. */
  let align = false;

  function setFailed(value: boolean) {
    failed = value;
    events.onFailed(value);
  }

  function load(next: string) {
    url = next;
    moving = false;
    setFailed(false);
    audio.src = next;
  }

  audio.addEventListener('playing', () => {
    if (url === null) return;
    moving = true;
    if (!align || !plan?.playing) return;
    align = false;
    if (plan.at === null) return;
    const at = Math.min(CLIP_SECONDS, plan.at + (now() - plannedAt) / 1000);
    if (Math.abs(audio.currentTime - at) > START_DRIFT_SECONDS) audio.currentTime = at;
  });
  audio.addEventListener('waiting', () => {
    moving = false;
  });
  audio.addEventListener('error', () => {
    if (url !== null) setFailed(true);
  });

  function play() {
    const asked = url;
    moving = false;
    align = true;
    audio.play().then(
      () => {
        if (asked !== url) return;
        blocked = false;
        events.onBlocked(false);
      },
      (error: DOMException) => {
        // AbortError only means that something newer took over.
        if (asked !== url || error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError') {
          blocked = true;
          events.onBlocked(true);
        } else {
          setFailed(true);
        }
      },
    );
  }

  /** Safe to call as often as the clock ticks. */
  function apply(next: ClipPlan | null) {
    const newPhase = next?.phase !== plan?.phase;
    plan = next;
    plannedAt = now();
    if (!next) {
      if (url === null) return;
      url = null;
      audio.pause();
      setFailed(false);
      return;
    }
    // A clip that failed gets one more chance in each new phase.
    if (next.url !== url || (failed && newPhase)) load(next.url);
    audio.loop = next.loop;
    if (!next.playing) {
      audio.pause();
      return;
    }
    if (blocked || failed) return;
    if (audio.ended) {
      if (!next.loop) return;
      audio.currentTime = 0;
    }
    const settled = audio.paused || moving;
    if (settled && next.at !== null && Math.abs(audio.currentTime - next.at) > DRIFT_SECONDS) {
      audio.currentTime = next.at;
    }
    if (audio.paused) play();
  }

  return {
    apply,
    /** Call from a click: browsers allow sound only then. */
    enable() {
      blocked = false;
      events.onBlocked(false);
      if (plan?.playing) {
        apply(plan);
        return;
      }
      if (url !== null) {
        // Loaded but not due yet: starting it within the click is what unlocks it.
        audio.play().catch(() => {});
        audio.pause();
        return;
      }
      audio.src = SILENCE;
      audio.play().then(
        () => {
          if (url === null) audio.pause();
        },
        () => {},
      );
    },
  };
}

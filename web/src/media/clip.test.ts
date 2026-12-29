import { describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '../../../server/game/protocol';
import { type AudioLike, clipPlan, clipPosition, createClip } from './clip';

describe('clipPosition', () => {
  it.each([
    ['before the start', 8000, 0],
    ['for a late joiner 7 s in', 17_000, 7],
    ['after the clip', 41_000, 30],
  ])('%s', (_label, serverNow, seconds) => {
    expect(clipPosition(10_000, serverNow)).toBe(seconds);
  });
});

const view = (changes: Partial<PlayerView>): PlayerView => ({
  code: 'ABCDEF',
  phase: 'playing',
  youAreHost: false,
  you: null,
  players: [],
  round: 1,
  totalRounds: 5,
  startsAt: 10_000,
  endsAt: 40_000,
  previewUrl: 'a.m4a',
  reveal: null,
  standings: null,
  ...changes,
});

const reveal = (youtubeId: string) =>
  view({
    phase: 'reveal',
    previewUrl: null,
    reveal: { title: 't', film: 'f', youtubeId, previewUrl: 'a.m4a', appleTrackId: 1, scores: [] },
  });

describe('clipPlan', () => {
  it('only loads the clip during the countdown', () => {
    const plan = clipPlan(view({ phase: 'countdown' }), 9000, false);
    expect(plan).toEqual({ url: 'a.m4a', playing: false, at: 0, loop: false, phase: 'countdown' });
  });

  it("starts at startsAt by the clock, without waiting for the server's word", () => {
    const plan = clipPlan(view({ phase: 'countdown' }), 10_100, false);
    expect(plan).toMatchObject({ playing: true, at: 0.1 });
  });

  it('is silent once the 30 seconds are over', () => {
    expect(clipPlan(view({}), 40_000, false)).toMatchObject({ playing: false });
  });

  it('keeps playing the preview at the reveal when there is no video', () => {
    const plan = clipPlan(reveal(''), 50_000, false);
    expect(plan).toEqual({ url: 'a.m4a', playing: true, at: null, loop: true, phase: 'reveal' });
  });

  it('gives way to the video, unless the video failed', () => {
    expect(clipPlan(reveal('abc'), 50_000, false)).toBeNull();
    expect(clipPlan(reveal('abc'), 50_000, true)).toMatchObject({ playing: true, loop: true });
  });

  it.each(['lobby', 'podium'] as const)('is nothing in the %s', (phase) => {
    expect(clipPlan(view({ phase, previewUrl: null }), 0, false)).toBeNull();
  });
});

function fakeAudio(play: () => Promise<void> = async () => {}) {
  const listeners: Record<string, (() => void)[]> = {};
  const audio = {
    addEventListener(type: string, listener: () => void) {
      listeners[type] ??= [];
      listeners[type].push(listener);
    },
    emit(type: 'playing' | 'waiting' | 'error') {
      for (const listener of listeners[type] ?? []) listener();
    },
    src: '',
    currentTime: 0,
    loop: false,
    paused: true,
    ended: false,
    plays: 0,
    play() {
      audio.plays += 1;
      audio.paused = false;
      return play().catch((error) => {
        audio.paused = true;
        throw error;
      });
    },
    pause() {
      audio.paused = true;
    },
  };
  return audio satisfies AudioLike;
}

const events = () => ({ onBlocked: vi.fn(), onFailed: vi.fn() });
const playing = {
  url: 'a.m4a',
  playing: true,
  at: 7,
  loop: false,
  phase: 'playing',
} as const;

describe('createClip', () => {
  it('seeks and plays once, however often it is told', () => {
    const audio = fakeAudio();
    const clip = createClip(audio, events());
    clip.apply(playing);
    clip.apply({ ...playing, at: 7.3 });
    expect(audio).toMatchObject({ src: 'a.m4a', currentTime: 7, paused: false, plays: 1 });
  });

  it('pulls a clip that has drifted back into step', () => {
    const audio = fakeAudio();
    const clip = createClip(audio, events());
    clip.apply(playing);
    audio.emit('playing');
    clip.apply({ ...playing, at: 12 });
    expect(audio.currentTime).toBe(12);
  });

  it('restarts a finished preview at the reveal, but not in the round', () => {
    const audio = fakeAudio();
    const clip = createClip(audio, events());
    clip.apply(playing);
    Object.assign(audio, { paused: true, ended: true, currentTime: 30 });
    clip.apply(playing);
    expect(audio.plays).toBe(1);
    clip.apply({ ...playing, at: null, loop: true, phase: 'reveal' });
    expect(audio).toMatchObject({ plays: 2, currentTime: 0, loop: true });
  });

  it('stops when there is nothing to play', () => {
    const audio = fakeAudio();
    const clip = createClip(audio, events());
    clip.apply(playing);
    clip.apply(null);
    expect(audio.paused).toBe(true);
  });

  it('says when the browser blocks sound, and tries again only when asked', async () => {
    let allowed = false;
    const audio = fakeAudio(async () => {
      if (!allowed) throw new DOMException('no gesture', 'NotAllowedError');
    });
    const heard = events();
    const clip = createClip(audio, heard);
    clip.apply(playing);
    await vi.waitFor(() => expect(heard.onBlocked).toHaveBeenLastCalledWith(true));
    clip.apply(playing);
    expect(audio.plays).toBe(1);
    allowed = true;
    clip.enable();
    expect(audio.plays).toBe(2);
    await vi.waitFor(() => expect(heard.onBlocked).toHaveBeenLastCalledWith(false));
  });

  it('reports a clip that cannot be loaded', async () => {
    const audio = fakeAudio(async () => {
      throw new DOMException('bad source', 'NotSupportedError');
    });
    const heard = events();
    createClip(audio, heard).apply(playing);
    await vi.waitFor(() => expect(heard.onFailed).toHaveBeenLastCalledWith(true));
    expect(heard.onBlocked).not.toHaveBeenCalledWith(true);
  });

  it('unlocks sound with silence on a click', async () => {
    const audio = fakeAudio();
    createClip(audio, events()).enable();
    expect(audio.src.startsWith('data:audio/wav')).toBe(true);
    expect(audio.plays).toBe(1);
    await vi.waitFor(() => expect(audio.paused).toBe(true));
  });
});

describe('keeping in step', () => {
  function started() {
    let ms = 0;
    const audio = fakeAudio();
    const heard = events();
    const clip = createClip(audio, heard, () => ms);
    return { audio, clip, heard, wait: (more: number) => (ms += more) };
  }

  it('corrects a late start closely, once, to where the clock is by then', () => {
    const { audio, clip, wait } = started();
    clip.apply({ ...playing, at: 0 });
    wait(600);
    audio.emit('playing');
    expect(audio.currentTime).toBeCloseTo(0.6);
    wait(600);
    audio.emit('playing');
    expect(audio.currentTime).toBeCloseTo(0.6);
  });

  it('leaves a start within a quarter second alone', () => {
    const { audio, clip, wait } = started();
    clip.apply({ ...playing, at: 0 });
    wait(200);
    audio.emit('playing');
    expect(audio.currentTime).toBe(0);
  });

  it('allows up to a second of drift afterwards', () => {
    const { audio, clip } = started();
    clip.apply({ ...playing, at: 0 });
    audio.emit('playing');
    clip.apply({ ...playing, at: 0.8 });
    expect(audio.currentTime).toBe(0);
  });

  it('does not keep seeking while the clip is still buffering', () => {
    const { audio, clip } = started();
    clip.apply({ ...playing, at: 0 });
    clip.apply({ ...playing, at: 1.5 });
    clip.apply({ ...playing, at: 3 });
    expect(audio.currentTime).toBe(0);
    audio.emit('playing');
    expect(audio.currentTime).toBe(3);
    audio.emit('waiting');
    clip.apply({ ...playing, at: 9 });
    expect(audio.currentTime).toBe(3);
  });

  it('leaves the looping reveal where it is', () => {
    const { audio, clip } = started();
    clip.apply({ ...playing, at: null, loop: true, phase: 'reveal' });
    audio.currentTime = 4;
    audio.emit('playing');
    expect(audio.currentTime).toBe(4);
  });

  it('unlocks a loaded clip during the countdown by playing and pausing in the click', () => {
    const { audio, clip } = started();
    clip.apply({ ...playing, at: 0, playing: false, phase: 'countdown' });
    clip.enable();
    expect(audio).toMatchObject({ plays: 1, paused: true, src: 'a.m4a' });
  });

  it('forgets a failure when there is nothing left to play', () => {
    const { audio, clip, heard } = started();
    clip.apply(playing);
    audio.emit('error');
    expect(heard.onFailed).toHaveBeenLastCalledWith(true);
    clip.apply(null);
    expect(heard.onFailed).toHaveBeenLastCalledWith(false);
    clip.apply(playing);
    expect(audio.plays).toBe(2);
  });

  it('tries a failed clip once more when the phase changes', () => {
    const { audio, clip, heard } = started();
    const countdown = { ...playing, at: 0, playing: false, phase: 'countdown' } as const;
    clip.apply(countdown);
    audio.emit('error');
    audio.src = '';
    clip.apply(countdown);
    expect(audio.src).toBe('');
    clip.apply(playing);
    expect(audio).toMatchObject({ src: 'a.m4a', plays: 1 });
    expect(heard.onFailed).toHaveBeenLastCalledWith(false);
    audio.emit('error');
    clip.apply(playing);
    expect(audio.plays).toBe(1);
  });
});

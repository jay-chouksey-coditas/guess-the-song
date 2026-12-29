import { describe, expect, it } from 'vitest';
import { createFrameWatch, createPacer, frameInterval } from './pacing';

/** The gaps between drawn frames on a screen that ticks this often. */
function gaps(tick: number, interval: number, ticks = 60) {
  const pacer = createPacer();
  const drawn: number[] = [];
  for (let i = 0; i < ticks; i++) if (pacer.due(i * tick, interval)) drawn.push(i * tick);
  return drawn.slice(1).map((at, i) => at - (drawn[i] as number));
}

describe('frameInterval', () => {
  const calm = { still: false, moving: false, changed: false };
  it('draws about 30 frames a second while anything moves', () => {
    expect(frameInterval({ ...calm, moving: true })).toBeCloseTo(1000 / 30);
  });
  it('draws far fewer when the bus is parked', () => {
    expect(frameInterval(calm)).toBe(100);
  });
  it('draws only on a change when motion is unwelcome', () => {
    expect(frameInterval({ ...calm, still: true })).toBe(Infinity);
    expect(frameInterval({ ...calm, still: true, moving: true })).toBe(Infinity);
    expect(frameInterval({ ...calm, still: true, changed: true })).toBe(0);
  });
  it('draws a change at once', () => {
    expect(frameInterval({ ...calm, changed: true })).toBe(0);
  });
});

describe('createPacer', () => {
  it('takes every second tick of a 60 Hz screen', () => {
    for (const gap of gaps(1000 / 60, 1000 / 30)) expect(gap).toBeCloseTo(1000 / 30);
  });
  it('keeps an even beat near 30 a second on faster screens', () => {
    for (const hertz of [75, 90, 120, 144, 240]) {
      const found = gaps(1000 / hertz, 1000 / 30, 200);
      expect(Math.max(...found) - Math.min(...found)).toBeLessThan(0.01);
      expect(found[0]).toBeGreaterThan(26);
      expect(found[0]).toBeLessThan(36);
    }
  });
  it('draws the first frame, and never when the interval is endless', () => {
    expect(createPacer().due(5, 1000 / 30)).toBe(true);
    const pacer = createPacer();
    pacer.due(0, 0);
    expect(pacer.due(1e7, Infinity)).toBe(false);
  });
  it('reports a plain frame when the wait was only for the beat of the screen', () => {
    // 50 Hz: 40 ms between frames is the screen's doing, not a slow device.
    const pacer = createPacer();
    for (const at of [0, 20, 40]) pacer.due(at, 1000 / 30);
    expect(pacer.frameMs()).toBeCloseTo(1000 / 30);
  });
  it('reports the real gap when the device was late', () => {
    const late = createPacer();
    for (const at of [0, 50]) late.due(at, 1000 / 30);
    expect(late.frameMs()).toBe(50);
    // A tick came through while the picture was still being drawn.
    const later = createPacer();
    for (const at of [0, 16.7, 66.7]) later.due(at, 1000 / 30);
    expect(later.frameMs()).toBeCloseTo(66.7);
  });
  it('reports nothing for frames that were held back on purpose', () => {
    const pacer = createPacer();
    pacer.due(0, 1000 / 30);
    pacer.due(100, 100);
    expect(pacer.frameMs()).toBeUndefined();
    // The gap before this one began while parked.
    pacer.due(180, 1000 / 30);
    expect(pacer.frameMs()).toBeUndefined();
    pacer.due(213.4, 1000 / 30);
    expect(pacer.frameMs()).toBeCloseTo(33.4);
  });
});

describe('createFrameWatch', () => {
  const feed = (watch: ReturnType<typeof createFrameWatch>, count: number, ms: number) => {
    const verdicts: string[] = [];
    for (let i = 0; i < count; i++) {
      const verdict = watch.add(ms);
      if (verdict) verdicts.push(verdict);
    }
    return verdicts;
  };
  const make = () => createFrameWatch({ warmUp: 10, window: 30 });

  it('ignores the first frames', () => {
    const watch = make();
    feed(watch, 10, 400);
    expect(feed(watch, 30, 33.3)).toEqual(['fine']);
  });
  it('calls a capped 30 frames a second fine', () => {
    expect(feed(make(), 100, 33.4)).toEqual(['fine', 'fine', 'fine']);
  });
  it('needs two slow windows in a row', () => {
    const watch = make();
    expect(feed(watch, 40, 50)).toEqual([]);
    expect(feed(watch, 30, 33)).toEqual(['fine']);
    expect(feed(watch, 30, 50)).toEqual([]);
    expect(feed(watch, 30, 50)).toEqual(['slow']);
  });
  it('is not swayed by a few very long frames', () => {
    const watch = make();
    feed(watch, 10, 33);
    for (let i = 0; i < 60; i++) expect(watch.add(i % 3 === 0 ? 700 : 33.3)).not.toBe('slow');
  });
  it('starts over after a slow verdict, warm-up included', () => {
    const watch = make();
    expect(feed(watch, 70, 50)).toEqual(['slow']);
    feed(watch, 10, 400);
    expect(feed(watch, 30, 33)).toEqual(['fine']);
  });
  it('ignores the gap of a hidden tab', () => {
    const watch = make();
    feed(watch, 10, 33);
    expect(feed(watch, 500, 1000)).toEqual([]);
    expect(feed(watch, 30, 33)).toEqual(['fine']);
  });
});

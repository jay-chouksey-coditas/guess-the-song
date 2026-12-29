import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseQuality, hasWebGL, rememberSlow, wasSlow } from './quality';

afterEach(() => vi.unstubAllGlobals());

describe('chooseQuality', () => {
  it('draws no scene without WebGL', () => {
    expect(chooseQuality({ webgl: false, avgFrameMs: 8, mobile: false })).toBe('none');
    expect(chooseQuality({ webgl: false, avgFrameMs: 50, mobile: true })).toBe('none');
  });
  it('is low on a phone', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 8, mobile: true })).toBe('low');
  });
  it('is low when frames take clearly longer than the 33.3 ms they are held to', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 36.1, mobile: false })).toBe('low');
    expect(chooseQuality({ webgl: true, avgFrameMs: 36, mobile: false })).toBe('high');
    expect(chooseQuality({ webgl: true, avgFrameMs: 1000 / 30, mobile: false })).toBe('high');
  });
  it('is low where an earlier visit was slow', () => {
    const input = { webgl: true, avgFrameMs: 0, mobile: false, knownSlow: true };
    expect(chooseQuality(input)).toBe('low');
    expect(chooseQuality({ ...input, webgl: false })).toBe('none');
  });
  it('is high otherwise', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 16, mobile: false })).toBe('high');
  });
});

describe('hasWebGL', () => {
  it('turns down software drawing and gives its context back', () => {
    const loseContext = vi.fn();
    const getContext = vi.fn(() => ({ getExtension: () => ({ loseContext }) }));
    vi.stubGlobal('document', { createElement: () => ({ getContext }) });
    expect(hasWebGL()).toBe(true);
    expect(getContext).toHaveBeenCalledWith('webgl2', { failIfMajorPerformanceCaveat: true });
    expect(loseContext).toHaveBeenCalledOnce();
  });
  it('is false without a context', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    expect(hasWebGL()).toBe(false);
  });
});

describe('a slow device', () => {
  it('is remembered', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
    expect(wasSlow()).toBe(false);
    rememberSlow();
    expect(wasSlow()).toBe(true);
  });
  it('is forgotten, without an error, where storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    expect(rememberSlow).not.toThrow();
    expect(wasSlow()).toBe(false);
  });
});

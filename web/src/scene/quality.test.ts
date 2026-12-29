import { describe, expect, it } from 'vitest';
import { chooseQuality } from './quality';

describe('chooseQuality', () => {
  it('draws no scene without WebGL', () => {
    expect(chooseQuality({ webgl: false, avgFrameMs: 8, mobile: false })).toBe('none');
    expect(chooseQuality({ webgl: false, avgFrameMs: 50, mobile: true })).toBe('none');
  });
  it('is low on a phone', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 8, mobile: true })).toBe('low');
  });
  it('is low when frames take more than 33 ms', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 33.1, mobile: false })).toBe('low');
    expect(chooseQuality({ webgl: true, avgFrameMs: 33, mobile: false })).toBe('high');
  });
  it('is high otherwise', () => {
    expect(chooseQuality({ webgl: true, avgFrameMs: 16, mobile: false })).toBe('high');
  });
});

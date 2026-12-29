import { describe, expect, it } from 'vitest';
import { type Box, frameBus } from './framing';

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const busBox = (shot: ReturnType<typeof frameBus>): Box => ({
  left: shot.x - shot.width / 2,
  right: shot.x + shot.width / 2,
  top: shot.y - shot.height / 2,
  bottom: shot.y + shot.height / 2,
});

describe('frameBus', () => {
  const laptop = { width: 1366, height: 768 };
  const phone = { width: 375, height: 812 };

  it.each([
    ['answer box, laptop', laptop, { left: 373, right: 993, top: 68, bottom: 400 }],
    ['TV, laptop', laptop, { left: 133, right: 877, top: 68, bottom: 610 }],
    ['long lobby, laptop', laptop, { left: 373, right: 993, top: 68, bottom: 740 }],
    ['answer box, phone', phone, { left: 16, right: 359, top: 68, bottom: 430 }],
    ['TV, phone', phone, { left: 16, right: 359, top: 68, bottom: 520 }],
  ])('keeps the bus on screen and clear of the card: %s', (_, view, card) => {
    const bus = busBox(frameBus(view, card));
    expect(overlaps(bus, card)).toBe(false);
    expect(bus.left).toBeGreaterThanOrEqual(0);
    expect(bus.right).toBeLessThanOrEqual(view.width);
    expect(bus.bottom).toBeLessThanOrEqual(view.height);
    expect(bus.right - bus.left).toBeGreaterThan(150);
  });

  it('puts the bus low in the middle when nothing covers the scene', () => {
    const shot = frameBus(laptop, null);
    expect(shot.x).toBe(683);
    expect(shot.y).toBeGreaterThan(384);
  });

  it('keeps a sensible size when the card leaves no room at all', () => {
    const shot = frameBus(phone, { left: 0, right: 375, top: 0, bottom: 1500 });
    expect(shot.width).toBeGreaterThan(100);
    expect(shot.y).toBeLessThan(812);
  });
});

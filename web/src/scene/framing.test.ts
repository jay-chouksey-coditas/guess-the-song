import { describe, expect, it } from 'vitest';
import { type Box, frameBus, sameBoxes } from './framing';

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const busBox = (shot: ReturnType<typeof frameBus>): Box => ({
  left: shot.x - shot.width / 2,
  right: shot.x + shot.width / 2,
  top: shot.y - shot.height / 2,
  bottom: shot.y + shot.height / 2,
});

const laptop = { width: 1366, height: 768 };
const phone = { width: 375, height: 812 };
const tv = { left: 133, right: 877, top: 45, bottom: 536 };

describe('frameBus', () => {
  it.each<[string, typeof laptop, Box[]]>([
    ['answer box, laptop', laptop, [{ left: 373, right: 993, top: 45, bottom: 400 }]],
    ['TV and short standings', laptop, [tv, { left: 893, right: 1233, top: 45, bottom: 235 }]],
    ['TV and long standings', laptop, [tv, { left: 893, right: 1233, top: 45, bottom: 723 }]],
    ['long lobby, laptop', laptop, [{ left: 373, right: 993, top: 45, bottom: 740 }]],
    ['answer box, phone', phone, [{ left: 16, right: 359, top: 45, bottom: 430 }]],
    [
      'TV and standings, phone',
      phone,
      [
        { left: 16, right: 359, top: 45, bottom: 442 },
        { left: 16, right: 359, top: 690, bottom: 1500 },
      ],
    ],
  ])('keeps the bus on screen and clear of the cards: %s', (_, view, cards) => {
    const bus = busBox(frameBus(view, cards));
    for (const card of cards) expect(overlaps(bus, card)).toBe(false);
    expect(bus.left).toBeGreaterThanOrEqual(0);
    expect(bus.right).toBeLessThanOrEqual(view.width);
    expect(bus.top).toBeGreaterThanOrEqual(0);
    expect(bus.bottom).toBeLessThanOrEqual(view.height);
    expect(bus.right - bus.left).toBeGreaterThan(200);
  });

  it('puts the bus low in the middle when nothing covers the scene', () => {
    const shot = frameBus(laptop, []);
    expect(shot.x).toBe(683);
    expect(shot.y).toBeGreaterThan(384);
  });

  it('stays in the middle under a centred card', () => {
    const card = { left: 373, right: 993, top: 45, bottom: 315 };
    expect(frameBus(laptop, [card]).x).toBe(683);
  });

  it('keeps a sensible size when the cards leave no room at all', () => {
    const shot = frameBus(phone, [{ left: 0, right: 375, top: 0, bottom: 1500 }]);
    expect(shot.width).toBeGreaterThan(100);
    expect(shot.y).toBeLessThan(812);
  });
});

describe('sameBoxes', () => {
  const box = { left: 1, right: 5, top: 2, bottom: 9 };
  it('tells whether a card moved, came or went', () => {
    expect(sameBoxes([], [])).toBe(true);
    expect(sameBoxes([box], [{ ...box }])).toBe(true);
    expect(sameBoxes([box], [{ ...box, bottom: 10 }])).toBe(false);
    expect(sameBoxes([box], [])).toBe(false);
    expect(sameBoxes([box], [box, box])).toBe(false);
  });
});

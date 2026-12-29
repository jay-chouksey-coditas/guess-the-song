import { describe, expect, it } from 'vitest';
import { ROAD_HALF_WIDTH, ROAD_LENGTH, roadPoint } from './road';
import { terrainHeight } from './terrain';

describe('roadPoint', () => {
  it('joins up where the loop closes', () => {
    const before = roadPoint(ROAD_LENGTH - 0.01);
    const after = roadPoint(ROAD_LENGTH + 0.01);
    expect(before.position.distanceTo(after.position)).toBeLessThan(0.05);
    expect(before.tangent.angleTo(after.tangent)).toBeLessThan(0.01);
    expect(roadPoint(ROAD_LENGTH * 3 + 40).position.distanceTo(roadPoint(40).position)).toBeCloseTo(
      0,
      3,
    );
    expect(roadPoint(-5).position.distanceTo(roadPoint(ROAD_LENGTH - 5).position)).toBeCloseTo(
      0,
      3,
    );
  });

  it('covers a metre of road for each metre of distance, without jumps', () => {
    for (let s = 0; s < ROAD_LENGTH; s += 7) {
      const a = roadPoint(s);
      const b = roadPoint(s + 1);
      expect(a.position.distanceTo(b.position)).toBeCloseTo(1, 1);
      expect(a.tangent.length()).toBeCloseTo(1, 5);
      expect(b.position.sub(a.position).normalize().angleTo(a.tangent)).toBeLessThan(0.03);
    }
  });
});

describe('terrainHeight', () => {
  it('stays below the road across its whole width', () => {
    for (let s = 0; s < ROAD_LENGTH; s += 5) {
      const { position, tangent } = roadPoint(s);
      const flat = Math.hypot(tangent.x, tangent.z);
      for (let side = -ROAD_HALF_WIDTH; side <= ROAD_HALF_WIDTH; side += 0.5) {
        const x = position.x + (tangent.z / flat) * side;
        const z = position.z - (tangent.x / flat) * side;
        expect(terrainHeight(x, z)).toBeLessThan(position.y);
      }
    }
  });

  it('has a hill on one side of the road and a valley on the other', () => {
    for (let s = 0; s < ROAD_LENGTH; s += 50) {
      const { position: p } = roadPoint(s);
      expect(terrainHeight(p.x * 0.75, p.z * 0.75)).toBeGreaterThan(p.y);
      expect(terrainHeight(p.x * 1.4, p.z * 1.4)).toBeLessThan(p.y);
    }
  });

  it('gives the same mountains every time', () => {
    expect(terrainHeight(3100, -2200)).toBe(terrainHeight(3100, -2200));
    expect(terrainHeight(3100, -2200)).not.toBe(terrainHeight(3400, -2200));
  });
});

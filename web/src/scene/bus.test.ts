import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBus } from './bus';
import { ROAD_LENGTH, roadPoint } from './road';

const wheelsOf = (object: Object3D) => {
  const wheels: Object3D[] = [];
  object.traverse((item) => {
    if (item.name === 'wheel') wheels.push(item);
  });
  return wheels;
};

describe('createBus', () => {
  it('sits on the road and faces along it', () => {
    const bus = createBus();
    for (const distance of [0, 123, 900, ROAD_LENGTH + 50]) {
      bus.update(distance, 1 / 60);
      const { position, tangent } = roadPoint(distance);
      expect(bus.object.position.distanceTo(position)).toBeLessThan(1e-6);
      const ahead = new Vector3(0, 0, 1).applyQuaternion(bus.object.quaternion);
      expect(ahead.angleTo(tangent)).toBeLessThan(1e-3);
      const up = new Vector3(0, 1, 0).applyQuaternion(bus.object.quaternion);
      expect(up.y).toBeGreaterThan(0.99);
    }
  });

  it('turns its four wheels as it moves, and not while it stands', () => {
    const bus = createBus();
    const wheels = wheelsOf(bus.object);
    expect(wheels).toHaveLength(4);
    bus.update(100, 1 / 60);
    const before = wheels.map((wheel) => wheel.rotation.x);
    bus.update(100, 1 / 60);
    expect(wheels.map((wheel) => wheel.rotation.x)).toEqual(before);
    bus.update(100.4, 1 / 60);
    wheels.forEach((wheel, i) => {
      // A half-metre wheel turns 0.8 radians in 0.4 metres, rolling forwards.
      expect(wheel.rotation.x - (before[i] as number)).toBeCloseTo(0.8, 5);
    });
  });
});

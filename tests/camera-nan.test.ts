import { describe, expect, it } from 'vitest';
import { decorateEnterable } from '../src/shared/buildings.ts';
import { resolveThirdPersonCamera } from '../src/shared/camera.ts';
import { resolveMovement } from '../src/shared/collision.ts';
import type { BuildingFeature } from '../src/shared/types.ts';

function shop(): BuildingFeature {
  return decorateEnterable({
    id: 'corner-shop',
    fakeName: 'Cowy Mooey',
    kind: 'retail',
    pts: [
      [0, 0],
      [16, 0],
      [16, 12],
      [0, 12],
      [0, 0],
    ],
    height: 6.5,
    enterable: true,
    grocery: true,
    hotspot: false,
  });
}

function finite(n: number): boolean {
  return Number.isFinite(n);
}

describe('building corner camera and collision stay finite', () => {
  it('never returns NaN from doorway, corner, or bad camera inputs', () => {
    const building = shop();
    const door = building.doorway!;
    const samples = [
      { x: 0, z: 0 },
      { x: 16, z: 0 },
      { x: 16, z: 12 },
      { x: 0, z: 12 },
      { x: door.x, z: door.z },
      { x: door.x + door.nx * 0.4, z: door.z + door.nz * 0.4 },
      { x: door.x - door.nx * 1.2, z: door.z - door.nz * 1.2 },
      { x: 8, z: 6 },
    ];
    for (const p of samples) {
      const moved = resolveMovement(p.x, p.z, p.x + 0.4, p.z - 0.3, [building]);
      expect(finite(moved.x) && finite(moved.z)).toBe(true);

      const cam = resolveThirdPersonCamera(
        { x: p.x, y: 0, z: p.z },
        { x: p.x, y: building.height + 2, z: p.z - 8 },
        [building],
      );
      expect(finite(cam.x) && finite(cam.y) && finite(cam.z)).toBe(true);
      const look = Math.hypot(cam.x - p.x, cam.y - (0 + 1.4), cam.z - p.z);
      expect(look).toBeGreaterThan(0.2);
      expect(cam.y).toBeGreaterThan(0.4);
      const indoors = p.x > 0.2 && p.x < 15.8 && p.z > 0.2 && p.z < 11.8;
      const atDoor = Math.hypot(p.x - door.x, p.z - door.z) < 1.6;
      if (indoors || atDoor) expect(cam.y).toBeLessThan(building.height);
    }

    const bad = resolveThirdPersonCamera(
      { x: Number.NaN, y: 0, z: 4 },
      { x: 4, y: Number.POSITIVE_INFINITY, z: 4 },
      [building],
    );
    expect(finite(bad.x) && finite(bad.y) && finite(bad.z)).toBe(true);

    const stuck = resolveMovement(Number.NaN, 3, 4, Number.NaN, [building]);
    expect(finite(stuck.x) && finite(stuck.z)).toBe(true);
  });
});

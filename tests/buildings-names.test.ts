import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decorateEnterable } from '../src/shared/buildings.ts';
import { resolveThirdPersonCamera } from '../src/shared/camera.ts';
import { doorwayOpensWall, isInsideEnterable, pointInPolygon, resolveMovement } from '../src/shared/collision.ts';
import { containsRealBusinessName, resolveFakeName } from '../src/shared/names.ts';
import type { BuildingFeature } from '../src/shared/types.ts';

const mapping = JSON.parse(fs.readFileSync('maps/configs/mequon-madness.json', 'utf8')).fakeNames as Record<string, string>;

describe('enterable buildings and fake names', () => {
  it('maps Piggly Wiggly to Cowy Mooey and Kwik Trip to Zoomy Stop', () => {
    expect(resolveFakeName('Piggly Wiggly', mapping)).toBe('Cowy Mooey');
    expect(resolveFakeName('Kwik Trip', mapping)).toBe('Zoomy Stop');
  });

  it('never leaves real business names on generated display labels', () => {
    const files = fs.readdirSync('maps/mequon-madness/chunks');
    for (const f of files) {
      const chunk = JSON.parse(fs.readFileSync(`maps/mequon-madness/chunks/${f}`, 'utf8'));
      for (const b of chunk.buildings) {
        if (!b.fakeName) continue;
        expect(containsRealBusinessName(b.fakeName, mapping)).toBe(false);
      }
    }
    const manifest = JSON.parse(fs.readFileSync('maps/mequon-madness/manifest.json', 'utf8'));
    for (const s of manifest.spawns) expect(containsRealBusinessName(s.label, mapping)).toBe(false);
  });

  it('builds an enterable room with a doorway a player can walk through', () => {
    const building: BuildingFeature = decorateEnterable({
      id: 'shop',
      fakeName: 'Cowy Mooey',
      kind: 'retail',
      pts: [
        [0, 0],
        [12, 0],
        [12, 10],
        [0, 10],
        [0, 0],
      ],
      height: 6,
      enterable: true,
      grocery: true,
      hotspot: false,
    });
    expect(building.doorway).toBeTruthy();
    expect(doorwayOpensWall(building)).toBe(true);
    expect(building.interiorCover?.length).toBeGreaterThan(0);
    expect(building.chests?.length).toBeGreaterThan(0);
    const door = building.doorway!;
    const outside = { x: door.x + door.nx * 2, z: door.z + door.nz * 2 };
    const inside = { x: door.x - door.nx * 2, z: door.z - door.nz * 2 };
    const stepped = resolveMovement(outside.x, outside.z, inside.x, inside.z, [building]);
    expect(pointInPolygon(stepped.x, stepped.z, building.pts) || isInsideEnterable(inside.x, inside.z, building)).toBe(true);
  });

  it('keeps indoor third-person cameras under solid roofs and inside walls', () => {
    const building: BuildingFeature = decorateEnterable({
      id: 'shop',
      fakeName: 'Cowy Mooey',
      kind: 'retail',
      pts: [
        [0, 0],
        [12, 0],
        [12, 10],
        [0, 10],
        [0, 0],
      ],
      height: 6.5,
      enterable: true,
      grocery: true,
      hotspot: false,
    });
    const cam = resolveThirdPersonCamera(
      { x: 6, y: 0, z: 5 },
      { x: 6, y: 6.5, z: -4 },
      [building],
    );
    expect(cam.y).toBeLessThan(building.height);
    expect(cam.y).toBeGreaterThan(0.5);
    expect(pointInPolygon(cam.x, cam.z, building.pts)).toBe(true);

    const outdoor = resolveThirdPersonCamera(
      { x: 6, y: 0, z: -8 },
      { x: 6, y: 5.4, z: 4 },
      [building],
    );
    expect(outdoor.y).toBeGreaterThan(1);
    expect(pointInPolygon(outdoor.x, outdoor.z, building.pts) && outdoor.y < building.height).toBe(false);
  });
});

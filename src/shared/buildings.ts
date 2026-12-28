import { MAP_SCALE } from './constants.js';
import { distToSegment, polygonCentroid } from './collision.js';
import type { BuildingFeature, Doorway, InteriorCover } from './types.js';

export function doorwayEdgeIndex(pts: [number, number][], door: { x: number; z: number }): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const hit = distToSegment(door.x, door.z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (hit.dist < bestDist) {
      bestDist = hit.dist;
      best = i;
    }
  }
  return bestDist <= 1.2 ? best : -1;
}

export function makeDoorway(pts: [number, number][], scale = MAP_SCALE): Doorway {
  let bestI = 0;
  let bestLen = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (len > bestLen) {
      bestLen = len;
      bestI = i;
    }
  }
  const a = pts[bestI];
  const b = pts[bestI + 1];
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const el = Math.hypot(ex, ez) || 1;
  let nx = -ez / el;
  let nz = ex / el;
  const c = polygonCentroid(pts);
  if ((c.x - mx) * nx + (c.z - mz) * nz > 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x: mx, z: mz, width: 2.4 * scale, nx, nz };
}

export function makeInterior(buildingId: string, pts: [number, number][], scale = MAP_SCALE): {
  cover: InteriorCover[];
  chests: { id: string; x: number; z: number; buildingId: string }[];
} {
  const c = polygonCentroid(pts);
  const cover: InteriorCover[] = [
    { x: c.x + 1.6 * scale, z: c.z - 1.1 * scale, w: 1.4 * scale, d: 0.7 * scale, h: 1.1 * scale },
    { x: c.x - 1.8 * scale, z: c.z + 1.3 * scale, w: 0.8 * scale, d: 1.6 * scale, h: 1.2 * scale },
  ];
  const chests = [{ id: `${buildingId}-chest`, x: c.x, z: c.z + 0.4 * scale, buildingId }];
  return { cover, chests };
}

export function isCuratedEnterable(building: {
  grocery?: boolean;
  fakeName?: string;
  shop?: string;
  amenity?: string;
}): boolean {
  if (building.grocery) return true;
  if (building.fakeName) return true;
  if (building.shop) return true;
  if (building.amenity) return true;
  return false;
}

export function decorateEnterable(building: BuildingFeature, scale = MAP_SCALE): BuildingFeature {
  if (!building.enterable) return building;
  const doorway = makeDoorway(building.pts, scale);
  const interior = makeInterior(building.id, building.pts, scale);
  return {
    ...building,
    doorway,
    interiorCover: interior.cover,
    chests: interior.chests,
  };
}

export { doorwayOpensWall } from './collision.js';

export function canWalkThroughDoor(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  building: BuildingFeature,
): boolean {
  if (!building.enterable || !building.doorway) return false;
  const door = building.doorway;
  const a = distToSegment(fromX, fromZ, door.x - door.nx * 2, door.z - door.nz * 2, door.x + door.nx * 2, door.z + door.nz * 2);
  const b = distToSegment(toX, toZ, door.x - door.nx * 2, door.z - door.nz * 2, door.x + door.nx * 2, door.z + door.nz * 2);
  return a.dist < door.width && b.dist < door.width;
}

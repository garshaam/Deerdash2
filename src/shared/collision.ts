import { PLAYER_RADIUS } from './constants.js';
import type { BuildingFeature, Doorway } from './types.js';

export function pointInPolygon(x: number, z: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { dist: number; t: number; x: number; z: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = ax + dx * t;
  const z = az + dz * t;
  return { dist: Math.hypot(px - x, pz - z), t, x, z };
}

export function nearDoorway(x: number, z: number, door: Doorway, radius = PLAYER_RADIUS): boolean {
  return Math.hypot(x - door.x, z - door.z) <= door.width * 0.5 + radius;
}

export function polygonCentroid(pts: [number, number][]): { x: number; z: number } {
  let x = 0;
  let z = 0;
  const n = Math.max(1, pts.length - (pts[0] && pts[pts.length - 1] && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? 1 : 0));
  for (let i = 0; i < n; i++) {
    x += pts[i][0];
    z += pts[i][1];
  }
  return { x: x / n, z: z / n };
}

export function circleHitsBuildingWalls(
  x: number,
  z: number,
  radius: number,
  building: BuildingFeature,
): boolean {
  const pts = building.pts;
  if (pts.length < 3) return false;
  const inside = pointInPolygon(x, z, pts);
  if (building.enterable && building.doorway) {
    if (nearDoorway(x, z, building.doorway, radius + 0.15)) return false;
    for (let i = 0; i < pts.length - 1; i++) {
      const hit = distToSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (hit.dist < radius) {
        const door = building.doorway;
        const doorHit = distToSegment(hit.x, hit.z, door.x - door.nx * 0.01, door.z - door.nz * 0.01, door.x, door.z);
        if (Math.hypot(hit.x - door.x, hit.z - door.z) <= door.width * 0.5) continue;
        void doorHit;
        return true;
      }
    }
    if (inside && building.interiorCover) {
      for (const c of building.interiorCover) {
        if (Math.abs(x - c.x) < c.w / 2 + radius && Math.abs(z - c.z) < c.d / 2 + radius) return true;
      }
    }
    return false;
  }
  if (inside) return true;
  for (let i = 0; i < pts.length - 1; i++) {
    const hit = distToSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (hit.dist < radius) return true;
  }
  return false;
}

export function resolveMovement(
  x: number,
  z: number,
  nx: number,
  nz: number,
  buildings: BuildingFeature[],
  radius = PLAYER_RADIUS,
): { x: number; z: number } {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  if (!Number.isFinite(nx) || !Number.isFinite(nz) || !Number.isFinite(radius)) {
    return { x: safeX, z: safeZ };
  }
  let px = nx;
  let pz = nz;
  for (const b of buildings) {
    if (!circleHitsBuildingWalls(px, pz, radius, b)) continue;
    const tryX = circleHitsBuildingWalls(nx, z, radius, b) ? x : nx;
    const tryZ = circleHitsBuildingWalls(x, nz, radius, b) ? z : nz;
    px = tryX;
    pz = tryZ;
    if (circleHitsBuildingWalls(px, pz, radius, b)) {
      px = x;
      pz = z;
    }
  }
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return { x: safeX, z: safeZ };
  return { x: px, z: pz };
}

const buildingBounds = new WeakMap<BuildingFeature, { minX: number; maxX: number; minZ: number; maxZ: number }>();

function boundsOf(building: BuildingFeature): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const cached = buildingBounds.get(building);
  if (cached) return cached;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [px, pz] of building.pts) {
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minZ = Math.min(minZ, pz);
    maxZ = Math.max(maxZ, pz);
  }
  const box = { minX, maxX, minZ, maxZ };
  buildingBounds.set(building, box);
  return box;
}

export function deerHitsBuilding(
  x: number,
  z: number,
  y: number,
  radius: number,
  building: BuildingFeature,
): boolean {
  if (y >= building.height + 0.8) return false;
  const box = boundsOf(building);
  const pad = radius + 0.35;
  if (x < box.minX - pad || x > box.maxX + pad || z < box.minZ - pad || z > box.maxZ + pad) return false;
  if (pointInPolygon(x, z, building.pts)) return true;
  const pts = building.pts;
  for (let i = 0; i < pts.length - 1; i++) {
    const hit = distToSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (hit.dist < radius + 0.35) return true;
  }
  return false;
}

export function deerSpawnClear(x: number, z: number, radius: number, buildings: BuildingFeature[]): boolean {
  return buildings.every((b) => !deerHitsBuilding(x, z, 0, radius, b));
}

export function deerSpawnClearOfWater(
  x: number,
  z: number,
  waters: { closed: boolean; kind: string; pts: [number, number][] }[],
): boolean {
  for (const water of waters) {
    if (water.closed && water.pts.length >= 3) {
      if (pointInPolygon(x, z, water.pts)) return false;
      continue;
    }
    const pad = water.kind === 'river' ? 16 : 12;
    for (let i = 0; i < water.pts.length - 1; i++) {
      const hit = distToSegment(x, z, water.pts[i][0], water.pts[i][1], water.pts[i + 1][0], water.pts[i + 1][1]);
      if (hit.dist <= pad) return false;
    }
  }
  return true;
}

export function isInsideEnterable(x: number, z: number, building: BuildingFeature): boolean {
  return building.enterable && pointInPolygon(x, z, building.pts);
}

export function doorwayOpensWall(building: BuildingFeature): boolean {
  if (!building.enterable || !building.doorway) return false;
  const door = building.doorway;
  const pts = building.pts;
  for (let i = 0; i < pts.length - 1; i++) {
    const hit = distToSegment(door.x, door.z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (hit.dist < 1.2) return true;
  }
  return false;
}

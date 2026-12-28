import { circleHitsBuildingWalls, isInsideEnterable, nearDoorway, pointInPolygon } from './collision.js';
import type { BuildingFeature } from './types.js';

export type CameraVec = { x: number; y: number; z: number };

const CAMERA_RADIUS = 0.42;
const CEILING_PAD = 0.55;
const MIN_BOOM = 0.55;
const MIN_LOOK = 0.45;

function finiteOr(n: number, fallback: number): number {
  return Number.isFinite(n) ? n : fallback;
}

function sanitize(v: CameraVec, fallback: CameraVec): CameraVec {
  return {
    x: finiteOr(v.x, fallback.x),
    y: finiteOr(v.y, fallback.y),
    z: finiteOr(v.z, fallback.z),
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function insideBuilding(x: number, z: number, buildings: BuildingFeature[]): BuildingFeature | null {
  for (const b of buildings) {
    if (isInsideEnterable(x, z, b)) return b;
    if (b.enterable && b.doorway && nearDoorway(x, z, b.doorway, 1.4)) return b;
  }
  return null;
}

function cameraBlocked(
  x: number,
  y: number,
  z: number,
  buildings: BuildingFeature[],
  occupied: BuildingFeature | null,
  floorY = 0,
): boolean {
  if (![x, y, z].every(Number.isFinite)) return true;
  if (occupied) {
    if (y > floorY + occupied.height - CEILING_PAD) return true;
    if (y < floorY + 0.35) return true;
    if (!pointInPolygon(x, z, occupied.pts)) return true;
  }
  for (const b of buildings) {
    if (circleHitsBuildingWalls(x, z, CAMERA_RADIUS, b)) return true;
    if (pointInPolygon(x, z, b.pts) && y < floorY + b.height + 0.55) {
      if (!occupied || b.id !== occupied.id) return true;
    }
  }
  return false;
}

function keepLookDistance(cam: CameraVec, player: CameraVec, desired: CameraVec, occupied: BuildingFeature | null): CameraVec {
  const lookY = player.y + 1.4;
  const dist = Math.hypot(cam.x - player.x, cam.y - lookY, cam.z - player.z);
  if (dist >= MIN_LOOK) return cam;
  let dx = desired.x - player.x;
  let dz = desired.z - player.z;
  const len = Math.hypot(dx, dz);
  if (!Number.isFinite(len) || len < 1e-4) {
    dx = 0;
    dz = -1;
  } else {
    dx /= len;
    dz /= len;
  }
  const y = occupied
    ? Math.min(Math.max(lookY + 0.2, cam.y), player.y + occupied.height - CEILING_PAD)
    : Math.max(player.y + 1.6, lookY + 0.2);
  return { x: player.x + dx * MIN_BOOM, y, z: player.z + dz * MIN_BOOM };
}

export function resolveThirdPersonCamera(
  playerIn: CameraVec,
  desiredIn: CameraVec,
  buildings: BuildingFeature[],
): CameraVec {
  const player = sanitize(playerIn, { x: 0, y: 0, z: 0 });
  const desired = sanitize(desiredIn, { x: player.x, y: player.y + 2.3, z: player.z - 3.2 });
  const occupied = insideBuilding(player.x, player.z, buildings);
  const floorY = player.y;
  const target: CameraVec = { ...desired };
  if (occupied) {
    target.y = Math.min(target.y, floorY + occupied.height - CEILING_PAD);
  }
  target.y = Math.max(occupied ? player.y + 1.1 : player.y + 1.6, target.y);

  let resolved: CameraVec | null = null;
  if (!cameraBlocked(target.x, target.y, target.z, buildings, occupied, floorY)) {
    resolved = target;
  } else {
    for (let t = 0.92; t >= MIN_BOOM / 4; t -= 0.08) {
      const sample: CameraVec = {
        x: lerp(player.x, target.x, t),
        y: lerp(player.y + 1.45, target.y, t),
        z: lerp(player.z, target.z, t),
      };
      if (occupied) sample.y = Math.min(sample.y, floorY + occupied.height - CEILING_PAD);
      if (!cameraBlocked(sample.x, sample.y, sample.z, buildings, occupied, floorY)) {
        resolved = sample;
        break;
      }
    }
  }

  if (!resolved) {
    resolved = {
      x: player.x,
      y: occupied ? Math.min(player.y + 1.55, player.y + occupied.height - CEILING_PAD) : Math.max(player.y + 1.6, player.y + 1.55),
      z: player.z,
    };
  }

  let safe = keepLookDistance(sanitize(resolved, player), player, desired, occupied);
  if (cameraBlocked(safe.x, safe.y, safe.z, buildings, occupied, floorY)) {
    for (let t = 0.85; t >= 0.2; t -= 0.1) {
      const pulled = {
        x: lerp(safe.x, player.x, t),
        y: safe.y,
        z: lerp(safe.z, player.z, t),
      };
      if (!cameraBlocked(pulled.x, pulled.y, pulled.z, buildings, occupied, floorY)) {
        safe = pulled;
        break;
      }
    }
  }
  if (occupied) safe.y = Math.min(safe.y, floorY + occupied.height - CEILING_PAD);
  safe.y = Math.max(player.y + 0.6, safe.y);
  return sanitize(keepLookDistance(safe, player, desired, occupied), { x: player.x, y: player.y + 1.7, z: player.z - 0.7 });
}

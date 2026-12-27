import { circleHitsBuildingWalls, isInsideEnterable, nearDoorway, pointInPolygon } from './collision.js';
import type { BuildingFeature } from './types.js';

export type CameraVec = { x: number; y: number; z: number };

const CAMERA_RADIUS = 0.28;
const CEILING_PAD = 0.35;
const MIN_BOOM = 0.18;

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
): boolean {
  if (occupied) {
    if (y > occupied.height - CEILING_PAD) return true;
    if (y < 0.2) return true;
    if (!pointInPolygon(x, z, occupied.pts)) return true;
  }
  for (const b of buildings) {
    if (circleHitsBuildingWalls(x, z, CAMERA_RADIUS, b)) return true;
    if (pointInPolygon(x, z, b.pts) && y < b.height + 0.55) {
      if (!occupied || b.id !== occupied.id) return true;
    }
  }
  return false;
}

export function resolveThirdPersonCamera(
  player: CameraVec,
  desired: CameraVec,
  buildings: BuildingFeature[],
): CameraVec {
  const occupied = insideBuilding(player.x, player.z, buildings);
  const target: CameraVec = { ...desired };
  if (occupied) {
    target.y = Math.min(target.y, occupied.height - CEILING_PAD);
  }
  target.y = Math.max(occupied ? 1.1 : 1.6, target.y);

  if (!cameraBlocked(target.x, target.y, target.z, buildings, occupied)) {
    return target;
  }

  for (let t = 0.92; t >= MIN_BOOM; t -= 0.08) {
    const sample: CameraVec = {
      x: lerp(player.x, target.x, t),
      y: lerp(player.y + 1.45, target.y, t),
      z: lerp(player.z, target.z, t),
    };
    if (occupied) sample.y = Math.min(sample.y, occupied.height - CEILING_PAD);
    if (!cameraBlocked(sample.x, sample.y, sample.z, buildings, occupied)) {
      return sample;
    }
  }

  return {
    x: player.x,
    y: occupied ? Math.min(player.y + 1.45, occupied.height - CEILING_PAD) : Math.max(1.6, player.y + 1.45),
    z: player.z,
  };
}

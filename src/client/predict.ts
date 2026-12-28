import { TICK_DT, WALK_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { resolveMovement } from '../shared/collision.js';
import { moveFromInput } from '../shared/movement.js';
import { moveSpeedMul } from '../shared/progression.js';
import type { BuildingFeature, Skills } from '../shared/types.js';

export type Pose = { x: number; y: number; z: number; yaw: number };

export function predictLocal(
  pose: Pose,
  input: { mx: number; mz: number; yaw: number; sprint: boolean },
  skills: Skills,
  buildings: BuildingFeature[],
  dt: number,
  groundAt?: (x: number, z: number) => number,
): Pose {
  const step = Math.min(0.05, Math.max(0, dt));
  const speed = (input.sprint ? SPRINT_SPEED : WALK_SPEED) * moveSpeedMul(skills);
  const moved = moveFromInput(input.mx, input.mz, input.yaw);
  const nx = pose.x + moved.x * speed * step;
  const nz = pose.z + moved.z * speed * step;
  const resolved = resolveMovement(pose.x, pose.z, nx, nz, buildings);
  const x = Number.isFinite(resolved.x) ? resolved.x : pose.x;
  const z = Number.isFinite(resolved.z) ? resolved.z : pose.z;
  const ground = groundAt ? groundAt(x, z) : 0;
  const airborne = Number.isFinite(pose.y) && pose.y > ground + 0.08;
  return {
    x,
    y: airborne ? pose.y : ground,
    z,
    yaw: input.yaw,
  };
}

export function reconcileLocal(predicted: Pose, server: Pose): Pose {
  if (![server.x, server.y, server.z].every(Number.isFinite)) return predicted;
  const err = Math.hypot(predicted.x - server.x, predicted.z - server.z);
  if (err > 2.5) return { ...server };
  return {
    x: predicted.x + (server.x - predicted.x) * 0.28,
    y: predicted.y + (server.y - predicted.y) * 0.35,
    z: predicted.z + (server.z - predicted.z) * 0.28,
    yaw: predicted.yaw,
  };
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const k = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    z: a.z + (b.z - a.z) * k,
    yaw: a.yaw + (b.yaw - a.yaw) * k,
  };
}

void TICK_DT;

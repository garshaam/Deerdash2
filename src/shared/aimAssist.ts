import { canAutoFocusPlayer } from './combat.js';

export type AimCandidate = {
  id: string;
  kind: 'deer' | 'player' | 'other';
  x: number;
  y: number;
  z: number;
};

export function pickAimAssistTarget(opts: {
  origin: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  candidates: AimCandidate[];
  lastHitBy: string | null;
  maxAngle?: number;
}): AimCandidate | null {
  const maxAngle = opts.maxAngle ?? 0.12;
  let best: AimCandidate | null = null;
  let bestScore = Infinity;
  const fx = Math.sin(opts.yaw) * Math.cos(opts.pitch);
  const fy = Math.sin(opts.pitch);
  const fz = Math.cos(opts.yaw) * Math.cos(opts.pitch);
  for (const c of opts.candidates) {
    if (c.kind === 'player' && !canAutoFocusPlayer({ targetId: c.id, lastHitBy: opts.lastHitBy })) {
      continue;
    }
    const dx = c.x - opts.origin.x;
    const dy = c.y - opts.origin.y;
    const dz = c.z - opts.origin.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const dot = (dx / len) * fx + (dy / len) * fy + (dz / len) * fz;
    const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (angle > maxAngle) continue;
    if (angle < bestScore) {
      bestScore = angle;
      best = c;
    }
  }
  return best;
}

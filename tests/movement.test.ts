import { describe, expect, it } from 'vitest';
import { moveFromInput } from '../src/shared/movement.ts';

describe('camera-relative movement', () => {
  it('strafes left on A and right on D while facing +Z', () => {
    const left = moveFromInput(-1, 0, 0);
    const right = moveFromInput(1, 0, 0);
    // yaw 0 faces +Z; camera right is -X
    expect(left.x).toBeGreaterThan(0.9);
    expect(right.x).toBeLessThan(-0.9);
    expect(Math.abs(left.z)).toBeLessThan(0.05);
    expect(Math.abs(right.z)).toBeLessThan(0.05);
  });

  it('keeps W forward and D to the camera right after turning', () => {
    const yaw = Math.PI / 2;
    const forward = moveFromInput(0, 1, yaw);
    const right = moveFromInput(1, 0, yaw);
    expect(forward.x).toBeGreaterThan(0.9);
    expect(Math.abs(forward.z)).toBeLessThan(0.05);
    expect(right.z).toBeGreaterThan(0.9);
    expect(Math.abs(right.x)).toBeLessThan(0.05);
  });
});

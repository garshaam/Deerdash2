export function moveFromInput(mx: number, mz: number, yaw: number): { x: number; z: number } {
  let x = mx;
  let z = mz;
  const len = Math.hypot(x, z);
  if (len > 1) {
    x /= len;
    z /= len;
  }
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // yaw 0 faces +Z. Camera right is -X, so D (mx > 0) strafes right.
  return {
    x: -x * cos + z * sin,
    z: x * sin + z * cos,
  };
}

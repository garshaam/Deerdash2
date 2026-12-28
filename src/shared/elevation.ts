import { chunkCoord, chunkKey, clamp, lerp } from './geo.js';
import type { HeightGrid, MapChunk } from './types.js';

export const HEIGHT_GRID_RES = 17;
export const VERTICAL_RELIEF = 1.5;

export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function elevationToWorldY(meters: number, datumMeters: number, relief = VERTICAL_RELIEF): number {
  return (meters - datumMeters) * relief;
}

export function interpolateHeightGrid(grid: HeightGrid, u: number, v: number): number {
  const res = grid.res;
  const x = clamp(u, 0, 1) * (res - 1);
  const z = clamp(v, 0, 1) * (res - 1);
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const x1 = Math.min(res - 1, x0 + 1);
  const z1 = Math.min(res - 1, z0 + 1);
  const tx = x - x0;
  const tz = z - z0;
  const h00 = grid.heights[z0 * res + x0] ?? 0;
  const h10 = grid.heights[z0 * res + x1] ?? h00;
  const h01 = grid.heights[z1 * res + x0] ?? h00;
  const h11 = grid.heights[z1 * res + x1] ?? h10;
  return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
}

export function sampleChunkHeight(grid: HeightGrid, localX: number, localZ: number, chunkSize: number): number {
  return interpolateHeightGrid(grid, localX / chunkSize, localZ / chunkSize);
}

export function worldHeightAt(
  chunks: Map<string, MapChunk> | Iterable<MapChunk>,
  x: number,
  z: number,
  chunkSize: number,
): number {
  const lookup =
    chunks instanceof Map
      ? chunks
      : new Map([...chunks].map((c) => [chunkKey(c.cx, c.cz), c]));
  const { cx, cz } = chunkCoord(x, z, chunkSize);
  const chunk = lookup.get(chunkKey(cx, cz));
  if (!chunk?.heightgrid) return 0;
  const localX = x - cx * chunkSize;
  const localZ = z - cz * chunkSize;
  return sampleChunkHeight(chunk.heightgrid, localX, localZ, chunkSize);
}

export function footprintHeights(
  pts: [number, number][],
  sample: (x: number, z: number) => number,
): { min: number; max: number; avg: number } {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  for (const [x, z] of pts) {
    const h = sample(x, z);
    min = Math.min(min, h);
    max = Math.max(max, h);
    sum += h;
    n++;
  }
  if (!n) return { min: 0, max: 0, avg: 0 };
  return { min, max, avg: sum / n };
}

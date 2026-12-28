import { INTEREST_CHUNK_RADIUS } from './constants.js';
import { chunkCoord, chunkKey } from './geo.js';

export type ChunkId = { cx: number; cz: number };

export function nearbyChunks(
  x: number,
  z: number,
  chunkSize: number,
  radius = INTEREST_CHUNK_RADIUS,
): ChunkId[] {
  const { cx, cz } = chunkCoord(x, z, chunkSize);
  const out: ChunkId[] = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      out.push({ cx: cx + dx, cz: cz + dz });
    }
  }
  return out;
}

export function diffChunks(
  loaded: Iterable<string>,
  needed: ChunkId[],
): { load: ChunkId[]; unload: string[] } {
  const needSet = new Set(needed.map((c) => chunkKey(c.cx, c.cz)));
  const have = new Set(loaded);
  const load = needed.filter((c) => !have.has(chunkKey(c.cx, c.cz)));
  const unload = [...have].filter((k) => !needSet.has(k));
  return { load, unload };
}

export function shouldKeepChunk(
  cx: number,
  cz: number,
  playerCx: number,
  playerCz: number,
  radius = INTEREST_CHUNK_RADIUS,
): boolean {
  return Math.abs(cx - playerCx) <= radius && Math.abs(cz - playerCz) <= radius;
}

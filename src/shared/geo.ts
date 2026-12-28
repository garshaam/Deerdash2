import type { BBox } from './types.js';

const METERS_PER_DEG_LAT = 111_320;

export function metersPerDegLon(lat: number): number {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

export function projectLatLon(
  lat: number,
  lon: number,
  bbox: BBox,
  scale: number,
): { x: number; z: number } {
  const originLat = bbox.south;
  const originLon = bbox.west;
  const midLat = (bbox.south + bbox.north) / 2;
  const x = (lon - originLon) * metersPerDegLon(midLat) * scale;
  const z = (lat - originLat) * METERS_PER_DEG_LAT * scale;
  return { x, z };
}

export function worldSize(bbox: BBox, scale: number): { width: number; depth: number } {
  const nw = projectLatLon(bbox.north, bbox.west, bbox, scale);
  const se = projectLatLon(bbox.south, bbox.east, bbox, scale);
  return { width: se.x - nw.x, depth: nw.z - se.z };
}

export function chunkCoord(x: number, z: number, chunkSize: number): { cx: number; cz: number } {
  return { cx: Math.floor(x / chunkSize), cz: Math.floor(z / chunkSize) };
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

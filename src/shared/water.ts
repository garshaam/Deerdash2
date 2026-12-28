import { distToSegment, pointInPolygon } from './collision.js';
import type { WaterFeature } from './types.js';

export function lakeMichiganPolygon(
  shore: [number, number][],
  width: number,
  depth: number,
): WaterFeature {
  const ordered = [...shore].sort((a, b) => a[1] - b[1]);
  const first = ordered[0] || [width - 900, 0];
  const last = ordered[ordered.length - 1] || [width - 900, depth];
  const pts: [number, number][] = [
    ...ordered.map(([x, z]) => [round(x), round(z)] as [number, number]),
    [round(width), round(last[1])],
    [round(width), round(depth)],
    [round(width), 0],
    [round(width), round(first[1])],
    [round(first[0]), round(first[1])],
  ];
  return { id: 'lake-michigan', name: 'Lake Michigan', kind: 'lake', closed: true, pts };
}

export function shorelineFromLake(lake: WaterFeature, bands = 64, depth: number): [number, number][] {
  const shore: [number, number][] = [];
  for (let i = 0; i <= bands; i++) {
    const z = (depth * i) / bands;
    const slice = lake.pts.filter((p) => Math.abs(p[1] - z) <= depth / bands + 8);
    if (!slice.length) continue;
    slice.sort((a, b) => a[0] - b[0]);
    shore.push(slice[0]);
  }
  return shore;
}

export function pointInWater(x: number, z: number, waters: WaterFeature[], riverPad = 12): boolean {
  for (const water of waters) {
    if (water.closed && water.pts.length >= 3) {
      if (pointInPolygon(x, z, water.pts)) return true;
      continue;
    }
    const width = water.kind === 'river' ? Math.max(riverPad, 14) : riverPad;
    for (let i = 0; i < water.pts.length - 1; i++) {
      const hit = distToSegment(x, z, water.pts[i][0], water.pts[i][1], water.pts[i + 1][0], water.pts[i + 1][1]);
      if (hit.dist <= width) return true;
    }
  }
  return false;
}

export function clipPolygonToRect(
  pts: [number, number][],
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): [number, number][] {
  const clipEdge = (
    input: [number, number][],
    inside: (p: [number, number]) => boolean,
    intersect: (a: [number, number], b: [number, number]) => [number, number],
  ): [number, number][] => {
    if (!input.length) return [];
    const out: [number, number][] = [];
    let prev = input[input.length - 1];
    for (const cur of input) {
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
      prev = cur;
    }
    return out;
  };
  let ring = pts[0] && pts[pts.length - 1] && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
    ? pts.slice(0, -1)
    : [...pts];
  ring = clipEdge(ring, (p) => p[0] >= minX, (a, b) => [minX, a[1] + ((b[1] - a[1]) * (minX - a[0])) / ((b[0] - a[0]) || 1e-9)]);
  ring = clipEdge(ring, (p) => p[0] <= maxX, (a, b) => [maxX, a[1] + ((b[1] - a[1]) * (maxX - a[0])) / ((b[0] - a[0]) || 1e-9)]);
  ring = clipEdge(ring, (p) => p[1] >= minZ, (a, b) => [a[0] + ((b[0] - a[0]) * (minZ - a[1])) / ((b[1] - a[1]) || 1e-9), minZ]);
  ring = clipEdge(ring, (p) => p[1] <= maxZ, (a, b) => [a[0] + ((b[0] - a[0]) * (maxZ - a[1])) / ((b[1] - a[1]) || 1e-9), maxZ]);
  if (ring.length < 3) return [];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
  return ring.map(([x, z]) => [round(x), round(z)]);
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

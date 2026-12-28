import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateMapFromOsm } from '../src/tools/generate-map.ts';
import { isCuratedEnterable } from '../src/shared/buildings.ts';
import { pointInWater, lakeMichiganPolygon } from '../src/shared/water.ts';
import { deerSpawnClearOfWater } from '../src/shared/collision.ts';
import { TEXTURE_KINDS, makeTexturePixels } from '../src/shared/textures.ts';
import { CRITTER_KINDS, pickCritterKind, critterCanSpawn } from '../src/shared/critters.ts';
import type { CityConfig, MapChunk } from '../src/shared/types.ts';
import type { OsmBundle } from '../src/tools/osm.ts';

const config: CityConfig = JSON.parse(fs.readFileSync('maps/configs/mequon-madness.json', 'utf8'));

function loadChunks(): { manifest: { worldSize: { width: number; depth: number }; chunkSize: number }; chunks: MapChunk[] } {
  const manifest = JSON.parse(fs.readFileSync('maps/mequon-madness/manifest.json', 'utf8'));
  const chunks = manifest.chunks.map((entry: { file: string }) =>
    JSON.parse(fs.readFileSync(path.join('maps/mequon-madness', entry.file), 'utf8')),
  );
  return { manifest, chunks };
}

describe('Milestone 2 terrain detail map coverage', () => {
  it('stores a heightgrid on every committed chunk', () => {
    const { chunks } = loadChunks();
    expect(chunks.length).toBeGreaterThan(50);
    for (const chunk of chunks) {
      expect(chunk.heightgrid).toBeTruthy();
      expect(chunk.heightgrid!.res).toBeGreaterThanOrEqual(9);
      expect(chunk.heightgrid!.heights.length).toBe(chunk.heightgrid!.res * chunk.heightgrid!.res);
      expect(chunk.heightgrid!.heights.every((h) => Number.isFinite(h))).toBe(true);
    }
    const relief = chunks.flatMap((c) => c.heightgrid!.heights);
    expect(Math.max(...relief) - Math.min(...relief)).toBeGreaterThan(8);
  });

  it('fills Lake Michigan cleanly to the eastern map border', () => {
    const { manifest, chunks } = loadChunks();
    const lakes = chunks.flatMap((c) => c.water.filter((w) => w.name === 'Lake Michigan' || w.kind === 'lake'));
    expect(lakes.length).toBeGreaterThan(0);
    const maxX = Math.max(...lakes.flatMap((w) => w.pts.map((p) => p[0])));
    expect(maxX).toBeGreaterThanOrEqual(manifest.worldSize.width - 2);
    const eastX = manifest.worldSize.width - 40;
    const midZ = manifest.worldSize.depth * 0.5;
    expect(pointInWater(eastX, midZ, chunks.flatMap((c) => c.water))).toBe(true);
    const eastChunks = chunks.filter((c) => c.cx >= 19);
    expect(eastChunks.length).toBeGreaterThan(0);
    expect(eastChunks.every((c) => c.water.some((w) => w.name === 'Lake Michigan'))).toBe(true);
  });

  it('never places deer anchors, trees, or chests in Lake Michigan or other water', () => {
    const { chunks } = loadChunks();
    const waters = chunks.flatMap((c) => c.water);
    for (const chunk of chunks) {
      for (const a of chunk.deerAnchors) {
        expect(deerSpawnClearOfWater(a.x, a.z, waters)).toBe(true);
        expect(pointInWater(a.x, a.z, waters)).toBe(false);
      }
      for (const t of chunk.trees) expect(pointInWater(t.x, t.z, waters)).toBe(false);
      for (const c of chunk.chests) {
        if (c.buildingId) continue;
        expect(pointInWater(c.x, c.z, waters)).toBe(false);
      }
    }
  });

  it('keeps every OSM building footprint and only curated POIs enterable', () => {
    const { chunks } = loadChunks();
    const buildings = chunks.flatMap((c) => c.buildings);
    const unique = new Map(buildings.map((b) => [b.id, b]));
    expect(unique.size).toBeGreaterThan(8000);
    const enterable = [...unique.values()].filter((b) => b.enterable);
    expect(enterable.length).toBeGreaterThan(8);
    expect(enterable.length).toBeLessThan(unique.size * 0.2);
    expect(enterable.some((b) => b.fakeName === 'Cowy Mooey')).toBe(true);
    expect(enterable.every((b) => isCuratedEnterable(b))).toBe(true);
    expect([...unique.values()].filter((b) => !b.enterable).every((b) => !b.doorway)).toBe(true);
  });

  it('bakes prioritized landcover for roadsides, grass, woods, parking, and shore', () => {
    const { chunks } = loadChunks();
    const kinds = new Set(chunks.flatMap((c) => (c.landcover || []).map((f) => f.kind)));
    expect(kinds.has('grass')).toBe(true);
    expect(kinds.has('woods')).toBe(true);
    expect(kinds.has('parking')).toBe(true);
    expect(chunks.some((c) => (c.landcover || []).some((f) => f.kind === 'beach' || f.kind === 'shore'))).toBe(true);
  });
});

describe('lake polygon builder', () => {
  it('closes Lake Michigan from the shoreline to the east border', () => {
    const shore: [number, number][] = [
      [15000, 0],
      [15200, 4000],
      [14900, 8000],
      [15100, 10686.7],
    ];
    const lake = lakeMichiganPolygon(shore, 21746.6, 10686.7);
    expect(lake.closed).toBe(true);
    expect(Math.max(...lake.pts.map((p) => p[0]))).toBeGreaterThanOrEqual(21746.6);
    expect(pointInWater(21000, 5000, [lake])).toBe(true);
    expect(pointInWater(14000, 5000, [lake])).toBe(false);
  });
});

describe('terrain textures and ambient critters', () => {
  it('builds crisp low-resolution textures for terrain and buildings', () => {
    for (const kind of TEXTURE_KINDS) {
      const tex = makeTexturePixels(kind, 16);
      expect(tex.size).toBe(16);
      expect(tex.pixels.length).toBe(16 * 16 * 4);
      const unique = new Set<string>();
      for (let i = 0; i < tex.pixels.length; i += 4) unique.add(`${tex.pixels[i]},${tex.pixels[i + 1]},${tex.pixels[i + 2]}`);
      expect(unique.size).toBeGreaterThan(1);
    }
  });

  it('places squirrels, rabbits, chipmunks, and shore birds on valid ground', () => {
    expect(CRITTER_KINDS).toEqual(['squirrel', 'rabbit', 'chipmunk', 'gull']);
    expect(pickCritterKind('woods', () => 0.1)).toBe('squirrel');
    expect(pickCritterKind('grass', () => 0.8)).toBe('rabbit');
    expect(pickCritterKind('shore', () => 0.2)).toBe('gull');
    expect(critterCanSpawn('grass', false)).toBe(true);
    expect(critterCanSpawn('woods', false)).toBe(true);
    expect(critterCanSpawn('road', false)).toBe(true);
    expect(critterCanSpawn('water', true)).toBe(false);
  });
});

describe('generator lake, water spawn, and curated interiors', () => {
  it('does not mark ordinary houses enterable and keeps grocery POIs enterable', () => {
    const tiny: CityConfig = {
      ...config,
      id: 'tiny-m2',
      bbox: { south: 43.219, west: -87.99, north: 43.222, east: -87.983 },
      chunkSize: 256,
      spawns: [{ id: 'cowy-mooey', label: 'Cowy Mooey', lat: 43.2205, lon: -87.9846 }],
    };
    const bundle: OsmBundle = {
      roads: { elements: [] },
      buildings: {
        elements: [
          {
            type: 'way',
            id: 2,
            tags: { building: 'retail', name: 'Piggly Wiggly', shop: 'supermarket' },
            geometry: [
              { lat: 43.22045, lon: -87.9847 },
              { lat: 43.22045, lon: -87.9845 },
              { lat: 43.22055, lon: -87.9845 },
              { lat: 43.22055, lon: -87.9847 },
              { lat: 43.22045, lon: -87.9847 },
            ],
          },
          {
            type: 'way',
            id: 3,
            tags: { building: 'house' },
            geometry: [
              { lat: 43.2207, lon: -87.9852 },
              { lat: 43.2207, lon: -87.9850 },
              { lat: 43.22082, lon: -87.9850 },
              { lat: 43.22082, lon: -87.9852 },
              { lat: 43.2207, lon: -87.9852 },
            ],
          },
        ],
      },
      water: { elements: [] },
      pois: { elements: [] },
      landcover: { elements: [] },
    };
    const { chunks } = generateMapFromOsm(tiny, bundle);
    const buildings = chunks.flatMap((c) => c.buildings);
    const shop = buildings.find((b) => b.fakeName === 'Cowy Mooey');
    const house = buildings.find((b) => b.kind === 'house');
    expect(shop?.enterable).toBe(true);
    expect(house?.enterable).toBe(false);
  });
});

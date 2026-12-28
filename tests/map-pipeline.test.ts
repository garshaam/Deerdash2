import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { nearbyChunks, diffChunks } from '../src/shared/chunkStream.ts';
import { generateMapFromOsm } from '../src/tools/generate-map.ts';
import type { CityConfig } from '../src/shared/types.ts';
import type { OsmBundle } from '../src/tools/osm.ts';

const config: CityConfig = JSON.parse(fs.readFileSync('maps/configs/mequon-madness.json', 'utf8'));

describe('map pipeline and chunk streaming', () => {
  it('loads the committed Mequon Madness manifest and chunks', () => {
    const manifest = JSON.parse(fs.readFileSync('maps/mequon-madness/manifest.json', 'utf8'));
    expect(manifest.id).toBe('mequon-madness');
    expect(manifest.scale).toBe(1.5);
    expect(manifest.chunks.length).toBeGreaterThan(50);
    expect(manifest.spawns.some((s: { id: string; label: string }) => s.id === 'cowy-mooey' && s.label === 'Cowy Mooey')).toBe(true);
    const first = manifest.chunks[0];
    const chunk = JSON.parse(fs.readFileSync(path.join('maps/mequon-madness', first.file), 'utf8'));
    expect(chunk).toHaveProperty('roads');
    expect(chunk).toHaveProperty('buildings');
  });

  it('includes real Mequon geography markers with fake-safe labels', () => {
    const files = fs.readdirSync('maps/mequon-madness/chunks');
    const roads = new Set<string>();
    const waters = new Set<string>();
    for (const f of files) {
      const chunk = JSON.parse(fs.readFileSync(path.join('maps/mequon-madness/chunks', f), 'utf8'));
      for (const r of chunk.roads) if (r.name) roads.add(r.name);
      for (const w of chunk.water) if (w.name) waters.add(w.name);
    }
    for (const name of ['I-43', 'Port Washington Road', 'Mequon Road', 'Cedarburg Road', 'Donges Bay Road', 'Highland Road']) {
      expect(roads.has(name)).toBe(true);
    }
    expect(waters.has('Lake Michigan')).toBe(true);
    expect(waters.has('Milwaukee River')).toBe(true);
  });

  it('streams nearby chunks and unloads distant ones', () => {
    const near = nearbyChunks(17073, 3416, 1024, 1);
    expect(near.length).toBe(9);
    const loaded = near.map((c) => `${c.cx}_${c.cz}`);
    const moved = nearbyChunks(17073 + 5000, 3416, 1024, 1);
    const diff = diffChunks(loaded, moved);
    expect(diff.unload.length).toBeGreaterThan(0);
    expect(diff.load.length).toBeGreaterThan(0);
  });

  it('can generate a tiny map from fixture OSM without network', () => {
    const tiny: CityConfig = {
      ...config,
      id: 'tiny',
      bbox: { south: 43.219, west: -87.99, north: 43.222, east: -87.983 },
      chunkSize: 256,
      spawns: [{ id: 'cowy-mooey', label: 'Cowy Mooey', lat: 43.2205, lon: -87.9846 }],
    };
    const bundle: OsmBundle = {
      roads: {
        elements: [
          {
            type: 'way',
            id: 1,
            tags: { highway: 'primary', name: 'Mequon Road' },
            geometry: [
              { lat: 43.2204, lon: -87.9895 },
              { lat: 43.2204, lon: -87.9891 },
            ],
          },
        ],
      },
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
        ],
      },
      water: { elements: [] },
      pois: { elements: [] },
    };
    const { manifest, chunks } = generateMapFromOsm(tiny, bundle);
    expect(manifest.scale).toBe(1.5);
    expect(chunks.length).toBeGreaterThan(0);
    const names = chunks.flatMap((c) => c.buildings.map((b) => b.fakeName));
    expect(names).toContain('Cowy Mooey');
    expect(names.join(' ')).not.toMatch(/Piggly/i);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { nearbyChunks } from '../shared/chunkStream.js';
import { chunkKey } from '../shared/geo.js';
import type { BuildingFeature, MapChunk, MapManifest } from '../shared/types.js';
import { mapsDir } from './paths.js';

export class MapStore {
  manifest: MapManifest;
  private dir: string;
  private cache = new Map<string, MapChunk>();
  private available = new Set<string>();

  constructor(mapId = 'mequon-madness') {
    this.dir = path.join(mapsDir(), mapId);
    this.manifest = JSON.parse(fs.readFileSync(path.join(this.dir, 'manifest.json'), 'utf8')) as MapManifest;
    for (const c of this.manifest.chunks) this.available.add(chunkKey(c.cx, c.cz));
  }

  hasChunk(cx: number, cz: number): boolean {
    return this.available.has(chunkKey(cx, cz));
  }

  allChunks(): MapChunk[] {
    const out: MapChunk[] = [];
    for (const entry of this.manifest.chunks) {
      const chunk = this.getChunk(entry.cx, entry.cz);
      if (chunk) out.push(chunk);
    }
    return out;
  }

  getChunk(cx: number, cz: number): MapChunk | null {
    const key = chunkKey(cx, cz);
    if (!this.available.has(key)) return null;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const file = path.join(this.dir, 'chunks', `${cx}_${cz}.json`);
    const chunk = JSON.parse(fs.readFileSync(file, 'utf8')) as MapChunk;
    this.cache.set(key, chunk);
    return chunk;
  }

  chunksAround(x: number, z: number, radius = 2): MapChunk[] {
    const ids = nearbyChunks(x, z, this.manifest.chunkSize, radius);
    const out: MapChunk[] = [];
    for (const id of ids) {
      const c = this.getChunk(id.cx, id.cz);
      if (c) out.push(c);
    }
    return out;
  }

  buildingsAround(x: number, z: number, radius = 2): BuildingFeature[] {
    const seen = new Set<string>();
    const out: BuildingFeature[] = [];
    for (const c of this.chunksAround(x, z, radius)) {
      for (const b of c.buildings) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        out.push(b);
      }
    }
    return out;
  }

  defaultSpawn() {
    return this.manifest.spawns.find((s) => s.id === this.manifest.defaultSpawnId) || this.manifest.spawns[0];
  }
}

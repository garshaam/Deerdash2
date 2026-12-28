import fs from 'node:fs';
import path from 'node:path';
import { decorateEnterable, isCuratedEnterable } from '../shared/buildings.js';
import { deerSpawnClearOfWater } from '../shared/collision.js';
import { chunkCoord, hashString, projectLatLon, seededRandom } from '../shared/geo.js';
import { clipPolygonToRect, lakeMichiganPolygon, pointInWater, shorelineFromLake } from '../shared/water.js';
import type {
  CityConfig,
  LandcoverFeature,
  LandcoverKind,
  MapChunk,
  MapManifest,
  WaterFeature,
} from '../shared/types.js';
import { bakeChunkHeightGrid, buildWorldHeightSampler, fetchDemTiles } from './dem.js';
import { fetchOverpassDoc, overpassQueries, type OsmDoc, type OsmRelation } from './osm.js';

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function closeRing(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) return [...pts, [a[0], a[1]]];
  return pts;
}

function landcoverKind(tags: Record<string, string> | undefined): LandcoverKind | null {
  if (!tags) return null;
  if (tags.amenity === 'parking') return 'parking';
  if (tags.natural === 'beach' || tags.natural === 'sand') return 'beach';
  if (tags.natural === 'wood' || tags.landuse === 'forest' || tags.natural === 'scrub') return 'woods';
  if (
    tags.landuse === 'grass' ||
    tags.landuse === 'meadow' ||
    tags.landuse === 'recreation_ground' ||
    tags.landuse === 'village_green' ||
    tags.landuse === 'cemetery' ||
    tags.leisure === 'park' ||
    tags.leisure === 'pitch' ||
    tags.leisure === 'golf_course' ||
    tags.leisure === 'garden' ||
    tags.leisure === 'playground' ||
    tags.natural === 'grassland' ||
    tags.natural === 'heath'
  ) {
    return 'grass';
  }
  return null;
}

function loadChunks(dir: string, manifest: MapManifest): Map<string, MapChunk> {
  const map = new Map<string, MapChunk>();
  for (const entry of manifest.chunks) {
    const chunk = readJson<MapChunk>(path.join(dir, entry.file));
    chunk.landcover = chunk.landcover || [];
    map.set(`${chunk.cx}_${chunk.cz}`, chunk);
  }
  return map;
}

function ensure(map: Map<string, MapChunk>, cx: number, cz: number): MapChunk {
  const key = `${cx}_${cz}`;
  let chunk = map.get(key);
  if (!chunk) {
    chunk = { cx, cz, roads: [], water: [], buildings: [], trees: [], chests: [], deerAnchors: [], landcover: [] };
    map.set(key, chunk);
  }
  return chunk;
}

function addFeature(map: Map<string, MapChunk>, pts: [number, number][], chunkSize: number, fn: (chunk: MapChunk) => void) {
  const seen = new Set<string>();
  for (const [x, z] of pts) {
    const { cx, cz } = chunkCoord(x, z, chunkSize);
    const key = `${cx}_${cz}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fn(ensure(map, cx, cz));
  }
}

function existingLake(chunks: Map<string, MapChunk>): WaterFeature | null {
  for (const chunk of chunks.values()) {
    const lake = chunk.water.find((w) => w.name === 'Lake Michigan' || w.id === 'lake-michigan');
    if (lake) return lake;
  }
  return null;
}

function ingestLandcover(map: Map<string, MapChunk>, doc: OsmDoc, config: CityConfig, width: number, depth: number) {
  for (const el of doc.elements) {
    const tags = el.tags || {};
    const kind = landcoverKind(tags);
    if (!kind) continue;
    const geoms: { lat: number; lon: number }[][] = [];
    if (el.type === 'way' && el.geometry?.length) geoms.push(el.geometry);
    if (el.type === 'relation') {
      for (const m of (el as OsmRelation).members || []) {
        if (m.role && m.role !== 'outer') continue;
        if (m.geometry?.length) geoms.push(m.geometry);
      }
    }
    for (const geom of geoms) {
      let pts = geom.map((g) => {
        const p = projectLatLon(g.lat, g.lon, config.bbox, config.scale);
        return [round(p.x), round(p.z)] as [number, number];
      });
      pts = pts.filter(([x, z]) => x >= -80 && z >= -80 && x <= width + 80 && z <= depth + 80);
      pts = closeRing(pts);
      if (pts.length < 4) continue;
      const feature: LandcoverFeature = { id: `lc${el.id}-${kind}`, kind, pts };
      addFeature(map, pts, config.chunkSize, (c) => {
        c.landcover = c.landcover || [];
        if (!c.landcover.some((f) => f.id === feature.id)) c.landcover.push(feature);
      });
    }
  }
}

async function main() {
  const config = readJson<CityConfig>('maps/configs/mequon-madness.json');
  const outDir = 'maps/mequon-madness';
  const manifest = readJson<MapManifest>(path.join(outDir, 'manifest.json'));
  const chunks = loadChunks(outDir, manifest);
  const width = manifest.worldSize.width;
  const depth = manifest.worldSize.depth;

  console.log('Fetching DEM tiles...');
  const tiles = await fetchDemTiles(config.bbox);
  const sampler = buildWorldHeightSampler(config, tiles);
  console.log(`DEM datum ${sampler.datum.toFixed(1)} m`);

  console.log('Fetching landcover...');
  const queries = overpassQueries(config);
  const landcover = await fetchOverpassDoc(config, queries.landcover!);
  ingestLandcover(chunks, landcover, config, width, depth);

  const oldLake = existingLake(chunks);
  const shore = oldLake ? shorelineFromLake(oldLake, 72, depth) : [];
  const lake = lakeMichiganPolygon(
    shore.length >= 2
      ? shore
      : [
          [width - 2200, 0],
          [width - 2400, depth * 0.5],
          [width - 2100, depth],
        ],
    width,
    depth,
  );

  const cols = Math.ceil(width / config.chunkSize);
  const rows = Math.ceil(depth / config.chunkSize);
  for (let cz = -1; cz <= rows; cz++) {
    for (let cx = -1; cx <= cols; cx++) {
      const clipped = clipPolygonToRect(
        lake.pts,
        cx * config.chunkSize,
        cz * config.chunkSize,
        (cx + 1) * config.chunkSize,
        (cz + 1) * config.chunkSize,
      );
      const key = `${cx}_${cz}`;
      if (clipped.length >= 4) {
        const chunk = ensure(chunks, cx, cz);
        chunk.water = chunk.water.filter((w) => w.id !== 'lake-michigan' && w.name !== 'Lake Michigan');
        chunk.water.push({ ...lake, pts: clipped });
      } else if (chunks.has(key)) {
        const chunk = chunks.get(key)!;
        chunk.water = chunk.water.filter((w) => w.id !== 'lake-michigan' && w.name !== 'Lake Michigan');
      }
    }
  }

  const rebuiltShore = shorelineFromLake(lake, 48, depth);
  for (let i = 0; i < rebuiltShore.length - 1; i++) {
    const a = rebuiltShore[i];
    const b = rebuiltShore[i + 1];
    const beach: LandcoverFeature = {
      id: `beach-${i}`,
      kind: 'beach',
      pts: closeRing([
        [round(a[0] - 36), round(a[1])],
        [round(a[0] + 12), round(a[1])],
        [round(b[0] + 12), round(b[1])],
        [round(b[0] - 36), round(b[1])],
      ]),
    };
    addFeature(chunks, beach.pts, config.chunkSize, (c) => {
      c.landcover = c.landcover || [];
      c.landcover.push(beach);
    });
  }

  const waters = [...chunks.values()].flatMap((c) => c.water);
  let enterableCount = 0;
  const seenBuildings = new Set<string>();

  for (const chunk of chunks.values()) {
    const localRng = seededRandom(hashString(`${config.id}:m2:${chunk.cx}:${chunk.cz}`));
    chunk.trees = chunk.trees.filter((t) => !pointInWater(t.x, t.z, waters));
    chunk.deerAnchors = chunk.deerAnchors.filter((a) => deerSpawnClearOfWater(a.x, a.z, waters));
    chunk.chests = chunk.chests.filter((c) => c.buildingId || !pointInWater(c.x, c.z, waters));

    const woods = (chunk.landcover || []).filter((f) => f.kind === 'woods');
    if (woods.length) {
      for (let i = 0; i < 22; i++) {
        const x = round(chunk.cx * config.chunkSize + localRng() * config.chunkSize);
        const z = round(chunk.cz * config.chunkSize + localRng() * config.chunkSize);
        if (pointInWater(x, z, waters)) continue;
        chunk.trees.push({ x, z, s: 0.9 + localRng() * 0.9 });
      }
    }

    for (const b of chunk.buildings) {
      if (seenBuildings.has(b.id)) continue;
      seenBuildings.add(b.id);
      const curated = isCuratedEnterable(b);
      if (curated) {
        const decorated = b.enterable ? b : decorateEnterable({ ...b, enterable: true }, config.scale);
        for (const other of chunks.values()) {
          for (let i = 0; i < other.buildings.length; i++) {
            if (other.buildings[i].id === b.id) other.buildings[i] = { ...decorated, pts: other.buildings[i].pts };
          }
        }
        enterableCount++;
      } else {
        for (const other of chunks.values()) {
          for (const copy of other.buildings) {
            if (copy.id !== b.id) continue;
            copy.enterable = false;
            delete copy.doorway;
            delete copy.interiorCover;
            delete copy.chests;
          }
          other.chests = other.chests.filter((c) => c.buildingId !== b.id);
        }
      }
    }
  }

  // Keep spawn POIs enterable even if names were applied after the curated check.
  for (const spawn of manifest.spawns) {
    let best: (typeof chunks extends Map<string, infer C> ? C : never)['buildings'][number] | null = null;
    let bestD = 90;
    for (const chunk of chunks.values()) {
      for (const b of chunk.buildings) {
        const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
        const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
        const d = Math.hypot(cx - spawn.x, cz - spawn.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    if (best && !best.enterable) {
      Object.assign(best, decorateEnterable({ ...best, enterable: true, fakeName: best.fakeName || spawn.label }, config.scale));
      enterableCount++;
    }
  }

  for (const chunk of chunks.values()) {
    chunk.heightgrid = bakeChunkHeightGrid(chunk.cx, chunk.cz, config.chunkSize, sampler.worldYAt, (x, z, y) =>
      pointInWater(x, z, waters) ? Math.min(y, 0.4) : y,
    );
    if (!chunk.landcover) chunk.landcover = [];
  }

  const chunkList = [...chunks.values()].filter(
    (c) => c.roads.length || c.water.length || c.buildings.length || c.deerAnchors.length || (c.landcover && c.landcover.length) || c.heightgrid,
  );
  chunkList.sort((a, b) => a.cz - b.cz || a.cx - b.cx);

  const nextManifest: MapManifest = {
    ...manifest,
    chunks: chunkList.map((c) => ({ cx: c.cx, cz: c.cz, file: `chunks/${c.cx}_${c.cz}.json` })),
    enterableCount,
  };

  fs.rmSync(path.join(outDir, 'chunks'), { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'chunks'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(nextManifest));
  for (const chunk of chunkList) {
    fs.writeFileSync(path.join(outDir, 'chunks', `${chunk.cx}_${chunk.cz}.json`), JSON.stringify(chunk));
  }
  console.log(`Baked ${chunkList.length} chunks, enterable=${enterableCount}, datum=${sampler.datum.toFixed(1)}m`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

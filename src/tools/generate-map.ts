import fs from 'node:fs';
import path from 'node:path';
import { decorateEnterable } from '../shared/buildings.js';
import { chunkCoord, chunkKey, hashString, projectLatLon, seededRandom, worldSize } from '../shared/geo.js';
import { containsRealBusinessName, resolveFakeName } from '../shared/names.js';
import type {
  BuildingFeature,
  CityConfig,
  DeerAnchor,
  MapChunk,
  MapManifest,
  RoadFeature,
  SpawnPoint,
  TreeFeature,
  WaterFeature,
} from '../shared/types.js';
import { displayRoadName, fetchOverpassBundle, roadWidth, type OsmBundle, type OsmDoc, type OsmRelation, type OsmWay } from './osm.js';

type Args = { config: string; out: string; osmDir?: string; fetch: boolean };

function parseArgs(argv: string[]): Args {
  const args: Args = {
    config: 'maps/configs/mequon-madness.json',
    out: 'maps/mequon-madness',
    fetch: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') args.config = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--osm-dir') args.osmDir = argv[++i];
    else if (a === '--fetch') args.fetch = true;
  }
  return args;
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function loadOsmDir(dir: string): OsmBundle {
  const read = (name: string): OsmDoc => {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return { elements: [] };
    return readJson<OsmDoc>(p);
  };
  return {
    roads: read('roads.json'),
    buildings: read('buildings.json'),
    water: read('water.json'),
    pois: read('pois.json'),
    lake: fs.existsSync(path.join(dir, 'lake.json')) ? read('lake.json') : undefined,
  };
}

function simplify(pts: [number, number][], maxPts = 18): [number, number][] {
  if (pts.length <= maxPts) return pts.map(([x, z]) => [round(x), round(z)]);
  const step = (pts.length - 1) / (maxPts - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPts; i++) {
    const idx = Math.round(i * step);
    out.push([round(pts[idx][0]), round(pts[idx][1])]);
  }
  return out;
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

function projectWay(way: OsmWay, config: CityConfig): [number, number][] {
  return (way.geometry || []).map((g) => {
    const p = projectLatLon(g.lat, g.lon, config.bbox, config.scale);
    return [p.x, p.z] as [number, number];
  });
}

function clipToWorld(pts: [number, number][], width: number, depth: number, pad = 80): [number, number][] {
  return pts.filter(([x, z]) => x >= -pad && z >= -pad && x <= width + pad && z <= depth + pad);
}

function poiIndex(pois: OsmDoc, config: CityConfig): { x: number; z: number; name: string; shop?: string; amenity?: string }[] {
  const out: { x: number; z: number; name: string; shop?: string; amenity?: string }[] = [];
  for (const el of pois.elements) {
    const tags = el.tags || {};
    if (!tags.name) continue;
    let lat: number | undefined;
    let lon: number | undefined;
    if (el.type === 'node') {
      lat = el.lat;
      lon = el.lon;
    } else if (el.type === 'way') {
      lat = el.center?.lat ?? el.geometry?.[0]?.lat;
      lon = el.center?.lon ?? el.geometry?.[0]?.lon;
    }
    if (lat == null || lon == null) continue;
    const p = projectLatLon(lat, lon, config.bbox, config.scale);
    out.push({ x: p.x, z: p.z, name: tags.name, shop: tags.shop, amenity: tags.amenity });
  }
  return out;
}

function nearestPoi(
  x: number,
  z: number,
  pois: { x: number; z: number; name: string; shop?: string; amenity?: string }[],
  maxDist = 28,
) {
  let best = null as (typeof pois)[number] | null;
  let bestD = maxDist;
  for (const p of pois) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function isGrocery(shop: string | undefined, amenity: string | undefined, name: string, config: CityConfig): boolean {
  const kind = shop || amenity || '';
  if (config.groceryKinds.includes(kind)) return true;
  return /piggly|sendik|meijer|aldi|grocery|supermarket|pick/i.test(name);
}

function isHotspotKind(shop: string | undefined, amenity: string | undefined, building: string | undefined, grocery: boolean, config: CityConfig): boolean {
  if (grocery) return false;
  const kind = shop || amenity || building || '';
  if (config.hotspotKinds.includes(kind)) return true;
  return building === 'retail' || building === 'warehouse' || building === 'commercial' || amenity === 'hospital';
}

function shouldEnter(kind: string, shop: string | undefined, grocery: boolean, rng: () => number, config: CityConfig): boolean {
  if (grocery || shop) return true;
  if (config.enterableKinds.includes(kind)) {
    if (kind === 'house' || kind === 'residential' || kind === 'yes') return rng() < 0.12;
    return true;
  }
  return false;
}

function lakePolygon(bundle: OsmBundle, config: CityConfig, width: number, depth: number): WaterFeature | null {
  const shore: [number, number][] = [];
  const docs = [bundle.lake, bundle.water].filter(Boolean) as OsmDoc[];
  for (const doc of docs) {
    for (const el of doc.elements) {
      if (el.type === 'relation' && el.tags?.name === 'Lake Michigan') {
        for (const m of (el as OsmRelation).members || []) {
          if (m.role && m.role !== 'outer') continue;
          for (const g of m.geometry || []) {
            if (g.lat < config.bbox.south - 0.01 || g.lat > config.bbox.north + 0.01) continue;
            if (g.lon < config.bbox.west || g.lon > config.bbox.east + 0.05) continue;
            const p = projectLatLon(g.lat, g.lon, config.bbox, config.scale);
            shore.push([p.x, p.z]);
          }
        }
      }
      if (el.type === 'way' && (el.tags?.natural === 'coastline' || el.tags?.name === 'Lake Michigan')) {
        for (const g of el.geometry || []) {
          const p = projectLatLon(g.lat, g.lon, config.bbox, config.scale);
          if (p.x >= -50 && p.z >= -50 && p.x <= width + 50 && p.z <= depth + 80) shore.push([p.x, p.z]);
        }
      }
    }
  }
  if (shore.length < 4) {
    const east = width;
    return {
      id: 'lake-michigan',
      name: 'Lake Michigan',
      kind: 'lake',
      closed: true,
      pts: [
        [east - 900, 0],
        [east + 40, 0],
        [east + 40, depth],
        [east - 900, depth],
        [east - 900, 0],
      ],
    };
  }
  shore.sort((a, b) => a[1] - b[1]);
  const westMostByBand: [number, number][] = [];
  const bands = 48;
  for (let i = 0; i < bands; i++) {
    const z0 = (depth * i) / bands;
    const z1 = (depth * (i + 1)) / bands;
    const slice = shore.filter((p) => p[1] >= z0 && p[1] < z1);
    if (!slice.length) continue;
    slice.sort((a, b) => a[0] - b[0]);
    westMostByBand.push(slice[0]);
  }
  if (westMostByBand.length < 2) return null;
  const pts: [number, number][] = [
    ...westMostByBand.map(([x, z]) => [round(x), round(z)] as [number, number]),
    [round(width + 30), round(depth)],
    [round(width + 30), 0],
    [round(westMostByBand[0][0]), round(westMostByBand[0][1])],
  ];
  return { id: 'lake-michigan', name: 'Lake Michigan', kind: 'lake', closed: true, pts };
}

function emptyChunk(cx: number, cz: number): MapChunk {
  return { cx, cz, roads: [], water: [], buildings: [], trees: [], chests: [], deerAnchors: [] };
}

function ensureChunk(map: Map<string, MapChunk>, cx: number, cz: number): MapChunk {
  const key = chunkKey(cx, cz);
  let c = map.get(key);
  if (!c) {
    c = emptyChunk(cx, cz);
    map.set(key, c);
  }
  return c;
}

function addToChunks(map: Map<string, MapChunk>, pts: [number, number][], chunkSize: number, fn: (chunk: MapChunk) => void) {
  const seen = new Set<string>();
  for (const [x, z] of pts) {
    const { cx, cz } = chunkCoord(x, z, chunkSize);
    const key = chunkKey(cx, cz);
    if (seen.has(key)) continue;
    seen.add(key);
    fn(ensureChunk(map, cx, cz));
  }
}

export function generateMapFromOsm(config: CityConfig, bundle: OsmBundle): { manifest: MapManifest; chunks: MapChunk[] } {
  const size = worldSize(config.bbox, config.scale);
  const pois = poiIndex(bundle.pois, config);
  const chunks = new Map<string, MapChunk>();
  const rng = seededRandom(hashString(config.id));

  for (const el of bundle.roads.elements) {
    if (el.type !== 'way' || !el.geometry?.length) continue;
    const tags = el.tags || {};
    const pts = simplify(clipToWorld(projectWay(el, config), size.width, size.depth), 24);
    if (pts.length < 2) continue;
    const road: RoadFeature = {
      id: `r${el.id}`,
      name: displayRoadName(tags),
      kind: tags.highway || 'road',
      width: roadWidth(tags.highway || 'residential', config.scale),
      pts,
    };
    addToChunks(chunks, pts, config.chunkSize, (c) => c.roads.push(road));
  }

  const lake = lakePolygon(bundle, config, size.width, size.depth);
  if (lake) addToChunks(chunks, lake.pts, config.chunkSize, (c) => c.water.push(lake));

  for (const el of bundle.water.elements) {
    if (el.type !== 'way' || !el.geometry?.length) continue;
    const tags = el.tags || {};
    if (tags.name === 'Lake Michigan') continue;
    const pts = simplify(clipToWorld(projectWay(el, config), size.width, size.depth), 28);
    if (pts.length < 2) continue;
    const closed = tags.natural === 'water' || Boolean(tags.water);
    const water: WaterFeature = {
      id: `w${el.id}`,
      name: tags.name === 'Milwaukee River' ? 'Milwaukee River' : tags.name || (tags.waterway ? 'River' : 'Water'),
      kind: tags.name === 'Milwaukee River' || tags.waterway === 'river' ? 'river' : closed ? 'pond' : 'river',
      pts: closed ? closeRing(pts) : pts,
      closed,
    };
    addToChunks(chunks, water.pts, config.chunkSize, (c) => c.water.push(water));
  }

  let enterableCount = 0;
  let hotspotCount = 0;
  let fakeNameCount = 0;
  const usedFake = new Set<string>();

  for (const el of bundle.buildings.elements) {
    if (el.type !== 'way' || !el.geometry?.length) continue;
    const tags = el.tags || {};
    let pts = closeRing(simplify(clipToWorld(projectWay(el, config), size.width, size.depth, 20), 14));
    if (pts.length < 4) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const poi = nearestPoi(cx, cz, pois);
    const realName = tags.name || poi?.name || '';
    const shop = tags.shop || poi?.shop;
    const amenity = tags.amenity || poi?.amenity;
    const grocery = isGrocery(shop, amenity, realName, config);
    const hotspot = isHotspotKind(shop, amenity, tags.building, grocery, config);
    let fakeName = '';
    if (realName) {
      fakeName = resolveFakeName(realName, config.fakeNames);
      if (containsRealBusinessName(fakeName, config.fakeNames)) fakeName = resolveFakeName(`${realName}-safe`, {});
      fakeNameCount++;
      usedFake.add(fakeName);
    }
    const kind = tags.building || 'yes';
    const enterable = shouldEnter(kind, shop, grocery, rng, config) || /piggly wiggly/i.test(realName);
    let building: BuildingFeature = {
      id: `b${el.id}`,
      fakeName,
      kind,
      shop,
      amenity,
      pts,
      height: (Number(tags['building:levels']) || (hotspot || grocery ? 2 : 1)) * 3.1 * config.scale * 0.7,
      enterable,
      grocery,
      hotspot,
    };
    if (enterable) {
      building = decorateEnterable(building, config.scale);
      enterableCount++;
    }
    if (hotspot) hotspotCount++;
    addToChunks(chunks, pts, config.chunkSize, (c) => {
      c.buildings.push(building);
      if (building.chests) c.chests.push(...building.chests);
      if (hotspot) {
        const anchor: DeerAnchor = {
          id: `hot-${building.id}`,
          x: cx,
          z: cz,
          hotspot: true,
          minLevel: 4,
        };
        c.deerAnchors.push(anchor);
      }
    });
  }

  const spawns: SpawnPoint[] = config.spawns.map((s) => {
    const p = projectLatLon(s.lat, s.lon, config.bbox, config.scale);
    return { id: s.id, label: s.label, x: round(p.x), z: round(p.z) };
  });

  for (const spawn of spawns) {
    let best: BuildingFeature | null = null;
    let bestD = 80;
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
    if (best) {
      best.fakeName = spawn.label === 'Cowy Mooey' || spawn.label === 'Zoomy Stop' ? spawn.label : best.fakeName || spawn.label;
      if (!best.enterable) {
        const decorated = decorateEnterable({ ...best, enterable: true, grocery: spawn.id === 'cowy-mooey' }, config.scale);
        Object.assign(best, decorated);
        enterableCount++;
      }
    }
  }

  const cols = Math.ceil(size.width / config.chunkSize);
  const rows = Math.ceil(size.depth / config.chunkSize);
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const chunk = ensureChunk(chunks, cx, cz);
      const localRng = seededRandom(hashString(`${config.id}:${cx}:${cz}`));
      const trees: TreeFeature[] = [];
      for (let i = 0; i < 18; i++) {
        trees.push({
          x: round(cx * config.chunkSize + localRng() * config.chunkSize),
          z: round(cz * config.chunkSize + localRng() * config.chunkSize),
          s: 0.8 + localRng() * 0.8,
        });
      }
      chunk.trees.push(...trees);
      if (!chunk.deerAnchors.some((a) => a.hotspot)) {
        for (let i = 0; i < 3; i++) {
          chunk.deerAnchors.push({
            id: `wild-${cx}-${cz}-${i}`,
            x: round(cx * config.chunkSize + localRng() * config.chunkSize),
            z: round(cz * config.chunkSize + localRng() * config.chunkSize),
            hotspot: false,
            minLevel: 1,
          });
        }
      }
      if (chunk.chests.length === 0 && localRng() < 0.35) {
        chunk.chests.push({
          id: `chest-${cx}-${cz}`,
          x: round(cx * config.chunkSize + 40 + localRng() * (config.chunkSize - 80)),
          z: round(cz * config.chunkSize + 40 + localRng() * (config.chunkSize - 80)),
        });
      }
    }
  }

  const chunkList = [...chunks.values()].filter(
    (c) => c.roads.length || c.water.length || c.buildings.length || c.deerAnchors.length,
  );
  chunkList.sort((a, b) => a.cz - b.cz || a.cx - b.cx);

  const manifest: MapManifest = {
    id: config.id,
    name: config.name,
    scale: config.scale,
    chunkSize: config.chunkSize,
    bbox: config.bbox,
    origin: { lat: config.bbox.south, lon: config.bbox.west },
    worldSize: { width: round(size.width), depth: round(size.depth) },
    defaultSpawnId: config.defaultSpawnId,
    spawns,
    chunks: chunkList.map((c) => ({ cx: c.cx, cz: c.cz, file: `chunks/${c.cx}_${c.cz}.json` })),
    fakeNameCount,
    enterableCount,
    hotspotCount,
  };

  return { manifest, chunks: chunkList };
}

export function writeMap(outDir: string, manifest: MapManifest, chunks: MapChunk[]): void {
  fs.mkdirSync(path.join(outDir, 'chunks'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
  for (const chunk of chunks) {
    fs.writeFileSync(path.join(outDir, 'chunks', `${chunk.cx}_${chunk.cz}.json`), JSON.stringify(chunk));
  }
}

export function scanMapForRealNames(manifest: MapManifest, chunks: MapChunk[], mapping: Record<string, string>): string[] {
  const leaks: string[] = [];
  for (const s of manifest.spawns) {
    if (containsRealBusinessName(s.label, mapping)) leaks.push(s.label);
  }
  for (const c of chunks) {
    for (const b of c.buildings) {
      if (b.fakeName && containsRealBusinessName(b.fakeName, mapping)) leaks.push(b.fakeName);
    }
  }
  return leaks;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = readJson<CityConfig>(args.config);
  let bundle: OsmBundle;
  if (args.osmDir) bundle = loadOsmDir(args.osmDir);
  else if (args.fetch || !args.osmDir) bundle = await fetchOverpassBundle(config);
  else bundle = await fetchOverpassBundle(config);
  const { manifest, chunks } = generateMapFromOsm(config, bundle);
  const leaks = scanMapForRealNames(manifest, chunks, config.fakeNames);
  if (leaks.length) {
    throw new Error(`Refusing to write map with real business names: ${leaks.slice(0, 8).join(', ')}`);
  }
  writeMap(args.out, manifest, chunks);
  console.log(
    `Wrote ${chunks.length} chunks for ${manifest.name} (${manifest.worldSize.width} x ${manifest.worldSize.depth}), enterable=${manifest.enterableCount}, hotspots=${manifest.hotspotCount}`,
  );
}

const isDirect = process.argv[1] && path.basename(process.argv[1]).includes('generate-map');
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

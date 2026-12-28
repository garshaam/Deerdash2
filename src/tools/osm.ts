import type { BBox, CityConfig } from '../shared/types.js';

export type OsmNode = {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
};

export type OsmWay = {
  type: 'way';
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  center?: { lat: number; lon: number };
};

export type OsmRelation = {
  type: 'relation';
  id: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string; geometry?: { lat: number; lon: number }[] }[];
};

export type OsmDoc = { elements: Array<OsmNode | OsmWay | OsmRelation> };

export type OsmBundle = {
  roads: OsmDoc;
  buildings: OsmDoc;
  water: OsmDoc;
  pois: OsmDoc;
  lake?: OsmDoc;
  landcover?: OsmDoc;
};

function bboxClause(b: BBox): string {
  return `${b.south},${b.west},${b.north},${b.east}`;
}

export function overpassQueries(config: CityConfig): Record<keyof OsmBundle, string> {
  const bb = bboxClause(config.bbox);
  const lakeBb = `${config.bbox.south},${config.bbox.west - 0.08},${config.bbox.north},${config.bbox.east + 0.15}`;
  return {
    roads: `[out:json][timeout:180];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${bb});out tags geom;`,
    buildings: `[out:json][timeout:180];way["building"](${bb});out tags geom;`,
    water: `[out:json][timeout:180];(way["natural"="water"](${bb});way["waterway"~"^(river|stream)$"](${bb});way["natural"="coastline"](${bb}););out tags geom;`,
    pois: `[out:json][timeout:180];(node["name"]["shop"](${bb});node["name"]["amenity"](${bb});way["name"]["shop"](${bb});way["name"]["amenity"](${bb}););out tags center;`,
    lake: `[out:json][timeout:180];(relation["name"="Lake Michigan"](${lakeBb});way["natural"="coastline"](${bb}););out geom;`,
    landcover: `[out:json][timeout:180];(way["landuse"~"^(grass|meadow|forest|recreation_ground|village_green|cemetery|farmland)$"](${bb});way["leisure"~"^(park|pitch|golf_course|garden|nature_reserve|playground)$"](${bb});way["natural"~"^(wood|scrub|grassland|beach|sand|heath)$"](${bb});way["amenity"="parking"](${bb});relation["landuse"~"^(forest|grass|meadow)$"](${bb});relation["leisure"="park"](${bb});relation["natural"="wood"](${bb}););out tags geom;`,
  };
}

async function postOverpass(endpoint: string, query: string): Promise<OsmDoc> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'Deerdash2MapGen/1.0 (https://github.com/garshaam/Deerdash2)',
    },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) throw new Error(`Overpass ${endpoint} HTTP ${res.status}`);
  const text = await res.text();
  if (text.trim().startsWith('<')) throw new Error(`Overpass ${endpoint} returned XML/HTML error`);
  return JSON.parse(text) as OsmDoc;
}

export async function fetchOverpassDoc(config: CityConfig, query: string): Promise<OsmDoc> {
  const endpoints = config.overpassEndpoints?.length
    ? config.overpassEndpoints
    : ['https://overpass.openstreetmap.fr/api/interpreter'];
  let lastErr: unknown;
  for (const ep of endpoints) {
    try {
      return await postOverpass(ep, query);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function fetchOverpassBundle(config: CityConfig): Promise<OsmBundle> {
  const endpoints = config.overpassEndpoints?.length
    ? config.overpassEndpoints
    : ['https://overpass.openstreetmap.fr/api/interpreter'];
  const queries = overpassQueries(config);
  const keys = Object.keys(queries) as (keyof OsmBundle)[];
  const out: Partial<OsmBundle> = {};
  for (const key of keys) {
    let lastErr: unknown;
    for (const ep of endpoints) {
      try {
        out[key] = await postOverpass(ep, queries[key]);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!out[key]) throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }
  return out as OsmBundle;
}

export function roadWidth(kind: string, scale: number): number {
  const base =
    kind === 'motorway' ? 14 : kind === 'trunk' || kind === 'primary' ? 11 : kind === 'secondary' ? 9 : kind === 'tertiary' ? 8 : 6;
  return base * scale * 0.55;
}

export function displayRoadName(tags: Record<string, string> | undefined): string {
  if (!tags) return '';
  if (tags.ref && /I[ -]?43/.test(tags.ref)) return 'I-43';
  const name = tags.name || '';
  if (/port washington/i.test(name)) return 'Port Washington Road';
  if (/mequon road/i.test(name)) return 'Mequon Road';
  if (/cedarburg road/i.test(name)) return 'Cedarburg Road';
  if (/donges bay/i.test(name)) return 'Donges Bay Road';
  if (/highland road/i.test(name)) return 'Highland Road';
  return name;
}

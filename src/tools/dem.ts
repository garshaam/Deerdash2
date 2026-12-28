import { decodeTerrarium, elevationToWorldY, HEIGHT_GRID_RES, VERTICAL_RELIEF } from '../shared/elevation.js';
import { projectLatLon, worldSize } from '../shared/geo.js';
import type { BBox, CityConfig, HeightGrid } from '../shared/types.js';
import { decodePngRgb, type RgbImage } from './png.js';

const TILE_Z = 13;
const TILE_SIZE = 256;

type Tile = { z: number; x: number; y: number; image: RgbImage };

function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z;
}

async function fetchTile(z: number, x: number, y: number): Promise<Tile> {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DEM tile ${z}/${x}/${y} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { z, x, y, image: decodePngRgb(buf) };
}

export async function fetchDemTiles(bbox: BBox): Promise<Tile[]> {
  const x0 = Math.floor(lonToTileX(bbox.west, TILE_Z));
  const x1 = Math.floor(lonToTileX(bbox.east, TILE_Z));
  const y0 = Math.floor(latToTileY(bbox.north, TILE_Z));
  const y1 = Math.floor(latToTileY(bbox.south, TILE_Z));
  const tiles: Tile[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) tiles.push(await fetchTile(TILE_Z, x, y));
  }
  return tiles;
}

function sampleTileMeters(tiles: Tile[], lat: number, lon: number): number {
  const tx = lonToTileX(lon, TILE_Z);
  const ty = latToTileY(lat, TILE_Z);
  const x = Math.floor(tx);
  const y = Math.floor(ty);
  const tile = tiles.find((t) => t.x === x && t.y === y) || tiles[0];
  const px = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor((tx - tile.x) * TILE_SIZE)));
  const py = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor((ty - tile.y) * TILE_SIZE)));
  const i = (py * tile.image.width + px) * 3;
  return decodeTerrarium(tile.image.data[i], tile.image.data[i + 1], tile.image.data[i + 2]);
}

export function unprojectWorld(x: number, z: number, bbox: BBox, scale: number): { lat: number; lon: number } {
  const lat = bbox.south + z / (111_320 * scale);
  const midLat = (bbox.south + bbox.north) / 2;
  const lon = bbox.west + x / (111_320 * Math.cos((midLat * Math.PI) / 180) * scale);
  return { lat, lon };
}

export function buildWorldHeightSampler(config: CityConfig, tiles: Tile[]): {
  datum: number;
  metersAt: (x: number, z: number) => number;
  worldYAt: (x: number, z: number) => number;
} {
  const size = worldSize(config.bbox, config.scale);
  const samples: number[] = [];
  for (let i = 0; i <= 24; i++) {
    for (let j = 0; j <= 16; j++) {
      const x = (size.width * i) / 24;
      const z = (size.depth * j) / 16;
      const ll = unprojectWorld(x, z, config.bbox, config.scale);
      samples.push(sampleTileMeters(tiles, ll.lat, ll.lon));
    }
  }
  samples.sort((a, b) => a - b);
  const datum = samples[Math.floor(samples.length * 0.08)] ?? 176;
  const metersAt = (x: number, z: number) => {
    const ll = unprojectWorld(x, z, config.bbox, config.scale);
    return sampleTileMeters(tiles, ll.lat, ll.lon);
  };
  return {
    datum,
    metersAt,
    worldYAt: (x, z) => elevationToWorldY(metersAt(x, z), datum, VERTICAL_RELIEF),
  };
}

export function bakeChunkHeightGrid(
  cx: number,
  cz: number,
  chunkSize: number,
  worldYAt: (x: number, z: number) => number,
  flatten?: (x: number, z: number, y: number) => number,
): HeightGrid {
  const res = HEIGHT_GRID_RES;
  const heights: number[] = [];
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const x = cx * chunkSize + (ix / (res - 1)) * chunkSize;
      const z = cz * chunkSize + (iz / (res - 1)) * chunkSize;
      let y = worldYAt(x, z);
      if (flatten) y = flatten(x, z, y);
      heights.push(Math.round(y * 10) / 10);
    }
  }
  return { res, heights };
}

export { projectLatLon };

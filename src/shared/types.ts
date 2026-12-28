import type { DeerType, Rarity, SkillId, WeaponId } from './constants.js';

export type Vec2 = { x: number; z: number };
export type Vec3 = { x: number; y: number; z: number };

export type BBox = { south: number; west: number; north: number; east: number };

export type CityConfig = {
  id: string;
  name: string;
  bbox: BBox;
  scale: number;
  chunkSize: number;
  overpassEndpoints?: string[];
  defaultSpawnId: string;
  fakeNames: Record<string, string>;
  groceryKinds: string[];
  hotspotKinds: string[];
  enterableKinds: string[];
  spawns: { id: string; label: string; lat: number; lon: number }[];
  landmarks?: { label: string; kind: string }[];
};

export type RoadFeature = {
  id: string;
  name: string;
  kind: string;
  width: number;
  pts: [number, number][];
};

export type WaterFeature = {
  id: string;
  name: string;
  kind: 'lake' | 'river' | 'pond' | 'coast';
  pts: [number, number][];
  closed: boolean;
};

export type Doorway = {
  x: number;
  z: number;
  width: number;
  nx: number;
  nz: number;
};

export type InteriorCover = {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
};

export type ChestSpawn = {
  id: string;
  x: number;
  z: number;
  buildingId?: string;
};

export type BuildingFeature = {
  id: string;
  fakeName: string;
  kind: string;
  shop?: string;
  amenity?: string;
  pts: [number, number][];
  height: number;
  enterable: boolean;
  grocery: boolean;
  hotspot: boolean;
  doorway?: Doorway;
  interiorCover?: InteriorCover[];
  chests?: ChestSpawn[];
};

export type TreeFeature = { x: number; z: number; s: number };

export type HeightGrid = {
  res: number;
  heights: number[];
};

export type LandcoverKind = 'grass' | 'woods' | 'parking' | 'beach' | 'shore' | 'water';

export type LandcoverFeature = {
  id: string;
  kind: LandcoverKind;
  pts: [number, number][];
};

export type SpawnPoint = { id: string; label: string; x: number; z: number };

export type DeerAnchor = {
  id: string;
  x: number;
  z: number;
  hotspot: boolean;
  minLevel: number;
};

export type MapChunk = {
  cx: number;
  cz: number;
  roads: RoadFeature[];
  water: WaterFeature[];
  buildings: BuildingFeature[];
  trees: TreeFeature[];
  chests: ChestSpawn[];
  deerAnchors: DeerAnchor[];
  heightgrid?: HeightGrid;
  landcover?: LandcoverFeature[];
};

export type MapManifest = {
  id: string;
  name: string;
  scale: number;
  chunkSize: number;
  bbox: BBox;
  origin: { lat: number; lon: number };
  worldSize: { width: number; depth: number };
  defaultSpawnId: string;
  spawns: SpawnPoint[];
  chunks: { cx: number; cz: number; file: string }[];
  fakeNameCount: number;
  enterableCount: number;
  hotspotCount: number;
};

export type InventoryItem =
  | { kind: 'weapon'; weapon: WeaponId; rarity: Rarity; ammo: number }
  | { kind: 'heal'; heal: 'bandage' | 'medkit'; count: number };

export type HotbarSlot = {
  weapon: WeaponId;
  rarity: Rarity;
  mag: number;
  reloadingUntil: number;
};

export type Skills = Record<SkillId, number>;

export type PublicPlayer = {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  teamId: string | null;
  weapon: WeaponId;
  alive: boolean;
  cx: number;
  cz: number;
};

export type PublicDeer = {
  id: string;
  type: DeerType;
  rarity: Rarity;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: string;
  affixes: string[];
  name: string;
  hurtUntil: number;
};

export type PublicProjectile = {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: string;
};

export type HeatCell = { cx: number; cz: number; density: number };

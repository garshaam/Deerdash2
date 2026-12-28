import {
  DEER_PLAYER_BUFFER,
  TASER_AGGRO_RADIUS,
  type DeerType,
  type Rarity,
} from './constants.js';
import { dist } from './geo.js';

export type DeerDef = {
  type: DeerType;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  ranged: boolean;
  flying: boolean;
  color: number;
  sight: number;
};

export const DEER_DEFS: Record<DeerType, DeerDef> = {
  rabid: { type: 'rabid', name: 'Rabid Deer', hp: 50, speed: 5.4, damage: 10, radius: 0.7, ranged: false, flying: false, color: 0x8a5a32, sight: 38 },
  helicop: { type: 'helicop', name: 'Helicop-deer', hp: 70, speed: 6.2, damage: 16, radius: 0.8, ranged: false, flying: true, color: 0x6aa0c8, sight: 46 },
  destroyer: { type: 'destroyer', name: 'Deer-stroyer', hp: 220, speed: 3.2, damage: 24, radius: 1.4, ranged: false, flying: false, color: 0x5a4030, sight: 34 },
  ranged: { type: 'ranged', name: 'Ranged Deer', hp: 55, speed: 4.4, damage: 12, radius: 0.7, ranged: true, flying: false, color: 0xa07840, sight: 42 },
  magical: { type: 'magical', name: 'Magical Deer', hp: 60, speed: 4.6, damage: 14, radius: 0.7, ranged: true, flying: false, color: 0x8a5ad0, sight: 44 },
  fast: { type: 'fast', name: 'Fast Deer', hp: 36, speed: 9.2, damage: 8, radius: 0.6, ranged: false, flying: false, color: 0xc4a060, sight: 36 },
  big_slow: { type: 'big_slow', name: 'Big Slow Deer', hp: 140, speed: 2.6, damage: 18, radius: 1.15, ranged: false, flying: false, color: 0x6b4a2a, sight: 32 },
  robo: { type: 'robo', name: 'Robo-Deer', hp: 170, speed: 4.8, damage: 16, radius: 0.9, ranged: true, flying: false, color: 0x8d97a3, sight: 48 },
};

export const RARITY_HP: Record<Rarity, number> = {
  common: 1,
  magic: 1.35,
  rare: 1.8,
  unique: 2.6,
};

export function deerMaxHp(type: DeerType, rarity: Rarity, hotspot: boolean, power = 1): number {
  const hot = hotspot ? 1.35 : 1;
  const scaled = 1 + Math.max(0, power - 1) * 0.08;
  return Math.round(DEER_DEFS[type].hp * RARITY_HP[rarity] * hot * scaled);
}

export const AFFIX_IDS = ['frost', 'hasted', 'blink', 'arcane', 'vampiric', 'shocking'] as const;
export type DeerAffix = (typeof AFFIX_IDS)[number];

const AFFIX_LABEL: Record<DeerAffix, string> = {
  frost: 'Frost',
  hasted: 'Hasted',
  blink: 'Blinking',
  arcane: 'Arcane',
  vampiric: 'Vampiric',
  shocking: 'Shocking',
};

export function pickAffixes(rarity: Rarity, rng: () => number): DeerAffix[] {
  const count = rarity === 'unique' ? 3 : rarity === 'rare' ? 2 : rarity === 'magic' ? 1 : 0;
  const pool = [...AFFIX_IDS];
  const picked: DeerAffix[] = [];
  for (let i = 0; i < count && pool.length; i++) {
    const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function deerDisplayName(type: DeerType, rarity: Rarity, affixes: DeerAffix[] = []): string {
  const prefix = affixes.map((a) => AFFIX_LABEL[a]).join(' ');
  const base = DEER_DEFS[type].name;
  return prefix ? `${prefix} ${base}` : `${rarity === 'common' ? '' : ''}${base}`.trim();
}

export function rarityNameColor(rarity: Rarity): string {
  if (rarity === 'magic') return '#4d7cff';
  if (rarity === 'rare') return '#f0d24a';
  if (rarity === 'unique') return '#ff8a2a';
  return '#f4f1e6';
}

export function averageDeerPower(
  x: number,
  z: number,
  origin: { x: number; z: number },
  worldSize: { width: number; depth: number },
): number {
  const span = Math.hypot(worldSize.width, worldSize.depth) || 1;
  const t = Math.min(1, Math.hypot(x - origin.x, z - origin.z) / (span * 0.45));
  return Math.round((1 + t * 11) * 10) / 10;
}

export function packSize(rng: () => number): number {
  return 3 + Math.floor(rng() * 10);
}

export function packTypes(rng: () => number, hotspot: boolean, power = 1): DeerType[] {
  const first = pickDeerType(rng, hotspot, power);
  if (rng() < 0.45) return [first];
  let second = pickDeerType(rng, hotspot, power);
  if (second === first) second = pickDeerType(rng, hotspot, power);
  return second === first ? [first] : [first, second];
}

export function nearbyAggroIds(
  source: { id: string; x: number; z: number },
  deer: { id: string; x: number; z: number }[],
  radius: number,
): string[] {
  return deer
    .filter((d) => d.id !== source.id && dist(d.x, d.z, source.x, source.z) <= radius)
    .map((d) => d.id);
}

export function deerSightRange(type: DeerType): number {
  return DEER_DEFS[type].sight;
}

export function canShowDeerHoverName(opts: { dist: number; sight: number; hurt: boolean; hovering: boolean }): boolean {
  if (opts.hurt) return true;
  return opts.hovering && opts.dist <= opts.sight;
}

export function pickDeerType(rng: () => number, hotspot: boolean, power = 1): DeerType {
  const roll = rng();
  if (hotspot || power >= 7) {
    if (roll < 0.16) return 'robo';
    if (roll < 0.28) return 'destroyer';
    if (roll < 0.42) return 'helicop';
    if (roll < 0.56) return 'magical';
    if (roll < 0.7) return 'ranged';
    if (roll < 0.82) return 'big_slow';
    if (roll < 0.92) return 'fast';
    return 'rabid';
  }
  if (roll < 0.3) return 'rabid';
  if (roll < 0.46) return 'fast';
  if (roll < 0.6) return 'ranged';
  if (roll < 0.72) return 'big_slow';
  if (roll < 0.82) return 'magical';
  if (roll < 0.9) return 'helicop';
  if (roll < 0.96) return 'destroyer';
  return 'robo';
}

export function pickRarity(rng: () => number, hotspot: boolean, lootLuck: number): Rarity {
  const luck = lootLuck * 0.02;
  const roll = rng() - luck;
  if (hotspot) {
    if (roll < 0.04) return 'unique';
    if (roll < 0.16) return 'rare';
    if (roll < 0.4) return 'magic';
    return 'common';
  }
  if (roll < 0.01) return 'unique';
  if (roll < 0.06) return 'rare';
  if (roll < 0.2) return 'magic';
  return 'common';
}

export function canRespawnAt(
  x: number,
  z: number,
  players: { x: number; z: number }[],
  hotspot: boolean,
  buffer = DEER_PLAYER_BUFFER,
): boolean {
  if (hotspot) return true;
  return players.every((p) => dist(x, z, p.x, p.z) >= buffer);
}

export function isGroceryHotspotExcluded(grocery: boolean, hotspotCandidate: boolean): boolean {
  if (grocery) return false;
  return hotspotCandidate;
}

export function taserAttractsDeer(
  deerX: number,
  deerZ: number,
  taserX: number,
  taserZ: number,
  radius = TASER_AGGRO_RADIUS,
): boolean {
  return dist(deerX, deerZ, taserX, taserZ) <= radius;
}

export const ALL_DEER_TYPES: DeerType[] = ['rabid', 'helicop', 'destroyer', 'ranged', 'magical', 'fast', 'big_slow', 'robo'];

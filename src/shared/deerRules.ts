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
};

export const DEER_DEFS: Record<DeerType, DeerDef> = {
  rabid: { type: 'rabid', name: 'Rabid Deer', hp: 50, speed: 5.4, damage: 10, radius: 0.7, ranged: false, flying: false, color: 0x8a5a32 },
  helicop: { type: 'helicop', name: 'Helicop-deer', hp: 70, speed: 6.2, damage: 16, radius: 0.8, ranged: false, flying: true, color: 0x6aa0c8 },
  destroyer: { type: 'destroyer', name: 'Deer-stroyer', hp: 220, speed: 3.2, damage: 24, radius: 1.4, ranged: false, flying: false, color: 0x5a4030 },
  ranged: { type: 'ranged', name: 'Ranged Deer', hp: 55, speed: 4.4, damage: 12, radius: 0.7, ranged: true, flying: false, color: 0xa07840 },
  magical: { type: 'magical', name: 'Magical Deer', hp: 60, speed: 4.6, damage: 14, radius: 0.7, ranged: true, flying: false, color: 0x8a5ad0 },
  fast: { type: 'fast', name: 'Fast Deer', hp: 36, speed: 9.2, damage: 8, radius: 0.6, ranged: false, flying: false, color: 0xc4a060 },
  big_slow: { type: 'big_slow', name: 'Big Slow Deer', hp: 140, speed: 2.6, damage: 18, radius: 1.15, ranged: false, flying: false, color: 0x6b4a2a },
};

export const RARITY_HP: Record<Rarity, number> = {
  common: 1,
  magic: 1.35,
  rare: 1.8,
  unique: 2.6,
};

export function deerMaxHp(type: DeerType, rarity: Rarity, hotspot: boolean): number {
  const hot = hotspot ? 1.35 : 1;
  return Math.round(DEER_DEFS[type].hp * RARITY_HP[rarity] * hot);
}

export function pickDeerType(rng: () => number, hotspot: boolean): DeerType {
  const roll = rng();
  if (hotspot) {
    if (roll < 0.12) return 'destroyer';
    if (roll < 0.28) return 'helicop';
    if (roll < 0.46) return 'magical';
    if (roll < 0.64) return 'ranged';
    if (roll < 0.78) return 'big_slow';
    if (roll < 0.9) return 'fast';
    return 'rabid';
  }
  if (roll < 0.34) return 'rabid';
  if (roll < 0.52) return 'fast';
  if (roll < 0.68) return 'ranged';
  if (roll < 0.8) return 'big_slow';
  if (roll < 0.9) return 'magical';
  if (roll < 0.97) return 'helicop';
  return 'destroyer';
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

export const ALL_DEER_TYPES: DeerType[] = ['rabid', 'helicop', 'destroyer', 'ranged', 'magical', 'fast', 'big_slow'];

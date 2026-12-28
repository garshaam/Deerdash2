import type { Rarity, WeaponId } from './constants.js';

export type WeaponDef = {
  id: WeaponId;
  name: string;
  damage: number;
  fireMs: number;
  reloadMs: number;
  magSize: number;
  infiniteAmmo: boolean;
  projectileSpeed: number;
  spread: number;
  range: number;
  attractsDeer: boolean;
  deerAttractRadius: number;
};

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  basic_pistol: {
    id: 'basic_pistol',
    name: 'Basic Pistol',
    damage: 18,
    fireMs: 280,
    reloadMs: 900,
    magSize: 12,
    infiniteAmmo: true,
    projectileSpeed: 70,
    spread: 0.02,
    range: 55,
    attractsDeer: false,
    deerAttractRadius: 0,
  },
  heavy_pistol: {
    id: 'heavy_pistol',
    name: 'Heavy Pistol',
    damage: 32,
    fireMs: 420,
    reloadMs: 1200,
    magSize: 8,
    infiniteAmmo: false,
    projectileSpeed: 75,
    spread: 0.018,
    range: 60,
    attractsDeer: false,
    deerAttractRadius: 0,
  },
  lever_rifle: {
    id: 'lever_rifle',
    name: 'Lever-Action Rifle',
    damage: 48,
    fireMs: 700,
    reloadMs: 1600,
    magSize: 6,
    infiniteAmmo: false,
    projectileSpeed: 95,
    spread: 0.008,
    range: 90,
    attractsDeer: false,
    deerAttractRadius: 0,
  },
  bow: {
    id: 'bow',
    name: 'Bow',
    damage: 40,
    fireMs: 850,
    reloadMs: 400,
    magSize: 1,
    infiniteAmmo: false,
    projectileSpeed: 55,
    spread: 0.01,
    range: 70,
    attractsDeer: false,
    deerAttractRadius: 0,
  },
  taser: {
    id: 'taser',
    name: 'Taser',
    damage: 6,
    fireMs: 500,
    reloadMs: 1100,
    magSize: 4,
    infiniteAmmo: false,
    projectileSpeed: 48,
    spread: 0.03,
    range: 22,
    attractsDeer: true,
    deerAttractRadius: 70,
  },
};

export const RARITY_DAMAGE: Record<Rarity, number> = {
  common: 1,
  magic: 1.15,
  rare: 1.35,
  unique: 1.7,
};

export const RARITY_COLOR: Record<Rarity, number> = {
  common: 0xd8d8d8,
  magic: 0x4f7cff,
  rare: 0xf0d24a,
  unique: 0xc58a3a,
};

export function weaponDamage(id: WeaponId, rarity: Rarity = 'common'): number {
  return WEAPONS[id].damage * RARITY_DAMAGE[rarity];
}

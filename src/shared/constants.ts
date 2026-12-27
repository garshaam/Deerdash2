export const TICK_HZ = 20;
export const TICK_DT = 1 / TICK_HZ;
export const MAX_PLAYERS = 100;
export const MAP_SCALE = 1.5;
export const CHUNK_SIZE = 1024;
export const HEAT_CELL = 256;
export const INTEREST_CHUNK_RADIUS = 2;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_HEIGHT = 1.8;
export const WALK_SPEED = 14;
export const SPRINT_SPEED = 22;
export const JUMP_SPEED = 7.2;
export const GRAVITY = 22;
export const PVP_DAMAGE_MULTIPLIER = 0.2;
export const TEAM_LEAVE_GRACE_MS = 60_000;
export const DEER_RESPAWN_MS = 18_000;
export const DEER_PLAYER_BUFFER = 55;
export const HOTSPOT_RESPAWN_OK_NEAR_PLAYERS = true;
export const TASER_AGGRO_RADIUS = 70;
export const CHEST_RESPAWN_MS = 45_000;
export const BASE_MAX_HP = 100;
export const DEATH_XP_LOSS_FRACTION = 0.25;
export const SKILL_POINTS_PER_LEVEL = 1;
export const MAX_LEVEL = 50;

export const WEAPON_IDS = ['basic_pistol', 'heavy_pistol', 'lever_rifle', 'bow', 'taser'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export const DEER_TYPES = [
  'rabid',
  'helicop',
  'destroyer',
  'ranged',
  'magical',
  'fast',
  'big_slow',
  'robo',
] as const;
export type DeerType = (typeof DEER_TYPES)[number];

export const RARITIES = ['common', 'magic', 'rare', 'unique'] as const;
export type Rarity = (typeof RARITIES)[number];

export const SKILL_IDS = ['maxHp', 'moveSpeed', 'reload', 'deerDamage', 'lootLuck'] as const;
export type SkillId = (typeof SKILL_IDS)[number];

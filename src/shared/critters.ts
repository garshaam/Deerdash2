export const CRITTER_KINDS = ['squirrel', 'rabbit', 'chipmunk', 'gull'] as const;
export type CritterKind = (typeof CRITTER_KINDS)[number];
export type CritterCover = 'grass' | 'woods' | 'road' | 'shore' | 'water' | 'parking';

export function pickCritterKind(cover: CritterCover, rng: () => number): CritterKind {
  if (cover === 'shore' || cover === 'water') return 'gull';
  if (cover === 'woods') return rng() < 0.55 ? 'squirrel' : 'chipmunk';
  if (cover === 'road' || cover === 'parking') return rng() < 0.5 ? 'chipmunk' : 'rabbit';
  return rng() < 0.85 ? 'rabbit' : rng() < 0.7 ? 'squirrel' : 'chipmunk';
}

export function critterCanSpawn(cover: CritterCover, inWater: boolean): boolean {
  if (inWater || cover === 'water') return false;
  return cover === 'grass' || cover === 'woods' || cover === 'road' || cover === 'shore' || cover === 'parking';
}

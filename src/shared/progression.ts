import {
  BASE_MAX_HP,
  DEATH_XP_LOSS_FRACTION,
  MAX_LEVEL,
  SKILL_POINTS_PER_LEVEL,
  type SkillId,
} from './constants.js';
import type { Skills } from './types.js';

export function xpForLevel(level: number): number {
  return Math.floor(40 * level * level + 60 * level);
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}

export function emptySkills(): Skills {
  return { maxHp: 0, moveSpeed: 0, reload: 0, deerDamage: 0, lootLuck: 0 };
}

export function skillPointsForLevel(level: number): number {
  return Math.max(0, (level - 1) * SKILL_POINTS_PER_LEVEL);
}

export function spentSkillPoints(skills: Skills): number {
  return (Object.values(skills) as number[]).reduce((a, b) => a + b, 0);
}

export function maxHpFromSkills(skills: Skills): number {
  return BASE_MAX_HP + skills.maxHp * 12;
}

export function moveSpeedMul(skills: Skills): number {
  return 1 + skills.moveSpeed * 0.04;
}

export function reloadMul(skills: Skills): number {
  return Math.max(0.45, 1 - skills.reload * 0.06);
}

export function deathXpPenalty(xp: number): number {
  return Math.floor(xp * DEATH_XP_LOSS_FRACTION);
}

export function applyDeathPenalty(xp: number): { xp: number; lost: number; level: number } {
  const lost = deathXpPenalty(xp);
  const next = Math.max(0, xp - lost);
  return { xp: next, lost, level: levelFromXp(next) };
}

export function logoffXpPenalty(xp: number, hp: number, maxHp: number): number {
  const ratio = maxHp <= 0 ? 1 : Math.max(0, Math.min(1, hp / maxHp));
  return Math.floor((1 - ratio) * deathXpPenalty(xp));
}

export function applyLogoffPenalty(
  xp: number,
  hp: number,
  maxHp: number,
): { xp: number; lost: number; level: number } {
  const lost = logoffXpPenalty(xp, hp, maxHp);
  const next = Math.max(0, xp - lost);
  return { xp: next, lost, level: levelFromXp(next) };
}

export function canRespec(alive: boolean): boolean {
  return !alive;
}

export function allocateSkill(
  skills: Skills,
  skill: SkillId,
  unspent: number,
): { skills: Skills; unspent: number } | null {
  if (unspent <= 0) return null;
  return { skills: { ...skills, [skill]: skills[skill] + 1 }, unspent: unspent - 1 };
}

export function respecSkills(level: number): { skills: Skills; unspent: number } {
  return { skills: emptySkills(), unspent: skillPointsForLevel(level) };
}

export function xpFromDeer(rarity: string, deerLevel: number): number {
  const base = 18 + deerLevel * 6;
  const mul = rarity === 'unique' ? 3 : rarity === 'rare' ? 2 : rarity === 'magic' ? 1.4 : 1;
  return Math.round(base * mul);
}

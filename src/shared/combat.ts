import { PVP_DAMAGE_MULTIPLIER, TEAM_LEAVE_GRACE_MS } from './constants.js';
import type { Rarity, WeaponId } from './constants.js';
import { weaponDamage } from './weapons.js';

export type CombatantTeam = {
  id: string;
  teamId: string | null;
  formerTeamId?: string | null;
  leftTeamAt?: number | null;
};

export function sameTeam(a: CombatantTeam, b: CombatantTeam): boolean {
  return Boolean(a.teamId && b.teamId && a.teamId === b.teamId);
}

export function inLeaveGrace(a: CombatantTeam, b: CombatantTeam, now: number): boolean {
  const grace = TEAM_LEAVE_GRACE_MS;
  if (a.formerTeamId && a.leftTeamAt && now - a.leftTeamAt < grace) {
    if (b.teamId === a.formerTeamId || b.formerTeamId === a.formerTeamId) return true;
  }
  if (b.formerTeamId && b.leftTeamAt && now - b.leftTeamAt < grace) {
    if (a.teamId === b.formerTeamId || a.formerTeamId === b.formerTeamId) return true;
  }
  return false;
}

export function canDamagePlayer(attacker: CombatantTeam, target: CombatantTeam, now: number): boolean {
  if (attacker.id === target.id) return false;
  if (sameTeam(attacker, target)) return false;
  if (inLeaveGrace(attacker, target, now)) return false;
  return true;
}

export function pvpDamage(base: number): number {
  return base * PVP_DAMAGE_MULTIPLIER;
}

export function deerDamage(base: number, deerDamageSkill: number): number {
  return base * (1 + deerDamageSkill * 0.08);
}

export function computeHitDamage(opts: {
  weapon: WeaponId;
  rarity?: Rarity;
  vsPlayer: boolean;
  deerDamageSkill?: number;
}): number {
  const raw = weaponDamage(opts.weapon, opts.rarity ?? 'common');
  if (opts.vsPlayer) return pvpDamage(raw);
  return deerDamage(raw, opts.deerDamageSkill ?? 0);
}

export function canAutoFocusPlayer(opts: {
  targetId: string;
  lastHitBy: string | null;
}): boolean {
  return Boolean(opts.lastHitBy && opts.lastHitBy === opts.targetId);
}

import type { SkillId, WeaponId } from './constants.js';
import { WEAPONS } from './weapons.js';

const SKILL_LABELS: Record<SkillId, string> = {
  maxHp: 'Max Health',
  moveSpeed: 'Move Speed',
  reload: 'Reload Speed',
  deerDamage: 'Deer Damage',
  lootLuck: 'Loot Luck',
};

export function skillLabel(skill: SkillId): string {
  return SKILL_LABELS[skill];
}

export function skillChevrons(level: number, slots = 5): boolean[] {
  return Array.from({ length: slots }, (_, i) => i < level);
}

export function teamPanelHoldRender(inputFocused: boolean, teamId: string | null): boolean {
  return inputFocused && !teamId;
}

export function shouldRefreshSpawnScreen(alive: boolean, choosingSpawn: boolean): boolean {
  return !alive && !choosingSpawn;
}

export function panelHotkeyLabel(name: string, hotkey: string): string {
  return `${name} [${hotkey}]`;
}

export function toggleCollapsed(collapsed: boolean): boolean {
  return !collapsed;
}

export function interactPrompt(name: string): string {
  return `Click to interact — ${name}`;
}

export function ammoLabel(weapon: WeaponId, mag: number, ammo: number): string {
  const def = WEAPONS[weapon];
  const reserve = def.infiniteAmmo ? '∞' : String(Math.max(0, ammo));
  return `${Math.max(0, mag)} / ${reserve}`;
}

export function levelLabel(level: number): string {
  return `Lv ${level}`;
}

export function clickPrefersInteract(aimingInteractable: boolean): boolean {
  return aimingInteractable;
}

export const MAX_STAMINA = 100;
export const STAMINA_RECHARGE_DELAY_MS = 500;
const STAMINA_DRAIN = 28;
const STAMINA_REGEN = 18;

export function stepStamina(
  current: number,
  sprinting: boolean,
  moving: boolean,
  dt: number,
  delayLeftMs = 0,
): { stamina: number; delayLeftMs: number } {
  if (sprinting && moving) {
    return {
      stamina: Math.max(0, Math.min(MAX_STAMINA, current - STAMINA_DRAIN * dt)),
      delayLeftMs: STAMINA_RECHARGE_DELAY_MS,
    };
  }
  if (delayLeftMs > 0) {
    return { stamina: current, delayLeftMs: Math.max(0, delayLeftMs - dt * 1000) };
  }
  return {
    stamina: Math.max(0, Math.min(MAX_STAMINA, current + STAMINA_REGEN * dt)),
    delayLeftMs: 0,
  };
}

export function chatLineOpacity(ageMs: number, holdMs = 6500, fadeMs = 1500): number {
  if (ageMs <= holdMs) return 1;
  if (ageMs >= holdMs + fadeMs) return 0;
  return 1 - (ageMs - holdMs) / fadeMs;
}

export function sessionMoveHintVisible(state: { firstSpawnDone: boolean; moved: boolean }): boolean {
  return !state.moved && !state.firstSpawnDone ? true : !state.moved;
}

export function sessionReloadHintVisible(state: { shotOnce: boolean; reloadedOnce: boolean }): boolean {
  return state.shotOnce && !state.reloadedOnce;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

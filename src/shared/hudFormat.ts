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

export function panelHotkeyLabel(name: string, hotkey: string): string {
  return `${name} [${hotkey}]`;
}

export function toggleCollapsed(collapsed: boolean): boolean {
  return !collapsed;
}

export function ammoLabel(weapon: WeaponId, mag: number, ammo: number): string {
  const def = WEAPONS[weapon];
  const reserve = def.infiniteAmmo ? '∞' : String(Math.max(0, ammo));
  return `${Math.max(0, mag)} / ${reserve}`;
}

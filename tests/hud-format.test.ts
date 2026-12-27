import { describe, expect, it } from 'vitest';
import { ammoLabel, escapeHtml, shouldRefreshSpawnScreen, skillLabel, skillChevrons } from '../src/shared/hudFormat.ts';
import { heatFill } from '../src/client/minimap.ts';

describe('HUD formatting', () => {
  it('shows clip over infinite reserve for the basic pistol', () => {
    expect(ammoLabel('basic_pistol', 12, 40)).toBe('12 / ∞');
  });

  it('shows clip over remaining reserve for ammo weapons', () => {
    expect(ammoLabel('lever_rifle', 6, 24)).toBe('6 / 24');
  });

  it('uses plain English skill labels and chevron counts', () => {
    expect(skillLabel('maxHp')).toBe('Max Health');
    expect(skillLabel('moveSpeed')).toBe('Move Speed');
    expect(skillLabel('reload')).toBe('Reload Speed');
    expect(skillLabel('deerDamage')).toBe('Deer Damage');
    expect(skillLabel('lootLuck')).toBe('Loot Luck');
    expect(skillChevrons(2, 5)).toEqual([true, true, false, false, false]);
  });

  it('escapes HTML in player-controlled chat and team names', () => {
    expect(escapeHtml(`<img src=x onerror=alert(1)>`)).toBe('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('rebuilds the spawn map only when a dead player is not already choosing a spawn', () => {
    expect(shouldRefreshSpawnScreen(false, false)).toBe(true);
    expect(shouldRefreshSpawnScreen(false, true)).toBe(false);
    expect(shouldRefreshSpawnScreen(true, false)).toBe(false);
  });

  it('leaves zero-deer heat fully clear and scales occupied cells', () => {
    expect(heatFill(0)).toBe('rgba(255, 36, 28, 0)');
    const alpha = Number(heatFill(4).slice(heatFill(4).lastIndexOf(',') + 1, -1));
    expect(alpha).toBeGreaterThan(0.2);
    expect(alpha).toBeLessThan(0.7);
  });
});

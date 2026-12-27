import { describe, expect, it } from 'vitest';
import { doorwayEdgeIndex } from '../src/shared/buildings.ts';
import {
  AFFIX_IDS,
  averageDeerPower,
  deerDisplayName,
  nearbyAggroIds,
  packSize,
  packTypes,
  pickAffixes,
  rarityNameColor,
} from '../src/shared/deerRules.ts';
import {
  chatLineOpacity,
  clickPrefersInteract,
  levelLabel,
  sessionMoveHintVisible,
  sessionReloadHintVisible,
  stepStamina,
} from '../src/shared/hudFormat.ts';
import { WEBGL_ATTEMPTS } from '../src/shared/webgl.ts';

describe('gameplay and UI pass', () => {
  it('starts WebGL with normal WebGL2 then lighter WebGL2 only', () => {
    expect(WEBGL_ATTEMPTS.map((a) => a.context)).toEqual(['webgl2', 'webgl2']);
    expect(WEBGL_ATTEMPTS[0].antialias).toBe(true);
    expect(WEBGL_ATTEMPTS[1]).toMatchObject({
      antialias: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
  });

  it('opens a doorway on only the wall that actually contains the door', () => {
    const pts: [number, number][] = [
      [0, 0],
      [18, 0],
      [18, 10],
      [0, 10],
      [0, 0],
    ];
    const door = { x: 9, z: 0, width: 3.6, nx: 0, nz: -1 };
    expect(doorwayEdgeIndex(pts, door)).toBe(0);
    expect(doorwayEdgeIndex(pts, { ...door, x: 9, z: 10 })).toBe(2);
  });

  it('scales average deer power from the first spawn point', () => {
    const origin = { x: 100, z: 200 };
    const world = { width: 1000, depth: 800 };
    const near = averageDeerPower(100, 200, origin, world);
    const far = averageDeerPower(900, 700, origin, world);
    expect(near).toBeLessThan(far);
    expect(near).toBeGreaterThanOrEqual(1);
  });

  it('builds packs of 3 to 12 deer with at most two types', () => {
    for (let i = 0; i < 40; i++) {
      const rng = () => ((i * 17 + 3) % 100) / 100;
      const size = packSize(rng);
      expect(size).toBeGreaterThanOrEqual(3);
      expect(size).toBeLessThanOrEqual(12);
      const types = packTypes(rng, i % 2 === 0);
      expect(types.length).toBeGreaterThanOrEqual(1);
      expect(types.length).toBeLessThanOrEqual(2);
    }
  });

  it('gives magic, rare, and unique deer Diablo-style affixes and rarity name colors', () => {
    expect(pickAffixes('common', () => 0.2)).toEqual([]);
    expect(pickAffixes('magic', () => 0.2).length).toBe(1);
    expect(pickAffixes('rare', () => 0.4).length).toBe(2);
    expect(pickAffixes('unique', () => 0.6).length).toBe(3);
    expect(AFFIX_IDS).toEqual(['frost', 'hasted', 'blink', 'arcane', 'vampiric', 'shocking']);
    expect(deerDisplayName('rabid', 'magic', ['frost'])).toMatch(/Frost/);
    expect(rarityNameColor('common')).toMatch(/fff|f4f1e6/i);
    expect(rarityNameColor('magic')).toMatch(/4d7|3d7|blue/i);
    expect(rarityNameColor('rare')).toMatch(/f0d|ffd|gold|yellow/i);
    expect(rarityNameColor('unique')).toMatch(/ff8|c9a|orange|purple/i);
  });

  it('alerts nearby deer when one is attacked', () => {
    const ids = nearbyAggroIds(
      { id: 'a', x: 0, z: 0 },
      [
        { id: 'a', x: 0, z: 0 },
        { id: 'b', x: 12, z: 0 },
        { id: 'c', x: 80, z: 0 },
      ],
      28,
    );
    expect(ids).toEqual(['b']);
  });

  it('prefers click-interact over firing and formats clean HUD labels', () => {
    expect(clickPrefersInteract(true)).toBe(true);
    expect(clickPrefersInteract(false)).toBe(false);
    expect(levelLabel(4)).toBe('Lv 4');
    expect(levelLabel(4)).not.toMatch(/SP/);
  });

  it('drains stamina while sprinting and regenerates otherwise', () => {
    const drained = stepStamina(100, true, true, 0.5, 0);
    expect(drained.stamina).toBeLessThan(100);
    const regen = stepStamina(drained.stamina, false, true, 0.6, 0);
    expect(regen.stamina).toBeGreaterThan(drained.stamina);
    expect(stepStamina(0, true, true, 0.2, 0).stamina).toBe(0);
  });

  it('fades old chat lines and shows session hints only until used', () => {
    expect(chatLineOpacity(500)).toBe(1);
    expect(chatLineOpacity(9000)).toBe(0);
    expect(sessionMoveHintVisible({ firstSpawnDone: false, moved: false })).toBe(true);
    expect(sessionMoveHintVisible({ firstSpawnDone: true, moved: true })).toBe(false);
    expect(sessionReloadHintVisible({ shotOnce: true, reloadedOnce: false })).toBe(true);
    expect(sessionReloadHintVisible({ shotOnce: true, reloadedOnce: true })).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { canAutoFocusPlayer, canDamagePlayer, computeHitDamage, pvpDamage } from '../src/shared/combat.ts';
import { pickAimAssistTarget } from '../src/shared/aimAssist.ts';
import {
  ALL_DEER_TYPES,
  canRespawnAt,
  isGroceryHotspotExcluded,
  pickDeerType,
  taserAttractsDeer,
} from '../src/shared/deerRules.ts';
import { WEAPONS } from '../src/shared/weapons.ts';

describe('deer spawning, types, taser, PvP rules', () => {
  it('defines all 8 deer types', () => {
    expect(ALL_DEER_TYPES).toEqual(['rabid', 'helicop', 'destroyer', 'ranged', 'magical', 'fast', 'big_slow', 'robo']);
    const seen = new Set(Array.from({ length: 400 }, (_, i) => pickDeerType(() => (i % 100) / 100, i % 2 === 0)));
    for (const t of ALL_DEER_TYPES) expect(seen.has(t)).toBe(true);
  });

  it('keeps grocery stores from becoming hotspots', () => {
    expect(isGroceryHotspotExcluded(true, true)).toBe(false);
    expect(isGroceryHotspotExcluded(false, true)).toBe(true);
  });

  it('respawns normal deer away from players but allows hotspot respawns nearby', () => {
    const players = [{ x: 0, z: 0 }];
    expect(canRespawnAt(10, 0, players, false)).toBe(false);
    expect(canRespawnAt(80, 0, players, false)).toBe(true);
    expect(canRespawnAt(10, 0, players, true)).toBe(true);
  });

  it('makes the taser attract nearby deer in a wide radius', () => {
    expect(WEAPONS.taser.attractsDeer).toBe(true);
    expect(WEAPONS.taser.damage).toBeLessThan(WEAPONS.basic_pistol.damage);
    expect(taserAttractsDeer(0, 0, 40, 0)).toBe(true);
    expect(taserAttractsDeer(0, 0, 120, 0)).toBe(false);
  });

  it('scales PvP damage down and blocks teammates plus 60s leave grace', () => {
    expect(pvpDamage(50)).toBe(10);
    expect(computeHitDamage({ weapon: 'basic_pistol', vsPlayer: true })).toBeLessThan(
      computeHitDamage({ weapon: 'basic_pistol', vsPlayer: false }),
    );
    const a = { id: 'a', teamId: 't1' };
    const b = { id: 'b', teamId: 't1' };
    expect(canDamagePlayer(a, b, 1000)).toBe(false);
    const left = { id: 'a', teamId: null, formerTeamId: 't1', leftTeamAt: 1000 };
    expect(canDamagePlayer(left, b, 1000 + 30_000)).toBe(false);
    expect(canDamagePlayer(left, b, 1000 + 61_000)).toBe(true);
  });

  it('never auto-focuses another player unless that player hit you', () => {
    expect(canAutoFocusPlayer({ targetId: 'p2', lastHitBy: null })).toBe(false);
    expect(canAutoFocusPlayer({ targetId: 'p2', lastHitBy: 'p2' })).toBe(true);
    const picked = pickAimAssistTarget({
      origin: { x: 0, y: 1, z: 0 },
      yaw: 0,
      pitch: 0,
      lastHitBy: null,
      candidates: [{ id: 'p2', kind: 'player', x: 0, y: 1, z: 5 }],
    });
    expect(picked).toBeNull();
    const retaliate = pickAimAssistTarget({
      origin: { x: 0, y: 1, z: 0 },
      yaw: 0,
      pitch: 0,
      lastHitBy: 'p2',
      candidates: [{ id: 'p2', kind: 'player', x: 0, y: 1, z: 5 }],
    });
    expect(retaliate?.id).toBe('p2');
  });
});

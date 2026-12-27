import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deerHitsBuilding, deerSpawnClear } from '../src/shared/collision.ts';
import { ALL_DEER_TYPES, DEER_DEFS, canShowDeerHoverName, deerSightRange, pickDeerType } from '../src/shared/deerRules.ts';
import { STAMINA_RECHARGE_DELAY_MS, stepStamina } from '../src/shared/hudFormat.ts';
import { createGuest } from '../src/server/accounts.ts';
import { closeDb, openDb } from '../src/server/db.ts';
import { World } from '../src/server/world.ts';
import type { BuildingFeature } from '../src/shared/types.ts';

const building: BuildingFeature = {
  id: 'b1',
  fakeName: 'Test Barn',
  kind: 'yes',
  pts: [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
    [0, 0],
  ],
  height: 6,
  enterable: false,
  grocery: false,
  hotspot: false,
};

describe('Adam playtest six', () => {
  it('crops Mequon Madness to the lower-right playable box and keeps Cowy Mooey first', () => {
    const config = JSON.parse(fs.readFileSync('maps/configs/mequon-madness.json', 'utf8'));
    const manifest = JSON.parse(fs.readFileSync('maps/mequon-madness/manifest.json', 'utf8'));
    expect(config.bbox.south).toBe(43.2);
    expect(config.bbox.east).toBe(-87.85);
    expect(config.bbox.north).toBeCloseTo(43.264, 3);
    expect(config.bbox.west).toBeCloseTo(-88.02875, 4);
    expect(manifest.bbox).toEqual(config.bbox);
    expect(manifest.spawns[0].id).toBe('cowy-mooey');
    expect(manifest.spawns.some((s: { id: string }) => s.id === 'grafton-north')).toBe(false);
    expect(manifest.worldSize.depth).toBeLessThan(12000);
    expect(manifest.worldSize.width).toBeLessThan(23000);
    for (const spawn of manifest.spawns) {
      expect(spawn.x).toBeGreaterThanOrEqual(0);
      expect(spawn.z).toBeGreaterThanOrEqual(0);
      expect(spawn.x).toBeLessThanOrEqual(manifest.worldSize.width);
      expect(spawn.z).toBeLessThanOrEqual(manifest.worldSize.depth);
    }
  });

  it('waits 500ms after sprinting before stamina regenerates', () => {
    expect(STAMINA_RECHARGE_DELAY_MS).toBe(500);
    const drained = stepStamina(80, true, true, 0.25, 0);
    expect(drained.stamina).toBeLessThan(80);
    expect(drained.delayLeftMs).toBe(500);
    const waiting = stepStamina(drained.stamina, false, false, 0.25, drained.delayLeftMs);
    expect(waiting.stamina).toBe(drained.stamina);
    expect(waiting.delayLeftMs).toBe(250);
    const stillWaiting = stepStamina(waiting.stamina, false, false, 0.25, waiting.delayLeftMs);
    expect(stillWaiting.stamina).toBe(drained.stamina);
    expect(stillWaiting.delayLeftMs).toBe(0);
    const regen = stepStamina(stillWaiting.stamina, false, false, 0.25, stillWaiting.delayLeftMs);
    expect(regen.stamina).toBeGreaterThan(stillWaiting.stamina);
  });

  it('shows hover names only inside a deer sight range, but always with the damage bar', () => {
    const sight = deerSightRange('rabid');
    expect(canShowDeerHoverName({ dist: sight - 1, sight, hurt: false, hovering: true })).toBe(true);
    expect(canShowDeerHoverName({ dist: sight + 8, sight, hurt: false, hovering: true })).toBe(false);
    expect(canShowDeerHoverName({ dist: sight + 8, sight, hurt: true, hovering: false })).toBe(true);
  });

  it('rejects deer spawns inside buildings and blocks flight through roofs and walls', () => {
    expect(deerSpawnClear(5, 4, 0.8, [building])).toBe(false);
    expect(deerSpawnClear(16, 4, 0.8, [building])).toBe(true);
    expect(deerHitsBuilding(5, 4, 2, 0.8, building)).toBe(true);
    expect(deerHitsBuilding(5, 4, 7.2, 0.8, building)).toBe(false);
    expect(deerHitsBuilding(10.4, 4, 1, 0.8, building)).toBe(true);
  });

  it('adds Robo-Deer as a high-power and hotspot archetype', () => {
    expect(ALL_DEER_TYPES).toContain('robo');
    expect(DEER_DEFS.robo.name).toBe('Robo-Deer');
    expect(DEER_DEFS.robo.hp).toBeGreaterThan(DEER_DEFS.rabid.hp);
    expect(DEER_DEFS.robo.ranged || DEER_DEFS.robo.color).toBeTruthy();
    const seen = new Set(Array.from({ length: 500 }, (_, i) => pickDeerType(() => (i % 100) / 100, true, 9)));
    expect(seen.has('robo')).toBe(true);
  });
});

describe('deer death loot stays on the ground', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-deer-loot-'));

  beforeAll(() => {
    process.env.DATA_DIR = dir;
    openDb(dir);
  });

  afterAll(() => {
    closeDb();
  });

  it('drops kill loot as a ground pickup instead of filling the hotbar', async () => {
    const world = new World();
    const added = world.addPlayer(createGuest('Hunter'));
    if ('error' in added) throw new Error(added.error);
    world.spawnPlayer(added.id, 'cowy-mooey');
    const player = world.players.get(added.id)!;
    const deer = [...world.deer.values()].find((d) => d.hp > 0);
    expect(deer).toBeTruthy();
    const hotbarBefore = [...player.hotbar];
    const hpBefore = player.hp;
    let killed: typeof deer | undefined;
    const targets = [...world.deer.values()].filter((d) => d.hp > 0).slice(0, 8);
    for (const target of targets) {
      target.hp = 1;
      target.x = player.x + 3.4;
      target.z = player.z;
      target.y = 0;
      player.yaw = Math.PI / 2;
      world.setInput(player.id, {
        seq: 1,
        mx: 0,
        mz: 0,
        yaw: Math.PI / 2,
        pitch: 0,
        sprint: false,
        jump: false,
        fire: true,
        reload: false,
      });
      for (let i = 0; i < 8; i++) {
        world.step();
        await new Promise((r) => setTimeout(r, 40));
        if (target.hp <= 0) {
          killed = target;
          break;
        }
      }
      world.setInput(player.id, {
        seq: 2,
        mx: 0,
        mz: 0,
        yaw: Math.PI / 2,
        pitch: 0,
        sprint: false,
        jump: false,
        fire: false,
        reload: false,
      });
      if (killed && [...world.drops.values()].some((d) => Math.hypot(d.x - killed!.x, d.z - killed!.z) < 5)) break;
    }
    expect(killed?.hp).toBe(0);
    expect(player.hotbar).toEqual(hotbarBefore);
    expect(player.hp).toBeLessThanOrEqual(hpBefore);
    const drop = [...world.drops.values()].find((d) => Math.hypot(d.x - killed!.x, d.z - killed!.z) < 5);
    expect(drop).toBeTruthy();
  });
});

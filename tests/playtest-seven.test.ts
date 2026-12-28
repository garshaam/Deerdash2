import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { interactPrompt } from '../src/shared/hudFormat.ts';
import { createGuest } from '../src/server/accounts.ts';
import { closeDb, openDb } from '../src/server/db.ts';
import { World } from '../src/server/world.ts';
import { WEAPONS } from '../src/shared/weapons.ts';

describe('Adam playtest seven', () => {
  it('keeps cropped map chunks inside the world and close to the northern roads and buildings', () => {
    const manifest = JSON.parse(fs.readFileSync('maps/mequon-madness/manifest.json', 'utf8'));
    const maxCz = Math.ceil(manifest.worldSize.depth / manifest.chunkSize);
    const maxCx = Math.ceil(manifest.worldSize.width / manifest.chunkSize);
    let maxContentZ = -Infinity;
    for (const entry of manifest.chunks) {
      expect(entry.cz).toBeGreaterThanOrEqual(-1);
      expect(entry.cx).toBeGreaterThanOrEqual(-1);
      expect(entry.cz).toBeLessThanOrEqual(maxCz);
      expect(entry.cx).toBeLessThanOrEqual(maxCx);
      const chunk = JSON.parse(fs.readFileSync(path.join('maps/mequon-madness', entry.file), 'utf8'));
      for (const road of chunk.roads) {
        for (const p of road.pts) maxContentZ = Math.max(maxContentZ, p[1]);
      }
      for (const building of chunk.buildings) {
        for (const p of building.pts) maxContentZ = Math.max(maxContentZ, p[1]);
      }
    }
    expect(maxContentZ).toBeGreaterThan(manifest.worldSize.depth - 250);
    expect(maxContentZ).toBeLessThanOrEqual(manifest.worldSize.depth + 40);
    expect(manifest.worldSize.depth - maxContentZ).toBeLessThan(250);
  });

  it('names the aimed ground object in a click-to-interact tooltip', () => {
    expect(interactPrompt('Heavy Pistol')).toBe('Click to interact — Heavy Pistol');
    expect(interactPrompt('Medkit')).toBe('Click to interact — Medkit');
    expect(interactPrompt('Chest')).toBe('Click to interact — Chest');
  });

  it('seeds deer across the northern half of the cropped map, not only near Cowy Mooey', () => {
    const world = new World();
    const depth = world.map.manifest.worldSize.depth;
    const deer = [...world.deer.values()];
    expect(deer.length).toBeGreaterThan(200);
    expect(deer.some((d) => d.z > depth * 0.62)).toBe(true);
    expect(deer.some((d) => d.z < depth * 0.35)).toBe(true);
    const north = deer.filter((d) => d.z > depth * 0.62).length;
    expect(north).toBeGreaterThan(40);
  });
});

describe('per-instance clips and death respec', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-seven-'));

  beforeAll(() => {
    process.env.DATA_DIR = dir;
    openDb(dir);
  });

  afterAll(() => {
    closeDb();
  });

  it('keeps a separate clip on each copy of the same weapon', () => {
    const world = new World();
    const added = world.addPlayer(createGuest('Twin Guns'));
    if ('error' in added) throw new Error(added.error);
    world.spawnPlayer(added.id, 'cowy-mooey');
    const player = world.players.get(added.id)!;
    player.hotbar[1] = { weapon: 'heavy_pistol', rarity: 'common', mag: WEAPONS.heavy_pistol.magSize, reloadingUntil: 0 };
    player.hotbar[2] = { weapon: 'heavy_pistol', rarity: 'common', mag: WEAPONS.heavy_pistol.magSize, reloadingUntil: 0 };
    world.setHotbar(player.id, 1);
    player.hotbar[1]!.mag = 3;
    player.mag = 3;
    world.setHotbar(player.id, 2);
    expect(player.mag).toBe(WEAPONS.heavy_pistol.magSize);
    world.setHotbar(player.id, 1);
    expect(player.mag).toBe(3);
  });

  it('refunds spent skill points automatically on death', () => {
    const world = new World();
    const added = world.addPlayer(createGuest('Skill Deer'));
    if ('error' in added) throw new Error(added.error);
    world.spawnPlayer(added.id, 'cowy-mooey');
    const player = world.players.get(added.id)!;
    player.xp = 400;
    player.skills.maxHp = 2;
    player.skills.moveSpeed = 1;
    player.hp = 0;
    world.hurtPlayerForTest(player.id, 999);
    expect(player.alive).toBe(false);
    expect(player.skills).toEqual({ maxHp: 0, moveSpeed: 0, reload: 0, deerDamage: 0, lootLuck: 0 });
    const snap = world.snapshotFor(player.id);
    expect(snap?.type).toBe('snapshot');
    if (snap?.type !== 'snapshot') return;
    expect(snap.you.unspent).toBeGreaterThan(0);
  });
});

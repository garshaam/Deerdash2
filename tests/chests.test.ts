import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, openDb } from '../src/server/db.ts';
import { createGuest } from '../src/server/accounts.ts';
import { World } from '../src/server/world.ts';

describe('chest loot drops', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-chest-'));

  beforeAll(() => {
    process.env.DATA_DIR = dir;
    openDb(dir);
  });

  afterAll(() => {
    closeDb();
  });

  it('opens a chest into visible ground loot and resets the chest on respawn', () => {
    const world = new World();
    const added = world.addPlayer(createGuest('Looter'));
    if ('error' in added) throw new Error(added.error);
    world.spawnPlayer(added.id, 'cowy-mooey');
    const chest = [...world.chests.values()].find((c) => c.id === 'b547357474-chest');
    expect(chest).toBeTruthy();
    const player = world.players.get(added.id)!;
    player.x = chest!.x;
    player.z = chest!.z;
    const hpBefore = player.hp;
    const hotbarBefore = [...player.hotbar];

    world.interact(added.id);
    expect(player.hp).toBe(hpBefore);
    expect(player.hotbar).toEqual(hotbarBefore);

    const opened = world.snapshotFor(added.id);
    expect(opened?.type).toBe('snapshot');
    if (opened?.type !== 'snapshot') return;
    const view = opened.chests.find((c) => c.id === chest!.id);
    expect(view?.open).toBe(true);
    expect(opened.drops.length).toBeGreaterThan(0);
    const drop = opened.drops[0];
    expect(Math.hypot(drop.x - chest!.x, drop.z - chest!.z)).toBeLessThan(2.5);
    expect(Math.hypot(drop.x - chest!.x, drop.z - chest!.z)).toBeGreaterThan(0.8);

    player.x = drop.x;
    player.z = drop.z;
    player.hp = 40;
    world.interact(added.id);
    const picked = world.snapshotFor(added.id);
    expect(picked?.type).toBe('snapshot');
    if (picked?.type !== 'snapshot') return;
    expect(picked.drops.some((d) => d.id === drop.id)).toBe(false);
    const gained = player.hp > 40 || player.hotbar.some((slot, i) => slot?.weapon !== hotbarBefore[i]?.weapon);
    expect(gained).toBe(true);

    chest!.readyAt = world.now - 1;
    world.step();
    const respawned = world.snapshotFor(added.id);
    expect(respawned?.type).toBe('snapshot');
    if (respawned?.type !== 'snapshot') return;
    expect(respawned.chests.find((c) => c.id === chest!.id)?.open).toBe(false);
  });

  it('clears leftover ground loot when an opened chest respawns', () => {
    const world = new World();
    const added = world.addPlayer(createGuest('Respawner'));
    if ('error' in added) throw new Error(added.error);
    world.spawnPlayer(added.id, 'cowy-mooey');
    const chest = [...world.chests.values()].find((c) => c.id === 'b547357474-chest');
    expect(chest).toBeTruthy();
    const player = world.players.get(added.id)!;
    player.x = chest!.x;
    player.z = chest!.z;

    world.interact(added.id);
    const opened = world.snapshotFor(added.id);
    expect(opened?.type).toBe('snapshot');
    if (opened?.type !== 'snapshot') return;
    expect(opened.drops.length).toBeGreaterThan(0);

    chest!.readyAt = world.now - 1;
    world.step();
    const respawned = world.snapshotFor(added.id);
    expect(respawned?.type).toBe('snapshot');
    if (respawned?.type !== 'snapshot') return;
    expect(respawned.chests.find((c) => c.id === chest!.id)?.open).toBe(false);
    expect(respawned.drops.some((d) => Math.hypot(d.x - chest!.x, d.z - chest!.z) < 2.5)).toBe(false);
  });
});

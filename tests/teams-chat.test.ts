import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, openDb } from '../src/server/db.ts';
import { createGuest } from '../src/server/accounts.ts';
import { World } from '../src/server/world.ts';

describe('team join requests and chat', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-team-'));

  beforeAll(() => {
    process.env.DATA_DIR = dir;
    openDb(dir);
  });

  afterAll(() => {
    closeDb();
  });

  it('holds a join as a pending request until a member approves it', () => {
    const world = new World();
    const leader = world.addPlayer(createGuest('Leader'));
    const joiner = world.addPlayer(createGuest('Joiner'));
    if ('error' in leader || 'error' in joiner) throw new Error('join failed');
    world.createTeam(leader.id, 'Herd');
    const teamId = world.players.get(leader.id)!.teamId!;
    world.joinTeam(joiner.id, teamId);

    expect(world.players.get(joiner.id)!.teamId).toBeNull();
    const pending = world.snapshotFor(leader.id);
    expect(pending?.type).toBe('snapshot');
    if (pending?.type !== 'snapshot') return;
    const team = pending.teams.find((t) => t.id === teamId);
    expect(team?.pending?.some((p) => p.id === joiner.id && p.name === 'Joiner')).toBe(true);
    expect(pending.chat.some((m) => m.kind === 'join' && m.text.includes('Joiner wants to join'))).toBe(true);

    world.approveJoin(leader.id, joiner.id);
    expect(world.players.get(joiner.id)!.teamId).toBe(teamId);
  });

  it('broadcasts normal chat and ignores blank messages', () => {
    const world = new World();
    const a = world.addPlayer(createGuest('Talker'));
    if ('error' in a) throw new Error('join failed');
    world.chat(a.id, '   ');
    world.chat(a.id, 'hello town');
    const snap = world.snapshotFor(a.id);
    expect(snap?.type).toBe('snapshot');
    if (snap?.type !== 'snapshot') return;
    expect(snap.chat.some((m) => m.kind === 'normal' && m.text === 'hello town' && m.from === 'Talker')).toBe(true);
    expect(snap.chat.some((m) => m.text.trim() === '')).toBe(false);
  });
});

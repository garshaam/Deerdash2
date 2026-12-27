import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyDeathPenalty, applyLogoffPenalty, canRespec, deathXpPenalty, logoffXpPenalty } from '../src/shared/progression.ts';
import { closeDb, openDb } from '../src/server/db.ts';
import { createGuest, findByToken, googleEnabled, upgradeToGoogle } from '../src/server/accounts.ts';

describe('progression penalties and guest persistence', () => {
  it('applies diep-style partial XP loss on death', () => {
    const xp = 1000;
    const result = applyDeathPenalty(xp);
    expect(result.lost).toBe(deathXpPenalty(xp));
    expect(result.xp).toBe(xp - result.lost);
    expect(result.xp).toBeGreaterThan(0);
    expect(result.xp).toBeLessThan(xp);
  });

  it('applies health-proportional logoff penalty and none at full HP', () => {
    const xp = 1000;
    expect(logoffXpPenalty(xp, 100, 100)).toBe(0);
    expect(applyLogoffPenalty(xp, 100, 100).lost).toBe(0);
    const hurt = logoffXpPenalty(xp, 30, 100);
    expect(hurt).toBe(Math.floor(0.7 * deathXpPenalty(xp)));
  });

  it('allows respec only while dead', () => {
    expect(canRespec(true)).toBe(false);
    expect(canRespec(false)).toBe(true);
  });
});

describe('guest accounts in DATA_DIR', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-test-'));

  afterEach(() => {
    closeDb();
  });

  it('creates a guest, persists by session token, and upgrades mid-session', () => {
    process.env.DATA_DIR = dir;
    openDb(dir);
    const guest = createGuest('Antler Ace');
    expect(guest.kind).toBe('guest');
    const again = findByToken(guest.sessionToken);
    expect(again?.displayName).toBe('Antler Ace');
    const upgraded = upgradeToGoogle(guest.id, 'google-sub-1', 'Antler Ace');
    expect(upgraded.kind).toBe('google');
    expect(upgraded.googleSub).toBe('google-sub-1');
    expect(upgraded.xp).toBe(guest.xp);
    expect(fs.existsSync(path.join(dir, 'deerdash2.sqlite'))).toBe(true);
  });

  it('reports Google as disabled when env vars are missing', () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(googleEnabled()).toBe(false);
    if (prevId) process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret) process.env.GOOGLE_CLIENT_SECRET = prevSecret;
  });
});

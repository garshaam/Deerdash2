import { randomBytes, randomUUID } from 'node:crypto';
import { emptySkills, levelFromXp, maxHpFromSkills, skillPointsForLevel, spentSkillPoints } from '../shared/progression.js';
import type { Skills } from '../shared/types.js';
import { getDb, type AccountRow } from './db.js';

export type Account = {
  id: string;
  displayName: string;
  kind: 'guest' | 'google';
  googleSub: string | null;
  sessionToken: string;
  xp: number;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  z: number;
  skills: Skills;
  inventory: unknown[];
  teamId: string | null;
};

function token(): string {
  return randomBytes(24).toString('hex');
}

function parseSkills(raw: string): Skills {
  try {
    return { ...emptySkills(), ...JSON.parse(raw) };
  } catch {
    return emptySkills();
  }
}

function fromRow(row: AccountRow): Account {
  return {
    id: row.id,
    displayName: row.display_name,
    kind: row.kind,
    googleSub: row.google_sub,
    sessionToken: row.session_token,
    xp: row.xp,
    hp: row.hp,
    maxHp: row.max_hp,
    x: row.x,
    y: row.y,
    z: row.z,
    skills: parseSkills(row.skills_json),
    inventory: JSON.parse(row.inventory_json || '[]') as unknown[],
    teamId: row.team_id,
  };
}

export function findByToken(sessionToken: string): Account | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM accounts WHERE session_token = ?').get(sessionToken) as AccountRow | undefined;
  return row ? fromRow(row) : null;
}

export function findById(id: string): Account | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
  return row ? fromRow(row) : null;
}

export function findByGoogleSub(googleSub: string): Account | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM accounts WHERE google_sub = ?').get(googleSub) as AccountRow | undefined;
  return row ? fromRow(row) : null;
}

export function createGoogleAccount(googleSub: string, displayName?: string): Account {
  const db = getDb();
  const id = randomUUID();
  const sessionToken = token();
  const now = Date.now();
  const name = (displayName || 'Google Deer').trim().slice(0, 24) || 'Google Deer';
  db.prepare(
    `INSERT INTO accounts (id, display_name, kind, google_sub, session_token, xp, hp, max_hp, x, y, z, skills_json, inventory_json, team_id, updated_at)
     VALUES (?, ?, 'google', ?, ?, 0, 100, 100, 0, 0, 0, ?, '[]', NULL, ?)`,
  ).run(id, name, googleSub, sessionToken, JSON.stringify(emptySkills()), now);
  db.prepare('INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)').run(sessionToken, id, now);
  return findById(id)!;
}

export function createGuest(displayName: string): Account {
  const db = getDb();
  const id = randomUUID();
  const sessionToken = token();
  const now = Date.now();
  const name = displayName.trim().slice(0, 24) || 'Guest Deer';
  db.prepare(
    `INSERT INTO accounts (id, display_name, kind, google_sub, session_token, xp, hp, max_hp, x, y, z, skills_json, inventory_json, team_id, updated_at)
     VALUES (?, ?, 'guest', NULL, ?, 0, 100, 100, 0, 0, 0, ?, '[]', NULL, ?)`,
  ).run(id, name, sessionToken, JSON.stringify(emptySkills()), now);
  db.prepare('INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)').run(sessionToken, id, now);
  return findById(id)!;
}

export function saveAccount(account: Account): void {
  const db = getDb();
  db.prepare(
    `UPDATE accounts SET display_name=?, kind=?, google_sub=?, session_token=?, xp=?, hp=?, max_hp=?, x=?, y=?, z=?, skills_json=?, inventory_json=?, team_id=?, updated_at=? WHERE id=?`,
  ).run(
    account.displayName,
    account.kind,
    account.googleSub,
    account.sessionToken,
    account.xp,
    account.hp,
    account.maxHp,
    account.x,
    account.y,
    account.z,
    JSON.stringify(account.skills),
    JSON.stringify(account.inventory),
    account.teamId,
    Date.now(),
    account.id,
  );
}

export function upgradeToGoogle(accountId: string, googleSub: string, displayName?: string): Account {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM accounts WHERE google_sub = ?').get(googleSub) as AccountRow | undefined;
  const current = findById(accountId);
  if (!current) throw new Error('Account not found');
  if (existing && existing.id !== accountId) {
    throw new Error('Google account already linked');
  }
  current.kind = 'google';
  current.googleSub = googleSub;
  if (displayName) current.displayName = displayName.slice(0, 24);
  saveAccount(current);
  return current;
}

export function resolveGoogleLogin(sessionToken: string | null, googleSub: string, displayName?: string): Account {
  const existing = findByGoogleSub(googleSub);
  if (existing) return existing;
  const current = sessionToken ? findByToken(sessionToken) : null;
  if (current?.kind === 'guest') return upgradeToGoogle(current.id, googleSub, displayName);
  if (current?.kind === 'google' && current.googleSub === googleSub) return current;
  return createGoogleAccount(googleSub, displayName);
}

export function unspentPoints(account: Account): number {
  return Math.max(0, skillPointsForLevel(levelFromXp(account.xp)) - spentSkillPoints(account.skills));
}

export function refreshMaxHp(account: Account): void {
  account.maxHp = maxHpFromSkills(account.skills);
  account.hp = Math.min(account.hp, account.maxHp);
}

export function googleEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID);
}

export function googleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID || null;
}

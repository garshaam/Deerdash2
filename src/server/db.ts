import { createRequire } from 'node:module';
import path from 'node:path';
import { dataDir } from './paths.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
type DatabaseSync = InstanceType<typeof DatabaseSync>;

export type AccountRow = {
  id: string;
  display_name: string;
  kind: 'guest' | 'google';
  google_sub: string | null;
  session_token: string;
  xp: number;
  hp: number;
  max_hp: number;
  x: number;
  y: number;
  z: number;
  skills_json: string;
  inventory_json: string;
  team_id: string | null;
  updated_at: number;
};

let db: DatabaseSync | null = null;

export function openDb(dir = dataDir()): DatabaseSync {
  if (db) return db;
  const file = path.join(dir, 'deerdash2.sqlite');
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      kind TEXT NOT NULL,
      google_sub TEXT UNIQUE,
      session_token TEXT NOT NULL UNIQUE,
      xp INTEGER NOT NULL DEFAULT 0,
      hp REAL NOT NULL DEFAULT 100,
      max_hp REAL NOT NULL DEFAULT 100,
      x REAL NOT NULL DEFAULT 0,
      y REAL NOT NULL DEFAULT 0,
      z REAL NOT NULL DEFAULT 0,
      skills_json TEXT NOT NULL DEFAULT '{}',
      inventory_json TEXT NOT NULL DEFAULT '[]',
      team_id TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  return db;
}

export function closeDb(): void {
  if (!db) return;
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }
  db.close();
  db = null;
}

export function getDb(): DatabaseSync {
  if (!db) return openDb();
  return db;
}

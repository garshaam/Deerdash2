import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function dataDir(): string {
  const dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'deerdash2-data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function repoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/server -> repo root; src/server -> repo root
  if (here.endsWith(`${path.sep}dist${path.sep}server`) || here.endsWith('/dist/server')) {
    return path.resolve(here, '../..');
  }
  return path.resolve(here, '../..');
}

export function mapsDir(): string {
  return path.join(repoRoot(), 'maps');
}

export function clientDir(): string {
  const root = repoRoot();
  const built = path.join(root, 'dist', 'client');
  if (fs.existsSync(path.join(built, 'index.html'))) return built;
  return path.join(root, 'public');
}

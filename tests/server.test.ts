import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createGameServer, type GameServer } from '../src/server/index.ts';

describe('health and websocket server', () => {
  let game: GameServer;
  let port: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-srv-'));

  beforeAll(async () => {
    process.env.DATA_DIR = dir;
    process.env.HOST = '127.0.0.1';
    game = createGameServer();
    await new Promise<void>((resolve) => game.server.listen(0, '127.0.0.1', () => resolve()));
    const addr = game.server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    port = addr.port;
  });

  afterAll(async () => {
    await game.close();
  });

  it('returns HTTP 200 ok from /health', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('does not publish the real-to-fake business name map', async () => {
    const config = await fetch(`http://127.0.0.1:${port}/maps/configs/mequon-madness.json`);
    expect(config.status).toBe(404);
    const leaked = await config.text();
    expect(leaked).not.toMatch(/Piggly Wiggly|Kwik Trip|Walmart/);

    const manifest = await fetch(`http://127.0.0.1:${port}/maps/mequon-madness/manifest.json`);
    expect(manifest.status).toBe(200);
    const manifestText = await manifest.text();
    expect(manifestText).not.toMatch(/Piggly Wiggly|Kwik Trip|Walmart/);
  });

  it('accepts a guest websocket hello and spawn flow', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const messages: unknown[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    ws.send(JSON.stringify({ type: 'hello', name: 'Tester' }));
    await new Promise((r) => setTimeout(r, 1000));
    const welcome = messages.find((m) => (m as { type: string }).type === 'welcome') as { token: string };
    expect(welcome?.token).toBeTruthy();
    ws.send(JSON.stringify({ type: 'spawn', spawnId: 'cowy-mooey' }));
    await new Promise((r) => setTimeout(r, 250));
    const snap = messages.find((m) => (m as { type: string }).type === 'snapshot') as { you: { x: number } };
    expect(snap).toBeTruthy();
    ws.close();
  });
});

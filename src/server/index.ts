import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { TICK_HZ } from '../shared/constants.js';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';
import { createGuest, findByToken, googleEnabled } from './accounts.js';
import { closeDb, openDb } from './db.js';
import { googleUpgradePayload, handleAuthConfig, handleGoogleIdToken, readCookie } from './googleAuth.js';
import { clientDir, dataDir, mapsDir } from './paths.js';
import { World } from './world.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 9003;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
};

type Client = { ws: WebSocket; playerId: string | null; token: string | null };

export type GameServer = {
  server: http.Server;
  world: World;
  close: () => Promise<void>;
};

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function safeJoin(root: string, reqPath: string): string | null {
  const decoded = decodeURIComponent(reqPath.split('?')[0]);
  const resolved = path.normalize(path.join(root, decoded));
  if (!resolved.startsWith(root)) return null;
  return resolved;
}

function serveFile(res: http.ServerResponse, file: string): boolean {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
  return true;
}

export function createGameServer(): GameServer {
  openDb(dataDir());
  const world = new World();
  const clients = new Set<Client>();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }
    if (req.method === 'GET' && (url.pathname === '/api/config' || url.pathname === '/api/auth/config')) {
      if (url.pathname === '/api/auth/config') {
        handleAuthConfig(req, res);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ googleEnabled: googleEnabled(), googleClientId: process.env.GOOGLE_CLIENT_ID || null, mapId: world.map.manifest.id }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/google') {
      handleGoogleIdToken(req, res, (account) => world.applyAccountIdentity(account)).catch(() => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Google sign-in failed' }));
      });
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/maps/')) {
      const rel = url.pathname.slice('/maps/'.length);
      if (rel === 'configs' || rel.startsWith('configs/')) {
        res.writeHead(404).end('Not found');
        return;
      }
      const file = safeJoin(mapsDir(), rel);
      const configsRoot = path.join(mapsDir(), 'configs');
      if (file && (file === configsRoot || file.startsWith(configsRoot + path.sep))) {
        res.writeHead(404).end('Not found');
        return;
      }
      if (file && serveFile(res, file)) return;
      res.writeHead(404).end('Not found');
      return;
    }
    const root = clientDir();
    const rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = safeJoin(root, rel);
    if (file && serveFile(res, file)) return;
    const index = path.join(root, 'index.html');
    if (serveFile(res, index)) return;
    res.writeHead(404).end('Not found');
  });

  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws, req) => {
    const client: Client = { ws, playerId: null, token: readCookie(req, 'deerdash2_session') };
    clients.add(client);
    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        send(ws, { type: 'error', message: 'Bad message' });
        return;
      }
      handleMessage(client, msg);
    });
    ws.on('close', () => {
      if (client.playerId) world.removePlayer(client.playerId, true);
      clients.delete(client);
    });
  });

  function handleMessage(client: Client, msg: ClientMessage): void {
    if (msg.type === 'hello') {
      let account = msg.token ? findByToken(msg.token) : client.token ? findByToken(client.token) : null;
      if (!account) account = createGuest(msg.name || 'Guest Deer');
      if (client.playerId) world.removePlayer(client.playerId, false);
      const added = world.addPlayer(account);
      if ('error' in added) {
        send(client.ws, { type: 'error', message: added.error });
        return;
      }
      client.playerId = added.id;
      client.token = account.sessionToken;
      send(client.ws, {
        type: 'welcome',
        playerId: added.id,
        token: account.sessionToken,
        name: account.displayName,
        kind: account.kind,
        googleEnabled: googleEnabled(),
        mapId: world.map.manifest.id,
        needsSpawn: true,
      });
      send(client.ws, world.needSpawnMessage(added.id));
      return;
    }
    if (!client.playerId) return;
    const id = client.playerId;
    if (msg.type === 'input') world.setInput(id, msg);
    else if (msg.type === 'spawn') {
      world.spawnPlayer(id, msg.spawnId, msg.teammateId);
    } else if (msg.type === 'hotbar') world.setHotbar(id, msg.slot - 1);
    else if (msg.type === 'interact') world.interact(id);
    else if (msg.type === 'skill') world.allocSkill(id, msg.skill);
    else if (msg.type === 'respec') world.respec(id);
    else if (msg.type === 'teamCreate') world.createTeam(id, msg.name);
    else if (msg.type === 'teamJoin') world.joinTeam(id, msg.teamId);
    else if (msg.type === 'teamApprove') world.approveJoin(id, msg.playerId);
    else if (msg.type === 'teamDecline') world.declineJoin(id, msg.playerId);
    else if (msg.type === 'teamLeave') world.leaveTeam(id);
    else if (msg.type === 'chat') world.chatMessage(id, msg.text);
    else if (msg.type === 'upgradeGoogle') {
      send(client.ws, { type: 'googleUpgrade', ...googleUpgradePayload() });
    }
  }

  const tickTimer = setInterval(() => {
    world.step();
    for (const c of clients) {
      if (!c.playerId) continue;
      const snap = world.snapshotFor(c.playerId);
      if (snap) send(c.ws, snap);
    }
  }, 1000 / TICK_HZ);

  async function close(): Promise<void> {
    clearInterval(tickTimer);
    world.persistAll();
    for (const c of clients) {
      try {
        c.ws.close();
      } catch {
        // ignore
      }
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }

  return { server, world, close };
}

export function startGameServer(): GameServer {
  const game = createGameServer();
  game.server.listen(PORT, HOST, () => {
    console.log(`Deerdash2 listening on http://${HOST}:${PORT}`);
  });
  const shutdown = () => {
    const t = setTimeout(() => process.exit(1), 9000);
    game.close().then(() => {
      clearTimeout(t);
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return game;
}

const isMain = process.argv[1] && /server\/index\.(js|ts)$/.test(process.argv[1].replaceAll('\\', '/'));
if (isMain) startGameServer();

import { createSign, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createGuest, findById, findByToken, googleEnabled, upgradeToGoogle } from '../src/server/accounts.ts';
import { closeDb, openDb } from '../src/server/db.ts';
import { assertGoogleClaims, resetGoogleJwksCache, verifyGoogleIdToken } from '../src/server/googleAuth.ts';
import { createGameServer, type GameServer } from '../src/server/index.ts';
import { World } from '../src/server/world.ts';

const CLIENT_ID = 'gis-client.apps.googleusercontent.com';

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function makeGoogleJwt(claims: Record<string, unknown>, privateKey: string, kid = 'test-kid'): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const payload = b64url(JSON.stringify(claims));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(privateKey).toString('base64url')}`;
}

describe('Google Identity Services auth', () => {
  it('enables Google when only GOOGLE_CLIENT_ID is set', () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(googleEnabled()).toBe(true);
    delete process.env.GOOGLE_CLIENT_ID;
    expect(googleEnabled()).toBe(false);
    if (prevId) process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret) process.env.GOOGLE_CLIENT_SECRET = prevSecret;
  });

  it('rejects ID tokens with the wrong audience, issuer, or expiry', () => {
    const now = 1_800_000_000;
    expect(() =>
      assertGoogleClaims(
        { aud: 'other-client', iss: 'https://accounts.google.com', exp: now + 60, sub: 'abc' },
        'test-client',
        now,
      ),
    ).toThrow(/audience/i);
    expect(() =>
      assertGoogleClaims(
        { aud: 'test-client', iss: 'https://evil.example', exp: now + 60, sub: 'abc' },
        'test-client',
        now,
      ),
    ).toThrow(/issuer/i);
    expect(() =>
      assertGoogleClaims(
        { aud: 'test-client', iss: 'https://accounts.google.com', exp: now - 5, sub: 'abc' },
        'test-client',
        now,
      ),
    ).toThrow(/expir/i);
    expect(
      assertGoogleClaims(
        { aud: 'test-client', iss: 'accounts.google.com', exp: now + 60, sub: 'abc', name: 'Deer' },
        'test-client',
        now,
      ).sub,
    ).toBe('abc');
  });

  it('accepts tokeninfo claims when exp arrives as a string', () => {
    const now = 1_800_000_000;
    expect(
      assertGoogleClaims(
        { aud: 'test-client', iss: 'https://accounts.google.com', exp: String(now + 90) as unknown as number, sub: 'xyz' },
        'test-client',
        now,
      ).sub,
    ).toBe('xyz');
  });
});

describe('Google ID token verification', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGoogleJwksCache();
  });

  it('accepts a token signed by a matching Google JWKS key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/oauth2/v3/certs')) {
          return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'test-kid', kty: 'RSA', alg: 'RS256' }] }), { status: 200 });
        }
        throw new Error(`unexpected fetch ${url}`);
      }),
    );
    const token = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'google-sub-jwks',
        name: 'JWKS Deer',
      },
      pem,
    );
    const claims = await verifyGoogleIdToken(token, CLIENT_ID);
    expect(claims.sub).toBe('google-sub-jwks');
    expect(claims.name).toBe('JWKS Deer');
  });

  it('rejects a token whose signature does not match Google JWKS', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/oauth2/v3/certs')) {
          return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'test-kid', kty: 'RSA', alg: 'RS256' }] }), { status: 200 });
        }
        if (String(url).includes('tokeninfo')) {
          return new Response('invalid', { status: 400 });
        }
        throw new Error(`unexpected fetch ${url}`);
      }),
    );
    const token = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'forged',
      },
      other.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    );
    await expect(verifyGoogleIdToken(token, CLIENT_ID)).rejects.toThrow(/signature|tokeninfo|rejected/i);
  });
});

describe('guest upgrade persistence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-gis-persist-'));

  afterEach(() => {
    closeDb();
  });

  it('keeps the Google identity after the live player is persisted', () => {
    process.env.DATA_DIR = dir;
    openDb(dir);
    const guest = createGuest('Guest Deer');
    const world = new World();
    const added = world.addPlayer(guest);
    if ('error' in added) throw new Error(added.error);
    const upgraded = upgradeToGoogle(guest.id, 'persist-sub', 'Google Deer');
    world.applyAccountIdentity(upgraded);
    world.persist(added);
    const saved = findById(guest.id);
    expect(saved?.kind).toBe('google');
    expect(saved?.googleSub).toBe('persist-sub');
    expect(saved?.displayName).toBe('Google Deer');
    expect(saved?.id).toBe(guest.id);
  });
});

describe('Google auth HTTP endpoints', () => {
  let game: GameServer;
  let port: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-gis-'));
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  beforeAll(async () => {
    process.env.DATA_DIR = dir;
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
    game = createGameServer();
    await new Promise<void>((resolve) => game.server.listen(0, '127.0.0.1', () => resolve()));
    const addr = game.server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    port = addr.port;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await game.close();
    if (prevId) process.env.GOOGLE_CLIENT_ID = prevId;
    else delete process.env.GOOGLE_CLIENT_ID;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGoogleJwksCache();
  });

  function stubJwks(): void {
    resetGoogleJwksCache();
    const originalFetch = globalThis.fetch.bind(globalThis);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/oauth2/v3/certs')) {
          return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'test-kid', kty: 'RSA', alg: 'RS256' }] }), { status: 200 });
        }
        return originalFetch(input, init);
      }),
    );
  }

  it('exposes googleClientId from GET /api/auth/config', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/config`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { googleClientId: string | null; googleEnabled: boolean };
    expect(body.googleEnabled).toBe(true);
    expect(body.googleClientId).toBe(CLIENT_ID);
  });

  it('rejects POST /api/auth/google without a valid ID token', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'not-a-token' }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  async function issueNonce(): Promise<string> {
    const cfg = await fetch(`http://127.0.0.1:${port}/api/auth/config`);
    const body = (await cfg.json()) as { nonce?: string };
    expect(body.nonce).toBeTruthy();
    return body.nonce!;
  }

  it('upgrades the active guest in place and sets an HTTP-only session cookie', async () => {
    stubJwks();
    const guest = createGuest('Popup Guest');
    const nonce = await issueNonce();
    const idToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'popup-sub-1',
        name: 'Popup Deer',
        nonce,
      },
      pem,
    );
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, sessionToken: guest.sessionToken, nonce }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') || '';
    expect(cookie).toMatch(/deerdash2_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    const body = (await res.json()) as { token: string; playerId: string; kind: string; name: string };
    expect(body.playerId).toBe(guest.id);
    expect(body.kind).toBe('google');
    expect(body.name).toBe('Popup Deer');
    const saved = findByToken(guest.sessionToken);
    expect(saved?.kind).toBe('google');
    expect(saved?.googleSub).toBe('popup-sub-1');
  });

  it('keeps the websocket session alive after a mid-session Google upgrade', async () => {
    stubJwks();
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const messages: { type: string; token?: string; playerId?: string; name?: string }[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    ws.send(JSON.stringify({ type: 'hello', name: 'Live Guest' }));
    await new Promise((r) => setTimeout(r, 1000));
    const welcome = messages.find((m) => m.type === 'welcome');
    expect(welcome?.token).toBeTruthy();
    ws.send(JSON.stringify({ type: 'spawn', spawnId: 'cowy-mooey' }));
    await new Promise((r) => setTimeout(r, 200));

    const nonce = await issueNonce();
    const idToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'live-sub-1',
        name: 'Live Google',
        nonce,
      },
      pem,
    );
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, sessionToken: welcome!.token, nonce }),
    });
    expect(res.status).toBe(200);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.send(JSON.stringify({ type: 'chat', text: 'still connected' }));
    await new Promise((r) => setTimeout(r, 250));
    const snap = [...messages].reverse().find((m) => m.type === 'snapshot') as { you?: { name: string } } | undefined;
    expect(snap?.you?.name).toBe('Live Google');
    ws.close();
  });

  it('signs into an existing Google account instead of stealing its identity', async () => {
    stubJwks();
    const firstNonce = await issueNonce();
    const firstToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'shared-google-sub',
        name: 'Saved Google',
        nonce: firstNonce,
      },
      pem,
    );
    const created = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: firstToken, nonce: firstNonce }),
    });
    expect(created.status).toBe(200);
    const saved = (await created.json()) as { playerId: string; token: string };

    const guest = createGuest('Collision Guest');
    const nonce = await issueNonce();
    const idToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'shared-google-sub',
        name: 'Saved Google',
        nonce,
      },
      pem,
    );
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, sessionToken: guest.sessionToken, nonce }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { playerId: string; token: string };
    expect(body.playerId).toBe(saved.playerId);
    expect(findById(saved.playerId)?.googleSub).toBe('shared-google-sub');
    expect(findById(guest.id)?.googleSub).toBeNull();
    expect(findById(guest.id)?.kind).toBe('guest');
  });

  it('rejects a Google ID token whose nonce does not match the issued nonce', async () => {
    stubJwks();
    const nonce = await issueNonce();
    const idToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'nonce-sub',
        nonce: 'wrong-nonce',
      },
      pem,
    );
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, nonce }),
    });
    expect(res.status).toBe(401);
  });

  it('sets the Secure cookie flag when the request is HTTPS', async () => {
    stubJwks();
    const nonce = await issueNonce();
    const idToken = makeGoogleJwt(
      {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'secure-sub',
        name: 'Secure Deer',
        nonce,
      },
      pem,
    );
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({ idToken, nonce }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie') || '').toMatch(/Secure/i);
  });
});

describe('guest-only mode without GOOGLE_CLIENT_ID', () => {
  let game: GameServer;
  let port: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deerdash2-gis-guest-'));
  const prevId = process.env.GOOGLE_CLIENT_ID;

  beforeAll(async () => {
    process.env.DATA_DIR = dir;
    delete process.env.GOOGLE_CLIENT_ID;
    game = createGameServer();
    await new Promise<void>((resolve) => game.server.listen(0, '127.0.0.1', () => resolve()));
    const addr = game.server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    port = addr.port;
  });

  afterAll(async () => {
    await game.close();
    if (prevId) process.env.GOOGLE_CLIENT_ID = prevId;
  });

  it('reports Google as disabled and still lets guests play', async () => {
    const cfg = await fetch(`http://127.0.0.1:${port}/api/auth/config`);
    expect(cfg.status).toBe(200);
    const body = (await cfg.json()) as { googleEnabled: boolean; googleClientId: string | null };
    expect(body.googleEnabled).toBe(false);
    expect(body.googleClientId).toBeNull();

    const denied = await fetch(`http://127.0.0.1:${port}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'anything' }),
    });
    expect(denied.status).toBe(400);

    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const messages: { type: string; token?: string; googleEnabled?: boolean }[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    ws.send(JSON.stringify({ type: 'hello', name: 'Guest Only' }));
    await new Promise((r) => setTimeout(r, 1000));
    const welcome = messages.find((m) => m.type === 'welcome');
    expect(welcome?.token).toBeTruthy();
    expect(welcome?.googleEnabled).toBe(false);
    ws.close();
  });
});

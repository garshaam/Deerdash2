import { createPublicKey, createVerify } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  createGoogleAccount,
  findByGoogleSub,
  findByToken,
  googleClientId,
  googleEnabled,
  upgradeToGoogle,
  type Account,
} from './accounts.js';

export type GoogleClaims = {
  aud?: string;
  iss?: string;
  exp?: number;
  sub?: string;
  name?: string;
  email?: string;
};

type Jwk = { kid?: string; kty: string; n: string; e: string; alg?: string };

const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export function assertGoogleClaims(payload: GoogleClaims, clientId: string, now = Math.floor(Date.now() / 1000)): GoogleClaims & { sub: string } {
  const exp = Number(payload.exp);
  if (payload.aud !== clientId) throw new Error('Google ID token audience mismatch');
  if (!payload.iss || !GOOGLE_ISSUERS.has(payload.iss)) throw new Error('Google ID token issuer mismatch');
  if (!Number.isFinite(exp) || exp <= now) throw new Error('Google ID token expired');
  if (!payload.sub) throw new Error('Google ID token missing subject');
  return { ...payload, exp, sub: payload.sub };
}

function b64urlJson<T>(part: string): T {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as T;
}

let jwksCache: { keys: Jwk[]; expiresAt: number } | null = null;

export function resetGoogleJwksCache(): void {
  jwksCache = null;
}

async function fetchJwks(): Promise<Jwk[]> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) throw new Error('Could not load Google JWKS');
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = body.keys || [];
  jwksCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

async function verifyWithTokenInfo(idToken: string, clientId: string): Promise<GoogleClaims & { sub: string }> {
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) throw new Error('Google tokeninfo rejected the ID token');
  return assertGoogleClaims((await res.json()) as GoogleClaims, clientId);
}

export async function verifyGoogleIdToken(idToken: string, clientId = googleClientId()): Promise<GoogleClaims & { sub: string }> {
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google ID token');
  const header = b64urlJson<{ kid?: string; alg?: string }>(parts[0]);
  const payload = b64urlJson<GoogleClaims>(parts[1]);
  if (header.alg && header.alg !== 'RS256') throw new Error('Google ID token algorithm mismatch');
  try {
    const keys = await fetchJwks();
    const jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    if (!jwk) throw new Error('No matching Google JWKS key');
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    if (!verifier.verify(key, Buffer.from(parts[2], 'base64url'))) {
      throw new Error('Google ID token signature mismatch');
    }
    return assertGoogleClaims(payload, clientId);
  } catch (err) {
    if (err instanceof Error && /audience|issuer|expired|subject|algorithm/i.test(err.message)) throw err;
    return verifyWithTokenInfo(idToken, clientId);
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function readCookie(req: IncomingMessage, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function sessionCookie(token: string): string {
  return `deerdash2_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax`;
}

function sendJson(res: ServerResponse, status: number, body: unknown, cookie?: string): void {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie) headers['Set-Cookie'] = cookie;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

export function handleAuthConfig(_req: IncomingMessage, res: ServerResponse): void {
  sendJson(res, 200, {
    googleEnabled: googleEnabled(),
    googleClientId: googleClientId(),
  });
}

export async function handleGoogleIdToken(
  req: IncomingMessage,
  res: ServerResponse,
  onLinked?: (account: Account) => void,
): Promise<void> {
  if (!googleEnabled()) {
    sendJson(res, 400, { error: 'Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest accounts work now.' });
    return;
  }
  let parsed: { idToken?: string; sessionToken?: string };
  try {
    parsed = JSON.parse(await readBody(req)) as { idToken?: string; sessionToken?: string };
  } catch {
    sendJson(res, 400, { error: 'Bad JSON' });
    return;
  }
  if (!parsed.idToken) {
    sendJson(res, 400, { error: 'Missing idToken' });
    return;
  }
  try {
    const claims = await verifyGoogleIdToken(parsed.idToken);
    const session = parsed.sessionToken || readCookie(req, 'deerdash2_session') || '';
    const current = session ? findByToken(session) : null;
    let account: Account;
    if (current) {
      account = upgradeToGoogle(current.id, claims.sub, claims.name);
    } else {
      account = findByGoogleSub(claims.sub) || createGoogleAccount(claims.sub, claims.name);
    }
    onLinked?.(account);
    sendJson(
      res,
      200,
      { token: account.sessionToken, name: account.displayName, kind: account.kind, playerId: account.id },
      sessionCookie(account.sessionToken),
    );
  } catch (err) {
    sendJson(res, 401, { error: err instanceof Error ? err.message : 'Google sign-in failed' });
  }
}

export function googleUpgradePayload(): { url: string | null; message: string } {
  return {
    url: null,
    message: googleEnabled()
      ? 'Use Login with Google to keep this character.'
      : 'Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest play is fully available.',
  };
}

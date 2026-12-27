import type { IncomingMessage, ServerResponse } from 'node:http';
import { findByToken, googleEnabled, upgradeToGoogle } from './accounts.js';

function redirectUri(req: IncomingMessage): string {
  const host = req.headers.host || '127.0.0.1';
  const proto = (req.headers['x-forwarded-proto'] as string) || 'http';
  return `${proto}://${host}/auth/google/callback`;
}

export function handleGoogleStart(req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (!googleEnabled()) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<p>Google sign-in activates once <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> are configured. Guest accounts work without them.</p>',
    );
    return;
  }
  const session = url.searchParams.get('token') || '';
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: 'openid profile email',
    state: session,
    prompt: 'select_account',
  });
  res.writeHead(302, { Location: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  res.end();
}

export async function handleGoogleCallback(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (!googleEnabled()) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Google OAuth is not configured');
    return;
  }
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state') || '';
  if (!code) {
    res.writeHead(400).end('Missing code');
    return;
  }
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!,
    client_secret: process.env.GOOGLE_CLIENT_SECRET!,
    redirect_uri: redirectUri(req),
    grant_type: 'authorization_code',
  });
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!tokenRes.ok) {
    res.writeHead(502).end('Google token exchange failed');
    return;
  }
  const tokens = (await tokenRes.json()) as { access_token?: string; id_token?: string };
  const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const info = (await infoRes.json()) as { sub?: string; name?: string };
  const account = findByToken(state);
  if (!account || !info.sub) {
    res.writeHead(400).end('Could not upgrade session');
    return;
  }
  upgradeToGoogle(account.id, info.sub, info.name);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<p>Google account linked. You can close this window and keep playing.</p><script>window.close()</script>');
}

export function googleUpgradePayload(sessionToken: string): { url: string | null; message: string } {
  if (!googleEnabled()) {
    return {
      url: null,
      message: 'Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest play is fully available.',
    };
  }
  return { url: `/auth/google?token=${encodeURIComponent(sessionToken)}`, message: 'Continue with Google to keep this character.' };
}

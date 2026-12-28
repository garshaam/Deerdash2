type GisCredential = { credential?: string };
type GisApi = {
  accounts: {
    id: {
      initialize: (opts: {
        client_id: string;
        callback: (resp: GisCredential) => void;
        ux_mode?: 'popup' | 'redirect';
        auto_select?: boolean;
        nonce?: string;
      }) => void;
      renderButton: (parent: HTMLElement, opts: Record<string, unknown>) => void;
      prompt: () => void;
    };
  };
};

declare global {
  interface Window {
    google?: GisApi;
  }
}

let gisReady: Promise<void> | null = null;
let credentialHandler: ((idToken: string) => void) | null = null;

export function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisReady) return gisReady;
  gisReady = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisReady = null;
      reject(new Error('Could not load Google Identity Services'));
    };
    document.head.appendChild(script);
  });
  return gisReady;
}

export async function prepareGoogleSignIn(clientId: string, onToken: (idToken: string) => void, nonce?: string): Promise<void> {
  await loadGis();
  if (!window.google?.accounts?.id) throw new Error('Google Identity Services is unavailable');
  credentialHandler = onToken;
  window.google.accounts.id.initialize({
    client_id: clientId,
    ux_mode: 'popup',
    auto_select: false,
    nonce,
    callback: (resp) => {
      if (resp.credential) credentialHandler?.(resp.credential);
    },
  });
}

export function mountGoogleButton(parent: HTMLElement, width = 220): void {
  if (!window.google?.accounts?.id) throw new Error('Google Identity Services is unavailable');
  parent.innerHTML = '';
  window.google.accounts.id.renderButton(parent, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    width,
  });
}

export async function postGoogleIdToken(
  idToken: string,
  sessionToken?: string,
  nonce?: string,
): Promise<{ token: string; name: string; kind: string; playerId: string }> {
  const res = await fetch('/api/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ idToken, sessionToken, nonce }),
  });
  const body = (await res.json()) as { token?: string; name?: string; kind?: string; playerId?: string; error?: string };
  if (!res.ok || !body.token || !body.playerId) throw new Error(body.error || 'Google sign-in failed');
  return { token: body.token, name: body.name || 'Google Deer', kind: body.kind || 'google', playerId: body.playerId };
}

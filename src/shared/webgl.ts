export type WebGLAttempt = {
  context: 'webgl2' | 'webgl';
  antialias: boolean;
  powerPreference: 'default' | 'high-performance' | 'low-power';
  failIfMajorPerformanceCaveat: boolean;
};

export const WEBGL_ATTEMPTS: WebGLAttempt[] = [
  {
    context: 'webgl2',
    antialias: true,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
  },
  {
    context: 'webgl2',
    antialias: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
  },
  {
    context: 'webgl',
    antialias: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
  },
];

export type FallbackResult<T> =
  | { ok: true; value: T; attempt: WebGLAttempt }
  | { ok: false; error: unknown };

export function createWithFallback<T>(
  attempts: WebGLAttempt[],
  create: (attempt: WebGLAttempt) => T,
): FallbackResult<T> {
  let lastError: unknown = new Error('Error creating WebGL context.');
  for (const attempt of attempts) {
    try {
      return { ok: true, value: create(attempt), attempt };
    } catch (error) {
      lastError = error;
    }
  }
  return { ok: false, error: lastError };
}

export function webglUnavailableMessage(): { title: string; body: string; retryLabel: string } {
  return {
    title: 'WebGL is unavailable',
    body: 'This browser could not start WebGL, so the 3D game cannot load. Restart the browser, end a stuck GPU process, or enable graphics acceleration, then retry.',
    retryLabel: 'Retry',
  };
}

export function webglNotice(state: 'lost' | 'ready'): string | null {
  if (state === 'lost') return 'Graphics were interrupted. Waiting for the GPU to recover…';
  return null;
}

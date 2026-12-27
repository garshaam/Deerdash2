import { describe, expect, it } from 'vitest';
import {
  WEBGL_ATTEMPTS,
  createWithFallback,
  webglNotice,
  webglUnavailableMessage,
} from '../src/shared/webgl.ts';

describe('resilient WebGL startup', () => {
  it('tries normal WebGL2 first, then lighter settings, then WebGL1', () => {
    expect(WEBGL_ATTEMPTS).toEqual([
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
    ]);
  });

  it('falls back to lighter settings when the first renderer attempt fails', () => {
    const seen: string[] = [];
    const result = createWithFallback(WEBGL_ATTEMPTS, (attempt) => {
      seen.push(`${attempt.context}:${attempt.antialias}`);
      if (attempt.antialias) throw new Error('antialias context failed');
      return { id: 'lighter' };
    });
    expect(result).toEqual({ ok: true, value: { id: 'lighter' }, attempt: WEBGL_ATTEMPTS[1] });
    expect(seen).toEqual(['webgl2:true', 'webgl2:false']);
  });

  it('tries WebGL1 after WebGL2 attempts fail', () => {
    const seen: string[] = [];
    const result = createWithFallback(WEBGL_ATTEMPTS, (attempt) => {
      seen.push(attempt.context);
      if (attempt.context === 'webgl2') throw new Error('WebGL2 unavailable');
      return { id: 'webgl1' };
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual({ id: 'webgl1' });
    expect(seen).toEqual(['webgl2', 'webgl2', 'webgl']);
  });

  it('catches a total WebGL failure instead of throwing', () => {
    const result = createWithFallback(WEBGL_ATTEMPTS, () => {
      throw new Error('Error creating WebGL context.');
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(String(result.error)).toContain('WebGL context');
  });

  it('tells the player WebGL is unavailable and how to recover', () => {
    const copy = webglUnavailableMessage();
    expect(copy.title.toLowerCase()).toContain('webgl');
    expect(copy.body.toLowerCase()).toMatch(/restart/);
    expect(copy.body.toLowerCase()).toMatch(/gpu/);
    expect(copy.body.toLowerCase()).toMatch(/acceleration|graphics/);
    expect(copy.retryLabel).toBe('Retry');
  });

  it('shows a recovery notice while the GPU context is lost', () => {
    expect(webglNotice('lost')?.toLowerCase()).toMatch(/recover|interrupt|reset/);
    expect(webglNotice('ready')).toBeNull();
  });
});

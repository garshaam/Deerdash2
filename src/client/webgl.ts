import * as THREE from 'three';
import { WEBGL_ATTEMPTS, createWithFallback, type FallbackResult, type WebGLAttempt } from '../shared/webgl.js';

function contextAttributes(attempt: WebGLAttempt): WebGLContextAttributes {
  return {
    antialias: attempt.antialias,
    powerPreference: attempt.powerPreference,
    failIfMajorPerformanceCaveat: attempt.failIfMajorPerformanceCaveat,
  };
}

function createRendererForAttempt(attempt: WebGLAttempt): THREE.WebGLRenderer {
  if (attempt.context === 'webgl2') {
    return new THREE.WebGLRenderer({
      antialias: attempt.antialias,
      powerPreference: attempt.powerPreference,
      failIfMajorPerformanceCaveat: attempt.failIfMajorPerformanceCaveat,
    });
  }

  const canvas = document.createElement('canvas');
  const attrs = contextAttributes(attempt);
  const context = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
  if (!context) throw new Error('Error creating WebGL context.');
  return new THREE.WebGLRenderer({
    canvas,
    context: context as WebGLRenderingContext,
    antialias: attempt.antialias,
    powerPreference: attempt.powerPreference,
    failIfMajorPerformanceCaveat: attempt.failIfMajorPerformanceCaveat,
  });
}

export function createGameRenderer(): FallbackResult<THREE.WebGLRenderer> {
  return createWithFallback(WEBGL_ATTEMPTS, createRendererForAttempt);
}

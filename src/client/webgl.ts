import * as THREE from 'three';
import { WEBGL_ATTEMPTS, createWithFallback, type FallbackResult, type WebGLAttempt } from '../shared/webgl.js';

function createRendererForAttempt(attempt: WebGLAttempt): THREE.WebGLRenderer {
  return new THREE.WebGLRenderer({
    antialias: attempt.antialias,
    powerPreference: attempt.powerPreference,
    failIfMajorPerformanceCaveat: attempt.failIfMajorPerformanceCaveat,
  });
}

export function createGameRenderer(): FallbackResult<THREE.WebGLRenderer> {
  return createWithFallback(WEBGL_ATTEMPTS, createRendererForAttempt);
}

import * as THREE from 'three';
import { makeTexturePixels, type TextureKind } from '../shared/textures.js';

const cache = new Map<string, THREE.DataTexture>();

export function terrainTexture(kind: TextureKind, size = 16): THREE.DataTexture {
  const key = `${kind}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = makeTexturePixels(kind, size);
  const tex = new THREE.DataTexture(raw.pixels, raw.size, raw.size, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  tex.repeat.set(1, 1);
  cache.set(key, tex);
  return tex;
}

export function texturedLambert(kind: TextureKind, extras?: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    map: terrainTexture(kind),
    ...extras,
  });
}

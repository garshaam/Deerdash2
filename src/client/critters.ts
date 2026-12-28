import * as THREE from 'three';
import { critterCanSpawn, pickCritterKind, type CritterCover, type CritterKind } from '../shared/critters.js';
import { pointInWater } from '../shared/water.js';
import type { MapChunk } from '../shared/types.js';

type Critter = {
  kind: CritterKind;
  mesh: THREE.Group;
  x: number;
  z: number;
  tx: number;
  tz: number;
  wait: number;
};

function critterMesh(kind: CritterKind): THREE.Group {
  const g = new THREE.Group();
  const color = kind === 'squirrel' ? 0x8a5a32 : kind === 'rabbit' ? 0xcbb89a : kind === 'chipmunk' ? 0xb07a3a : 0xe8eef2;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.42), new THREE.MeshLambertMaterial({ color }));
  body.position.y = 0.16;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.16), new THREE.MeshLambertMaterial({ color }));
  head.position.set(0, 0.24, 0.22);
  g.add(body, head);
  if (kind === 'squirrel' || kind === 'chipmunk') {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.08), new THREE.MeshLambertMaterial({ color }));
    tail.position.set(0, 0.32, -0.22);
    g.add(tail);
  }
  if (kind === 'rabbit') {
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.04), new THREE.MeshLambertMaterial({ color }));
    const earR = earL.clone();
    earL.position.set(-0.05, 0.4, 0.2);
    earR.position.set(0.05, 0.4, 0.2);
    g.add(earL, earR);
  }
  if (kind === 'gull') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.16), new THREE.MeshLambertMaterial({ color: 0xdde4ea }));
    wing.position.y = 0.2;
    g.add(wing);
  }
  g.userData.noMerge = true;
  return g;
}

function coverAt(chunk: MapChunk, x: number, z: number): CritterCover {
  if (pointInWater(x, z, chunk.water)) return 'water';
  for (const f of chunk.landcover || []) {
    if (f.kind === 'woods' || f.kind === 'grass' || f.kind === 'parking' || f.kind === 'beach' || f.kind === 'shore') {
      if (pointInPoly(x, z, f.pts)) return f.kind === 'beach' || f.kind === 'shore' ? 'shore' : f.kind;
    }
  }
  for (const road of chunk.roads) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      const d = distToSeg(x, z, road.pts[i], road.pts[i + 1]);
      if (d < road.width * 0.7 + 6) return 'road';
    }
  }
  return 'grass';
}

function pointInPoly(x: number, z: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const zi = pts[i][1];
    const zj = pts[j][1];
    const intersect = zi > z !== zj > z && x < ((pts[j][0] - pts[i][0]) * (z - zi)) / (zj - zi + 1e-12) + pts[i][0];
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSeg(x: number, z: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1e-9;
  let t = ((x - a[0]) * dx + (z - a[1]) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
}

export class CritterField {
  private scene: THREE.Scene;
  private critters: Critter[] = [];
  private lastSpawn = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  update(x: number, z: number, chunks: MapChunk[], groundAt: (x: number, z: number) => number, dt: number): void {
    const now = performance.now();
    if (now - this.lastSpawn > 700 && this.critters.length < 18 && chunks.length) {
      this.lastSpawn = now;
      this.trySpawn(x, z, chunks, groundAt);
    }
    for (const c of this.critters) {
      c.wait -= dt;
      const dx = c.tx - c.x;
      const dz = c.tz - c.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.2 || c.wait <= 0) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 2 + Math.random() * 7;
        c.tx = c.x + Math.cos(ang) * rad;
        c.tz = c.z + Math.sin(ang) * rad;
        c.wait = 0.4 + Math.random() * 1.1;
      } else {
        const speed = c.kind === 'gull' ? 7 : 9;
        c.x += (dx / dist) * speed * dt;
        c.z += (dz / dist) * speed * dt;
        c.mesh.rotation.y = Math.atan2(dx, dz);
      }
      const hop = c.kind === 'gull' ? 0.35 + Math.abs(Math.sin(now / 90)) * 0.25 : Math.abs(Math.sin(now / 70)) * 0.12;
      c.mesh.position.set(c.x, groundAt(c.x, c.z) + hop, c.z);
    }
    this.critters = this.critters.filter((c) => {
      if (Math.hypot(c.x - x, c.z - z) < 90) return true;
      this.scene.remove(c.mesh);
      return false;
    });
  }

  private trySpawn(px: number, pz: number, chunks: MapChunk[], groundAt: (x: number, z: number) => number): void {
    const ang = Math.random() * Math.PI * 2;
    const rad = 12 + Math.random() * 28;
    const x = px + Math.cos(ang) * rad;
    const z = pz + Math.sin(ang) * rad;
    const chunk = chunks.find((c) => x >= c.cx * 1024 && x < (c.cx + 1) * 1024 && z >= c.cz * 1024 && z < (c.cz + 1) * 1024) || chunks[0];
    const cover = coverAt(chunk, x, z);
    const water = pointInWater(x, z, chunks.flatMap((c) => c.water));
    if (!critterCanSpawn(cover, water)) return;
    const kind = pickCritterKind(cover, Math.random);
    const mesh = critterMesh(kind);
    mesh.position.set(x, groundAt(x, z), z);
    this.scene.add(mesh);
    this.critters.push({ kind, mesh, x, z, tx: x, tz: z, wait: 0.2 });
  }
}

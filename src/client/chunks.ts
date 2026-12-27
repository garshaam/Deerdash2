import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { doorwayEdgeIndex } from '../shared/buildings.js';
import { distToSegment } from '../shared/collision.js';
import { nearbyChunks, diffChunks } from '../shared/chunkStream.js';
import { chunkKey } from '../shared/geo.js';
import type { BuildingFeature, MapChunk, MapManifest } from '../shared/types.js';
import { disposeObject } from './models.js';

type Loaded = { group: THREE.Group; chunk: MapChunk };

export class ChunkStreamer {
  manifest: MapManifest;
  loaded = new Map<string, Loaded>();
  buildings: BuildingFeature[] = [];
  private scene: THREE.Scene;
  private mapId: string;

  constructor(scene: THREE.Scene, manifest: MapManifest, mapId: string) {
    this.scene = scene;
    this.manifest = manifest;
    this.mapId = mapId;
  }

  async update(x: number, z: number): Promise<void> {
    const needed = nearbyChunks(x, z, this.manifest.chunkSize, 2).filter((c) =>
      this.manifest.chunks.some((m) => m.cx === c.cx && m.cz === c.cz),
    );
    const { load, unload } = diffChunks(this.loaded.keys(), needed);
    for (const key of unload) this.unload(key);
    await Promise.all(load.map((c) => this.load(c.cx, c.cz)));
    this.rebuildBuildingIndex();
  }

  private async load(cx: number, cz: number): Promise<void> {
    const key = chunkKey(cx, cz);
    if (this.loaded.has(key)) return;
    const res = await fetch(`/maps/${this.mapId}/chunks/${cx}_${cz}.json`);
    if (!res.ok) return;
    const chunk = (await res.json()) as MapChunk;
    try {
      const group = this.buildGroup(chunk);
      this.scene.add(group);
      this.loaded.set(key, { group, chunk });
    } catch (err) {
      console.error('chunk build failed', key, err);
    }
  }

  private unload(key: string): void {
    const item = this.loaded.get(key);
    if (!item) return;
    this.scene.remove(item.group);
    disposeObject(item.group);
    this.loaded.delete(key);
  }

  private rebuildBuildingIndex(): void {
    const seen = new Set<string>();
    this.buildings = [];
    for (const { chunk } of this.loaded.values()) {
      for (const b of chunk.buildings) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        this.buildings.push(b);
      }
    }
  }

  private buildGroup(chunk: MapChunk): THREE.Group {
    const g = new THREE.Group();
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(this.manifest.chunkSize, this.manifest.chunkSize),
      new THREE.MeshLambertMaterial({ color: 0x6aa84f }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(chunk.cx * this.manifest.chunkSize + this.manifest.chunkSize / 2, 0, chunk.cz * this.manifest.chunkSize + this.manifest.chunkSize / 2);
    g.add(grass);

    for (const road of chunk.roads) {
      g.add(ribbon(road.pts, Math.max(road.width, 7), road.kind === 'motorway' ? 0x2f2f2f : 0x3d3d3d, 0.08));
    }
    for (const water of chunk.water) {
      if (water.closed && water.pts.length >= 3) g.add(polygonMesh(water.pts, 0x2f78b5, 0.03));
      else g.add(ribbon(water.pts, water.kind === 'river' ? 18 : 10, 0x2f78b5, 0.035));
    }
    for (const b of chunk.buildings) {
      g.add(buildingMesh(b));
    }
    addInstancedTrees(g, chunk);
    for (const c of chunk.chests) {
      const chest = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.8), new THREE.MeshLambertMaterial({ color: 0xf07818 }));
      chest.position.set(c.x, 0.4, c.z);
      chest.name = `chest-${c.id}`;
      chest.userData.chestId = c.id;
      chest.userData.noMerge = true;
      g.add(chest);
    }
    mergeStaticMeshes(g);
    return g;
  }
}

function addInstancedTrees(g: THREE.Group, chunk: MapChunk): void {
  if (!chunk.trees.length) return;
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4423 });
  const crownMat = new THREE.MeshLambertMaterial({ color: 0x2f7a38 });
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.24, 1.4, 5), trunkMat, chunk.trees.length);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 2.2, 6), crownMat, chunk.trees.length);
  const dummy = new THREE.Object3D();
  chunk.trees.forEach((t, i) => {
    dummy.scale.setScalar(t.s);
    dummy.position.set(t.x, 0.7 * t.s, t.z);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(t.x, 2.2 * t.s, t.z);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  trunks.frustumCulled = true;
  crowns.frustumCulled = true;
  g.add(trunks, crowns);
}

function mergeStaticMeshes(group: THREE.Group): void {
  const buckets = new Map<string, THREE.Mesh[]>();
  for (const child of [...group.children]) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || mesh.userData.noMerge) continue;
    const mat = mesh.material;
    if (Array.isArray(mat) || (mat as THREE.MeshBasicMaterial).map) continue;
    mesh.updateMatrix();
    const color = (mat as THREE.MeshLambertMaterial).color?.getHex?.() ?? 0;
    const key = `${mat.type}:${color}:${mat.side}`;
    const list = buckets.get(key) || [];
    list.push(mesh);
    buckets.set(key, list);
  }
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) {
      meshes[0]?.geometry.computeBoundingSphere();
      continue;
    }
    const baked = meshes.map((mesh) => {
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrix);
      if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
      if (geo.getAttribute('uv1')) geo.deleteAttribute('uv1');
      return geo;
    });
    const merged = mergeGeometries(baked, false);
    baked.forEach((geo) => geo.dispose());
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const combined = new THREE.Mesh(merged, meshes[0].material);
    combined.frustumCulled = true;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
      if (mesh.material !== meshes[0].material) (mesh.material as THREE.Material).dispose();
    }
    group.add(combined);
  }
}

function ribbon(pts: [number, number][], width: number, color: number, y: number): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    positions.push(pts[i][0] + nx, y, pts[i][1] + nz, pts[i][0] - nx, y, pts[i][1] - nz);
    if (i < pts.length - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
}

function polygonMesh(pts: [number, number][], color: number, y: number): THREE.Mesh {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
  mesh.position.y = y;
  return mesh;
}

function wallBox(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  height: number,
  y0: number,
  thickness: number,
  material: THREE.Material,
): THREE.Mesh | null {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.08) return null;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, height, thickness), material);
  mesh.position.set((ax + bx) / 2, y0 + height / 2, (az + bz) / 2);
  mesh.rotation.y = -Math.atan2(bz - az, bx - ax);
  return mesh;
}

function addEnterableWalls(g: THREE.Group, b: BuildingFeature, material: THREE.Material): void {
  const door = b.doorway;
  const thickness = 0.46;
  const doorEdge = door ? doorwayEdgeIndex(b.pts, door) : -1;
  for (let i = 0; i < b.pts.length - 1; i++) {
    const a = b.pts[i];
    const c = b.pts[i + 1];
    const edgeLen = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    if (door && i === doorEdge) {
      const ux = (c[0] - a[0]) / edgeLen;
      const uz = (c[1] - a[1]) / edgeLen;
      const projected = distToSegment(door.x, door.z, a[0], a[1], c[0], c[1]);
      const half = Math.min(door.width * 0.5, edgeLen * 0.42);
      const leftEnd: [number, number] = [projected.x - ux * half, projected.z - uz * half];
      const rightStart: [number, number] = [projected.x + ux * half, projected.z + uz * half];
      const left = wallBox(a[0], a[1], leftEnd[0], leftEnd[1], b.height, 0, thickness, material);
      const right = wallBox(rightStart[0], rightStart[1], c[0], c[1], b.height, 0, thickness, material);
      if (left) g.add(left);
      if (right) g.add(right);
      const lintelH = Math.max(0.4, b.height - 2.4);
      const lintel = wallBox(leftEnd[0], leftEnd[1], rightStart[0], rightStart[1], lintelH, 2.4, thickness, material);
      if (lintel) g.add(lintel);
    } else {
      const wall = wallBox(a[0], a[1], c[0], c[1], b.height, 0, thickness, material);
      if (wall) g.add(wall);
    }
  }
}

function buildingMesh(b: BuildingFeature): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape(b.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const color = b.grocery ? 0xd9c27a : b.hotspot ? 0xc47a5a : b.enterable ? 0xcfc3a4 : 0xb7aa90;
  const wallMat = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  if (b.enterable && b.doorway) {
    addEnterableWalls(g, b, wallMat);
  } else {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    g.add(new THREE.Mesh(geo, wallMat));
  }
  const roofGeo = new THREE.ShapeGeometry(shape);
  roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(
    roofGeo,
    new THREE.MeshLambertMaterial({ color: 0x8b3a2a, side: THREE.DoubleSide }),
  );
  roof.position.y = b.height + 0.05;
  roof.name = `roof-${b.id}`;
  g.add(roof);
  if (b.enterable) {
    const ceiling = new THREE.Mesh(
      roofGeo.clone(),
      new THREE.MeshBasicMaterial({ color: 0xe6d3ae, side: THREE.DoubleSide }),
    );
    ceiling.position.y = b.height - 0.04;
    ceiling.name = `ceiling-${b.id}`;
    g.add(ceiling);
    const floor = new THREE.Mesh(roofGeo.clone(), new THREE.MeshLambertMaterial({ color: 0x8a7355, side: THREE.DoubleSide }));
    floor.position.y = 0.06;
    g.add(floor);
    for (const c of b.interiorCover || []) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), new THREE.MeshLambertMaterial({ color: 0x6d5a3c }));
      box.position.set(c.x, c.h / 2, c.z);
      g.add(box);
    }
  }
  if (b.fakeName) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1d2a22';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#f4f1e6';
    ctx.font = '28px sans-serif';
    ctx.fillText(b.fakeName.slice(0, 16), 12, 42);
    const tex = new THREE.CanvasTexture(canvas);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const c = b.pts[0];
    sign.position.set(c[0], b.height + 1.2, c[1]);
    g.add(sign);
  }
  return g;
}

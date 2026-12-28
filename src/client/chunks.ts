import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { doorwayEdgeIndex } from '../shared/buildings.js';
import { distToSegment } from '../shared/collision.js';
import { footprintHeights, sampleChunkHeight } from '../shared/elevation.js';
import { nearbyChunks, diffChunks } from '../shared/chunkStream.js';
import { chunkCoord, chunkKey } from '../shared/geo.js';
import type { BuildingFeature, LandcoverKind, MapChunk, MapManifest } from '../shared/types.js';
import { disposeObject } from './models.js';
import { texturedLambert } from './textures.js';
import type { TextureKind } from '../shared/textures.js';

type Loaded = { group: THREE.Group | null; chunk: MapChunk };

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
    for (const item of this.loaded.values()) {
      if (item.group) continue;
      const group = this.buildGroup(item.chunk);
      this.scene.add(group);
      item.group = group;
    }
    this.rebuildBuildingIndex();
  }

  groundHeight(x: number, z: number): number {
    const { cx, cz } = chunkCoord(x, z, this.manifest.chunkSize);
    const loaded = this.loaded.get(chunkKey(cx, cz));
    if (!loaded?.chunk.heightgrid) return 0;
    return sampleChunkHeight(
      loaded.chunk.heightgrid,
      x - cx * this.manifest.chunkSize,
      z - cz * this.manifest.chunkSize,
      this.manifest.chunkSize,
    );
  }

  loadedChunks(): MapChunk[] {
    return [...this.loaded.values()].map((v) => v.chunk);
  }

  private async load(cx: number, cz: number): Promise<void> {
    const key = chunkKey(cx, cz);
    if (this.loaded.has(key)) return;
    const res = await fetch(`/maps/${this.mapId}/chunks/${cx}_${cz}.json`);
    if (!res.ok) return;
    const chunk = (await res.json()) as MapChunk;
    this.loaded.set(key, { group: null, chunk });
  }

  private unload(key: string): void {
    const item = this.loaded.get(key);
    if (!item) return;
    if (item.group) {
      this.scene.remove(item.group);
      disposeObject(item.group);
    }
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

  private heightAt(chunk: MapChunk, x: number, z: number): number {
    const { cx, cz } = chunkCoord(x, z, this.manifest.chunkSize);
    const loaded = this.loaded.get(chunkKey(cx, cz));
    if (loaded?.chunk.heightgrid) {
      return sampleChunkHeight(
        loaded.chunk.heightgrid,
        x - cx * this.manifest.chunkSize,
        z - cz * this.manifest.chunkSize,
        this.manifest.chunkSize,
      );
    }
    if (!chunk.heightgrid) return 0;
    return sampleChunkHeight(
      chunk.heightgrid,
      x - chunk.cx * this.manifest.chunkSize,
      z - chunk.cz * this.manifest.chunkSize,
      this.manifest.chunkSize,
    );
  }

  private buildGroup(chunk: MapChunk): THREE.Group {
    const g = new THREE.Group();
    g.add(terrainMesh(chunk, this.manifest.chunkSize, (x, z) => this.heightAt(chunk, x, z)));

    for (const cover of chunk.landcover || []) {
      const kind = landcoverTexture(cover.kind);
      if (!kind || cover.pts.length < 3) continue;
      g.add(drapedPolygon(cover.pts, kind, (x, z) => this.heightAt(chunk, x, z) + 0.04));
    }
    for (const road of chunk.roads) {
      g.add(ribbon(road.pts, Math.max(road.width, 7), 'asphalt', (x, z) => this.heightAt(chunk, x, z) + 0.28));
    }
    for (const water of chunk.water) {
      if (water.closed && water.pts.length >= 3) g.add(drapedPolygon(water.pts, 'water', (x, z) => this.heightAt(chunk, x, z) + 0.08));
      else g.add(ribbon(water.pts, water.kind === 'river' ? 18 : 10, 'water', (x, z) => this.heightAt(chunk, x, z) + 0.1));
    }
    const wallGeoms: THREE.BufferGeometry[] = [];
    const roofGeoms: THREE.BufferGeometry[] = [];
    const enterable: BuildingFeature[] = [];
    for (const b of chunk.buildings) {
      if (b.enterable && b.doorway) enterable.push(b);
      else {
        const parts = solidBuildingGeometry(b, (x, z) => this.heightAt(chunk, x, z));
        wallGeoms.push(parts.walls);
        roofGeoms.push(parts.roof);
      }
    }
    addMerged(g, wallGeoms, 'wall');
    addMerged(g, roofGeoms, 'roof');
    for (const b of enterable) g.add(buildingMesh(b, (x, z) => this.heightAt(chunk, x, z)));
    addInstancedTrees(g, chunk, (x, z) => this.heightAt(chunk, x, z));
    for (const c of chunk.chests) {
      const chest = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.8), new THREE.MeshLambertMaterial({ color: 0xf07818 }));
      chest.position.set(c.x, this.heightAt(chunk, c.x, c.z) + 0.4, c.z);
      chest.name = `chest-${c.id}`;
      chest.userData.chestId = c.id;
      chest.userData.noMerge = true;
      g.add(chest);
    }
    mergeStaticMeshes(g);
    return g;
  }
}

function applyWorldUVs(geo: THREE.BufferGeometry, scale = 0.18): void {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = nrm ? Math.abs(nrm.getX(i)) : 0;
    const ny = nrm ? Math.abs(nrm.getY(i)) : 1;
    const nz = nrm ? Math.abs(nrm.getZ(i)) : 0;
    if (ny >= nx && ny >= nz) {
      uvs[i * 2] = pos.getX(i) * scale;
      uvs[i * 2 + 1] = pos.getZ(i) * scale;
    } else if (nx >= nz) {
      uvs[i * 2] = pos.getZ(i) * scale;
      uvs[i * 2 + 1] = pos.getY(i) * scale;
    } else {
      uvs[i * 2] = pos.getX(i) * scale;
      uvs[i * 2 + 1] = pos.getY(i) * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function addMerged(g: THREE.Group, geoms: THREE.BufferGeometry[], tex: TextureKind): void {
  if (!geoms.length) return;
  const merged = mergeGeometries(geoms, false);
  geoms.forEach((geo) => geo.dispose());
  if (!merged) return;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, texturedLambert(tex, { side: THREE.DoubleSide }));
  mesh.userData.tex = tex;
  g.add(mesh);
}

function landcoverTexture(kind: LandcoverKind): TextureKind | null {
  if (kind === 'grass') return 'grass';
  if (kind === 'woods') return 'woods';
  if (kind === 'parking') return 'parking';
  if (kind === 'beach' || kind === 'shore') return 'shore';
  return null;
}

function terrainMesh(chunk: MapChunk, chunkSize: number, heightAt: (x: number, z: number) => number): THREE.Mesh {
  const segs = 16;
  const geo = new THREE.PlaneGeometry(chunkSize, chunkSize, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const originX = chunk.cx * chunkSize + chunkSize / 2;
  const originZ = chunk.cz * chunkSize + chunkSize / 2;
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = originX + pos.getX(i);
    const z = originZ + pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    if (uv) uv.setXY(i, x / 6, z / 6);
  }
  pos.needsUpdate = true;
  if (uv) uv.needsUpdate = true;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, texturedLambert('grass'));
  mesh.position.set(originX, 0, originZ);
  mesh.userData.tex = 'grass';
  return mesh;
}

function addInstancedTrees(g: THREE.Group, chunk: MapChunk, heightAt: (x: number, z: number) => number): void {
  if (!chunk.trees.length) return;
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4423 });
  const crownMat = new THREE.MeshLambertMaterial({ color: 0x2f7a38 });
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.24, 1.4, 5), trunkMat, chunk.trees.length);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 2.2, 6), crownMat, chunk.trees.length);
  const dummy = new THREE.Object3D();
  chunk.trees.forEach((t, i) => {
    const y = heightAt(t.x, t.z);
    dummy.scale.setScalar(t.s * 1.7);
    dummy.position.set(t.x, y + 0.7 * t.s, t.z);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(t.x, y + 2.2 * t.s, t.z);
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
    if (Array.isArray(mat)) continue;
    mesh.updateMatrix();
    const tex = mesh.userData.tex || ((mat as THREE.MeshLambertMaterial).map ? 'map' : 'none');
    const color = (mat as THREE.MeshLambertMaterial).color?.getHex?.() ?? 0;
    const key = `${mat.type}:${tex}:${color}:${mat.side}`;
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
      return geo;
    });
    const merged = mergeGeometries(baked, false);
    baked.forEach((geo) => geo.dispose());
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const combined = new THREE.Mesh(merged, meshes[0].material);
    combined.frustumCulled = true;
    combined.userData.tex = meshes[0].userData.tex;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    group.add(combined);
  }
}

function ribbon(
  pts: [number, number][],
  width: number,
  tex: TextureKind,
  yAt: (x: number, z: number) => number,
): THREE.Mesh {
  const dense: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(span / 8));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  dense.push(pts[pts.length - 1]);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let dist = 0;
  for (let i = 0; i < dense.length; i++) {
    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(dense.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    if (i > 0) dist += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    const yL = yAt(dense[i][0] + nx, dense[i][1] + nz);
    const yR = yAt(dense[i][0] - nx, dense[i][1] - nz);
    positions.push(dense[i][0] + nx, yL, dense[i][1] + nz, dense[i][0] - nx, yR, dense[i][1] - nz);
    uvs.push(0, dist / 4, 1, dist / 4);
    if (i < dense.length - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = texturedLambert(tex, { side: THREE.DoubleSide });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.tex = tex;
  mesh.renderOrder = 2;
  return mesh;
}

function drapedPolygon(pts: [number, number][], tex: TextureKind, yAt: (x: number, z: number) => number): THREE.Mesh {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, yAt(x, z));
    if (uv) uv.setXY(i, x / 5, z / 5);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, texturedLambert(tex, { side: THREE.DoubleSide }));
  mesh.userData.tex = tex;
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
  mesh.userData.tex = 'wall';
  return mesh;
}

function addEnterableWalls(g: THREE.Group, b: BuildingFeature, material: THREE.Material, y0: number): void {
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
      const left = wallBox(a[0], a[1], leftEnd[0], leftEnd[1], b.height, y0, thickness, material);
      const right = wallBox(rightStart[0], rightStart[1], c[0], c[1], b.height, y0, thickness, material);
      if (left) g.add(left);
      if (right) g.add(right);
      const lintelH = Math.max(0.4, b.height - 2.4);
      const lintel = wallBox(leftEnd[0], leftEnd[1], rightStart[0], rightStart[1], lintelH, y0 + 2.4, thickness, material);
      if (lintel) g.add(lintel);
    } else {
      const wall = wallBox(a[0], a[1], c[0], c[1], b.height, y0, thickness, material);
      if (wall) g.add(wall);
    }
  }
}

function solidBuildingGeometry(
  b: BuildingFeature,
  heightAt: (x: number, z: number) => number,
): { walls: THREE.BufferGeometry; roof: THREE.BufferGeometry } {
  const { min, max } = footprintHeights(b.pts, heightAt);
  const floor = max;
  const foundH = Math.max(0.4, floor - min + 0.35);
  const shape = new THREE.Shape(b.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const body = new THREE.ExtrudeGeometry(shape, { depth: b.height, bevelEnabled: false });
  body.rotateX(-Math.PI / 2);
  body.translate(0, floor, 0);
  body.computeVertexNormals();
  applyWorldUVs(body);
  const foundation = new THREE.ExtrudeGeometry(shape, { depth: foundH, bevelEnabled: false });
  foundation.rotateX(-Math.PI / 2);
  foundation.translate(0, floor - foundH, 0);
  foundation.computeVertexNormals();
  applyWorldUVs(foundation);
  const walls = mergeGeometries([body, foundation], false) || body;
  if (walls !== body) {
    body.dispose();
    foundation.dispose();
  }
  const roof = new THREE.ShapeGeometry(shape);
  roof.rotateX(-Math.PI / 2);
  roof.translate(0, floor + b.height + 0.05, 0);
  roof.computeVertexNormals();
  applyWorldUVs(roof, 0.22);
  return { walls, roof };
}

function buildingMesh(b: BuildingFeature, heightAt: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group();
  const { min, max } = footprintHeights(b.pts, heightAt);
  const floorY = max;
  const shape = new THREE.Shape(b.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const wallMat = texturedLambert('wall', { side: THREE.DoubleSide });
  if (b.enterable && b.doorway) {
    addEnterableWalls(g, b, wallMat, floorY);
    const foundH = Math.max(0.4, floorY - min + 0.35);
    const foundation = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: foundH, bevelEnabled: false }),
      texturedLambert('wall'),
    );
    foundation.rotation.x = -Math.PI / 2;
    foundation.position.y = floorY - foundH;
    foundation.userData.tex = 'wall';
    g.add(foundation);
  } else {
    const geo = solidBuildingGeometry(b, heightAt);
    const mesh = new THREE.Mesh(geo, wallMat);
    mesh.userData.tex = 'wall';
    g.add(mesh);
  }
  const roofGeo = new THREE.ShapeGeometry(shape);
  roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, texturedLambert('roof', { side: THREE.DoubleSide }));
  roof.position.y = floorY + b.height + 0.05;
  roof.name = `roof-${b.id}`;
  roof.userData.tex = 'roof';
  g.add(roof);
  if (b.enterable) {
    const ceiling = new THREE.Mesh(
      roofGeo.clone(),
      new THREE.MeshBasicMaterial({ color: 0xe6d3ae, side: THREE.DoubleSide }),
    );
    ceiling.position.y = floorY + b.height - 0.04;
    ceiling.name = `ceiling-${b.id}`;
    g.add(ceiling);
    const floor = new THREE.Mesh(roofGeo.clone(), texturedLambert('floor', { side: THREE.DoubleSide }));
    floor.position.y = floorY + 0.06;
    floor.userData.tex = 'floor';
    g.add(floor);
    for (const c of b.interiorCover || []) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), texturedLambert('floor'));
      box.position.set(c.x, floorY + c.h / 2, c.z);
      box.userData.tex = 'floor';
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
    sign.position.set(c[0], floorY + b.height + 1.2, c[1]);
    sign.userData.noMerge = true;
    g.add(sign);
  }
  return g;
}

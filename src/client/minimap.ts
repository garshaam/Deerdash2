import { HEAT_CELL } from '../shared/constants.js';
import type { HeatCell, MapChunk, PublicPlayer } from '../shared/types.js';

export type MinimapLabel = { name: string; x: number; y: number; priority: number };

export function heatFill(density: number): string {
  if (density <= 0) return 'rgba(255, 36, 28, 0)';
  const alpha = Math.min(0.62, 0.18 + density * 0.07);
  return `rgba(255, 36, 28, ${alpha})`;
}

export function placeMinimapLabels(labels: MinimapLabel[], minDist: number): MinimapLabel[] {
  const ranked = [...labels].sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
  const kept: MinimapLabel[] = [];
  for (const label of ranked) {
    if (kept.some((other) => Math.hypot(other.x - label.x, other.y - label.y) < minDist)) continue;
    kept.push(label);
  }
  return kept;
}

type MapView = {
  you: { x: number; z: number; yaw: number; teamId: string | null };
  players: PublicPlayer[];
  chunks: MapChunk[];
  heat: HeatCell[];
};

const cache = {
  key: '',
  canvas: null as HTMLCanvasElement | null,
  minX: 0,
  minZ: 0,
  scale: 0.2,
};

function chunkKey(chunks: MapChunk[]): string {
  return chunks.map((c) => `${c.cx}_${c.cz}`).sort().join('|');
}

export function chunkWorldBounds(chunks: MapChunk[], chunkSize = 1024): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const chunk of chunks) {
    minX = Math.min(minX, chunk.cx * chunkSize);
    minZ = Math.min(minZ, chunk.cz * chunkSize);
    maxX = Math.max(maxX, chunk.cx * chunkSize + chunkSize);
    maxZ = Math.max(maxZ, chunk.cz * chunkSize + chunkSize);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minZ: 0, maxX: chunkSize, maxZ: chunkSize };
  return { minX, minZ, maxX, maxZ };
}

function rebuildStaticLayer(chunks: MapChunk[], chunkSize = 1024): void {
  const key = `${chunkSize}:${chunkKey(chunks)}`;
  if (cache.canvas && cache.key === key) return;
  const bounds = chunkWorldBounds(chunks, chunkSize);
  let { minX, minZ, maxX, maxZ } = bounds;
  if (!Number.isFinite(minX)) {
    minX = 0;
    minZ = 0;
    maxX = 1024;
    maxZ = 1024;
  }
  const scale = 0.18;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((maxX - minX) * scale));
  canvas.height = Math.max(1, Math.ceil((maxZ - minZ) * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#2f5a34';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tx = (x: number) => (x - minX) * scale;
  const tz = (z: number) => (maxZ - z) * scale;

  for (const chunk of chunks) {
    ctx.strokeStyle = '#3d6ea8';
    ctx.lineWidth = 2;
    for (const water of chunk.water) {
      ctx.beginPath();
      water.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      if (water.closed) {
        ctx.fillStyle = '#2f78b5';
        ctx.fill();
      } else ctx.stroke();
    }
    ctx.strokeStyle = '#efe6cf';
    ctx.lineWidth = 2.2;
    for (const road of chunk.roads) {
      ctx.beginPath();
      road.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      ctx.stroke();
    }
    for (const b of chunk.buildings) {
      const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
      const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      ctx.fillStyle = b.enterable ? '#ffe08a' : '#d9d0b4';
      ctx.fillRect(tx(cx) - 1.5, tz(cz) - 1.5, 3, 3);
    }
  }
  cache.key = key;
  cache.canvas = canvas;
  cache.minX = minX;
  cache.minZ = minZ;
  cache.scale = scale;
  void maxZ;
}

function drawCached(ctx: CanvasRenderingContext2D, you: { x: number; z: number }, w: number, h: number, viewScale: number): void {
  if (!cache.canvas) return;
  const srcScale = cache.scale;
  const worldW = w / viewScale;
  const worldH = h / viewScale;
  const left = you.x - worldW / 2;
  const topZ = you.z + worldH / 2;
  const sx = (left - cache.minX) * srcScale;
  const sy = (cache.minZ + cache.canvas.height / srcScale - topZ) * srcScale;
  ctx.drawImage(cache.canvas, sx, sy, worldW * srcScale, worldH * srcScale, 0, 0, w, h);
}

function drawHeat(ctx: CanvasRenderingContext2D, heat: HeatCell[], tx: (x: number) => number, tz: (z: number) => number, viewScale: number): void {
  const size = HEAT_CELL * viewScale;
  for (const cell of heat) {
    if (cell.density <= 0) continue;
    const x = tx(cell.cx * HEAT_CELL);
    const y = tz(cell.cz * HEAT_CELL + HEAT_CELL);
    const cx = x + size / 2;
    const cy = y + size / 2;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.72);
    const alpha = Math.min(0.55, 0.16 + cell.density * 0.06);
    grad.addColorStop(0, `rgba(255, 48, 36, ${alpha})`);
    grad.addColorStop(1, 'rgba(255, 48, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - size * 0.15, y - size * 0.15, size * 1.3, size * 1.3);
    ctx.fillStyle = `rgba(255, 64, 42, ${Math.min(0.28, 0.08 + cell.density * 0.03)})`;
    ctx.fillRect(x + size * 0.18, y + size * 0.18, size * 0.64, size * 0.64);
  }
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  chunks: MapChunk[],
  tx: (x: number) => number,
  tz: (z: number) => number,
  minDist: number,
): void {
  const labels: MinimapLabel[] = [];
  for (const chunk of chunks) {
    for (const b of chunk.buildings) {
      if (!b.fakeName) continue;
      const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
      const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      labels.push({
        name: b.fakeName,
        x: tx(cx),
        y: tz(cz),
        priority: (b.grocery ? 3 : 0) + (b.hotspot ? 2 : 0) + (b.enterable ? 1 : 0),
      });
    }
  }
  ctx.fillStyle = '#fff';
  ctx.font = '11px sans-serif';
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.lineWidth = 3;
  for (const label of placeMinimapLabels(labels, minDist)) {
    ctx.strokeText(label.name, label.x + 4, label.y);
    ctx.fillText(label.name, label.x + 4, label.y);
  }
}

function drawActors(
  ctx: CanvasRenderingContext2D,
  opts: MapView,
  tx: (x: number) => number,
  tz: (z: number) => number,
): void {
  for (const p of opts.players) {
    if (p.id && Math.hypot(p.x - opts.you.x, p.z - opts.you.z) < 0.01) continue;
    const team = Boolean(opts.you.teamId && p.teamId === opts.you.teamId);
    ctx.fillStyle = team ? '#4fbf7a' : '#e07050';
    ctx.beginPath();
    ctx.arc(tx(p.x), tz(p.z), 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSelfArrow(ctx: CanvasRenderingContext2D, x: number, y: number, yaw: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-yaw);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 4);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawMinimap(canvas: HTMLCanvasElement, opts: MapView & { chunkSize: number }): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  rebuildStaticLayer(opts.chunks, opts.chunkSize);
  const w = canvas.width;
  const h = canvas.height;
  const scale = 0.045;
  ctx.fillStyle = '#2f5a34';
  ctx.fillRect(0, 0, w, h);
  drawCached(ctx, opts.you, w, h, scale);
  const tx = (x: number) => w / 2 + (x - opts.you.x) * scale;
  const tz = (z: number) => h / 2 - (z - opts.you.z) * scale;
  drawHeat(ctx, opts.heat, tx, tz, scale);
  drawLabels(ctx, opts.chunks, tx, tz, 42);
  drawActors(ctx, opts, tx, tz);
  drawSelfArrow(ctx, w / 2, h / 2, opts.you.yaw);
  ctx.fillStyle = 'rgba(18, 32, 28, 0.82)';
  ctx.fillRect(w - 34, h - 22, 28, 16);
  ctx.fillStyle = '#f4f1e6';
  ctx.font = 'bold 11px Trebuchet MS, sans-serif';
  ctx.fillText('[M]', w - 31, h - 10);
}

export function bigMapPoint(
  canvas: HTMLCanvasElement,
  chunks: MapChunk[],
  x: number,
  z: number,
  chunkSize = 1024,
): { x: number; y: number } {
  const bounds = chunkWorldBounds(chunks, chunkSize);
  const w = canvas.width;
  const h = canvas.height;
  const worldW = bounds.maxX - bounds.minX;
  const worldH = bounds.maxZ - bounds.minZ;
  const scale = Math.min((w - 24) / worldW, (h - 24) / worldH);
  const drawW = worldW * scale;
  const drawH = worldH * scale;
  const ox = (w - drawW) / 2;
  const oy = (h - drawH) / 2;
  return { x: ox + (x - bounds.minX) * scale, y: oy + (bounds.maxZ - z) * scale };
}

export function drawBigMap(canvas: HTMLCanvasElement, opts: MapView & { chunkSize?: number }): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const chunkSize = opts.chunkSize ?? 1024;
  rebuildStaticLayer(opts.chunks, chunkSize);
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#24382c';
  ctx.fillRect(0, 0, w, h);
  if (!cache.canvas) return;
  const worldW = cache.canvas.width / cache.scale;
  const worldH = cache.canvas.height / cache.scale;
  const scale = Math.min((w - 24) / worldW, (h - 24) / worldH);
  const drawW = worldW * scale;
  const drawH = worldH * scale;
  const ox = (w - drawW) / 2;
  const oy = (h - drawH) / 2;
  ctx.drawImage(cache.canvas, ox, oy, drawW, drawH);
  const tx = (x: number) => ox + (x - cache.minX) * scale;
  const tz = (z: number) => oy + (cache.minZ + worldH - z) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, drawW, drawH);
  ctx.clip();
  drawHeat(ctx, opts.heat, tx, tz, scale);
  drawLabels(ctx, opts.chunks, tx, tz, 54);
  drawActors(ctx, opts, tx, tz);
  drawSelfArrow(ctx, tx(opts.you.x), tz(opts.you.z), opts.you.yaw);
  ctx.restore();
}

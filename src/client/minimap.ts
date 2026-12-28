import { HEAT_CELL } from '../shared/constants.js';
import type { HeatCell, MapChunk, PublicPlayer } from '../shared/types.js';

export type MinimapLabel = { name: string; x: number; y: number; priority: number };

export const MINIMAP_CSS_SIZE = 220;
export const MINIMAP_LEGACY_VIEW_SCALE = 0.045;
/** CSS pixels per world unit. 2.44× tighter than the old 0.045 overview. */
export const MINIMAP_VIEW_SCALE = 0.11;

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

export function minimapWorldSpan(cssSize = MINIMAP_CSS_SIZE, viewScale = MINIMAP_VIEW_SCALE): number {
  return cssSize / viewScale;
}

export function roadStrokeWidth(roadWidth: number, viewScale: number): number {
  const scaled = Math.max(0, roadWidth) * viewScale;
  const floor = viewScale >= 0.08 ? 2.6 : 1.7;
  return Math.max(floor, scaled);
}

type MapView = {
  you: { x: number; z: number; yaw: number; teamId: string | null };
  players: PublicPlayer[];
  chunks: MapChunk[];
  heat: HeatCell[];
};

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

export function mapCanvasCssSize(canvas: HTMLCanvasElement): { w: number; h: number } {
  const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
  const w = rect.width || canvas.clientWidth || MINIMAP_CSS_SIZE;
  const h = rect.height || canvas.clientHeight || MINIMAP_CSS_SIZE;
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

function mapDpr(): number {
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.max(1, Math.min(2.5, raw));
}

function beginMapDraw(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  const { w, h } = mapCanvasCssSize(canvas);
  const dpr = mapDpr();
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  return { ctx, w, h };
}

function drawWorldFeatures(
  ctx: CanvasRenderingContext2D,
  chunks: MapChunk[],
  tx: (x: number) => number,
  tz: (z: number) => number,
  viewScale: number,
): void {
  for (const chunk of chunks) {
    for (const cover of chunk.landcover || []) {
      if (cover.pts.length < 3) continue;
      ctx.beginPath();
      cover.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      ctx.closePath();
      ctx.fillStyle = cover.kind === 'woods' ? '#2f6a34' : cover.kind === 'parking' ? '#6a6a6e' : cover.kind === 'beach' || cover.kind === 'shore' ? '#d2c08a' : '#7cbc62';
      ctx.fill();
    }
  }

  for (const chunk of chunks) {
    ctx.strokeStyle = '#3d6ea8';
    ctx.fillStyle = '#2f78b5';
    for (const water of chunk.water) {
      if (!water.pts.length) continue;
      ctx.beginPath();
      water.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      if (water.closed) {
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.lineWidth = Math.max(2.2, 8 * viewScale);
        ctx.stroke();
      }
    }
  }

  for (const chunk of chunks) {
    for (const b of chunk.buildings) {
      if (b.pts.length < 3) continue;
      ctx.beginPath();
      b.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      ctx.closePath();
      ctx.fillStyle = b.enterable ? '#ffe08a' : '#d9d0b4';
      ctx.fill();
    }
  }

  for (const chunk of chunks) {
    ctx.strokeStyle = '#efe6cf';
    for (const road of chunk.roads) {
      if (road.pts.length < 2) continue;
      ctx.lineWidth = roadStrokeWidth(road.width || 6, viewScale);
      ctx.beginPath();
      road.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      ctx.stroke();
    }
  }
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
  const surface = beginMapDraw(canvas);
  if (!surface) return;
  const { ctx, w, h } = surface;
  void opts.chunkSize;
  const scale = MINIMAP_VIEW_SCALE;
  ctx.fillStyle = '#2f5a34';
  ctx.fillRect(0, 0, w, h);
  const tx = (x: number) => w / 2 + (x - opts.you.x) * scale;
  const tz = (z: number) => h / 2 - (z - opts.you.z) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  drawWorldFeatures(ctx, opts.chunks, tx, tz, scale);
  drawHeat(ctx, opts.heat, tx, tz, scale);
  drawLabels(ctx, opts.chunks, tx, tz, 42);
  drawActors(ctx, opts, tx, tz);
  ctx.restore();
  drawSelfArrow(ctx, w / 2, h / 2, opts.you.yaw);
  ctx.fillStyle = 'rgba(18, 32, 28, 0.82)';
  ctx.fillRect(w - 34, h - 22, 28, 16);
  ctx.fillStyle = '#f4f1e6';
  ctx.font = 'bold 11px Trebuchet MS, sans-serif';
  ctx.fillText('[M]', w - 31, h - 10);
}

function mapDrawBounds(
  chunks: MapChunk[],
  chunkSize: number,
  worldSize?: { width: number; depth: number },
): { minX: number; minZ: number; maxX: number; maxZ: number } {
  if (worldSize) return { minX: 0, minZ: 0, maxX: worldSize.width, maxZ: worldSize.depth };
  return chunkWorldBounds(chunks, chunkSize);
}

export function bigMapPoint(
  canvas: HTMLCanvasElement,
  chunks: MapChunk[],
  x: number,
  z: number,
  chunkSize = 1024,
  worldSize?: { width: number; depth: number },
): { x: number; y: number } {
  const bounds = mapDrawBounds(chunks, chunkSize, worldSize);
  const { w, h } = mapCanvasCssSize(canvas);
  const worldW = bounds.maxX - bounds.minX;
  const worldH = bounds.maxZ - bounds.minZ;
  const scale = Math.min((w - 24) / worldW, (h - 24) / worldH);
  const drawW = worldW * scale;
  const drawH = worldH * scale;
  const ox = (w - drawW) / 2;
  const oy = (h - drawH) / 2;
  return { x: ox + (x - bounds.minX) * scale, y: oy + (bounds.maxZ - z) * scale };
}

export function drawBigMap(canvas: HTMLCanvasElement, opts: MapView & { chunkSize?: number; worldSize?: { width: number; depth: number } }): void {
  const surface = beginMapDraw(canvas);
  if (!surface) return;
  const { ctx, w, h } = surface;
  const chunkSize = opts.chunkSize ?? 1024;
  const bounds = mapDrawBounds(opts.chunks, chunkSize, opts.worldSize);
  ctx.fillStyle = '#0b0d0c';
  ctx.fillRect(0, 0, w, h);
  const worldW = bounds.maxX - bounds.minX;
  const worldH = bounds.maxZ - bounds.minZ;
  const scale = Math.min((w - 24) / worldW, (h - 24) / worldH);
  const drawW = worldW * scale;
  const drawH = worldH * scale;
  const ox = (w - drawW) / 2;
  const oy = (h - drawH) / 2;
  ctx.fillStyle = '#2f5a34';
  ctx.fillRect(ox, oy, drawW, drawH);
  const tx = (x: number) => ox + (x - bounds.minX) * scale;
  const tz = (z: number) => oy + (bounds.maxZ - z) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, drawW, drawH);
  ctx.clip();
  drawWorldFeatures(ctx, opts.chunks, tx, tz, scale);
  drawHeat(ctx, opts.heat, tx, tz, scale);
  drawLabels(ctx, opts.chunks, tx, tz, 54);
  drawActors(ctx, opts, tx, tz);
  drawSelfArrow(ctx, tx(opts.you.x), tz(opts.you.z), opts.you.yaw);
  ctx.restore();
  ctx.save();
  ctx.setLineDash([12, 8]);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 4;
  ctx.strokeRect(ox + 2, oy + 2, drawW - 4, drawH - 4);
  ctx.restore();
}

import type { HeatCell, MapChunk, PublicPlayer } from '../shared/types.js';

export function drawMinimap(
  canvas: HTMLCanvasElement,
  opts: {
    you: { x: number; z: number; yaw: number; teamId: string | null };
    players: PublicPlayer[];
    chunks: MapChunk[];
    heat: HeatCell[];
    chunkSize: number;
  },
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#2f5a34';
  ctx.fillRect(0, 0, w, h);
  const scale = 0.045;
  const tx = (x: number) => w / 2 + (x - opts.you.x) * scale;
  const tz = (z: number) => h / 2 - (z - opts.you.z) * scale;

  for (const cell of opts.heat) {
    const x = cell.cx * opts.chunkSize;
    const z = cell.cz * opts.chunkSize;
    const alpha = Math.min(0.55, cell.density / 10);
    ctx.fillStyle = `rgba(210, 40, 30, ${alpha})`;
    ctx.fillRect(tx(x), tz(z + opts.chunkSize), opts.chunkSize * scale, opts.chunkSize * scale);
  }

  for (const chunk of opts.chunks) {
    ctx.strokeStyle = '#3d6ea8';
    ctx.lineWidth = 2;
    for (const water of chunk.water) {
      ctx.beginPath();
      water.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      if (water.closed) ctx.fillStyle = '#2f78b5', ctx.fill();
      else ctx.stroke();
    }
    ctx.strokeStyle = '#d9d3c1';
    ctx.lineWidth = 1.5;
    for (const road of chunk.roads) {
      ctx.beginPath();
      road.pts.forEach((p, i) => (i ? ctx.lineTo(tx(p[0]), tz(p[1])) : ctx.moveTo(tx(p[0]), tz(p[1]))));
      ctx.stroke();
    }
    ctx.fillStyle = '#f4f1e6';
    ctx.font = '10px sans-serif';
    for (const b of chunk.buildings) {
      if (!b.fakeName) continue;
      const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
      const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      ctx.fillStyle = b.enterable ? '#ffe08a' : '#f4f1e6';
      ctx.fillRect(tx(cx) - 2, tz(cz) - 2, 4, 4);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.fakeName, tx(cx) + 4, tz(cz));
    }
  }

  for (const p of opts.players) {
    const team = opts.you.teamId && p.teamId === opts.you.teamId;
    ctx.fillStyle = p.id === opts.players.find((x) => x.x === opts.you.x && x.z === opts.you.z)?.id ? '#ffffff' : team ? '#4fbf7a' : '#e07050';
    ctx.beginPath();
    ctx.arc(tx(p.x), tz(p.z), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 5, 0, Math.PI * 2);
  ctx.fill();
}

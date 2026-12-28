import fs from 'node:fs';
import path from 'node:path';

const METERS_PER_DEG_LAT = 111_320;
const root = path.resolve('maps/mequon-madness');
const config = JSON.parse(fs.readFileSync('maps/configs/mequon-madness.json', 'utf8'));
const oldManifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const oldBBox = oldManifest.bbox;
const newBBox = config.bbox;
const scale = config.scale;

function metersPerDegLon(lat) {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

function unproject(x, z, bbox) {
  const lat = bbox.south + z / (METERS_PER_DEG_LAT * scale);
  const midLat = (bbox.south + bbox.north) / 2;
  const lon = bbox.west + x / (metersPerDegLon(midLat) * scale);
  return { lat, lon };
}

function project(lat, lon, bbox) {
  const midLat = (bbox.south + bbox.north) / 2;
  return {
    x: (lon - bbox.west) * metersPerDegLon(midLat) * scale,
    z: (lat - bbox.south) * METERS_PER_DEG_LAT * scale,
  };
}

function remapPoint(x, z) {
  const ll = unproject(x, z, oldBBox);
  return project(ll.lat, ll.lon, newBBox);
}

function round(n) {
  return Math.round(n * 10) / 10;
}

function remapPts(pts) {
  return pts.map(([x, z]) => {
    const p = remapPoint(x, z);
    return [round(p.x), round(p.z)];
  });
}

function clipPts(pts) {
  return pts.filter(([x, z]) => inside(x, z, 12));
}

const size = (() => {
  const nw = project(newBBox.north, newBBox.west, newBBox);
  const se = project(newBBox.south, newBBox.east, newBBox);
  return { width: round(se.x - nw.x), depth: round(nw.z - se.z) };
})();

function inside(x, z, pad = 40) {
  return x >= -pad && z >= -pad && x <= size.width + pad && z <= size.depth + pad;
}

function featureInside(pts) {
  return pts.some(([x, z]) => inside(x, z, 80));
}

const chunks = new Map();
function ensure(cx, cz) {
  const key = `${cx}_${cz}`;
  if (!chunks.has(key)) {
    chunks.set(key, { cx, cz, roads: [], water: [], buildings: [], trees: [], deerAnchors: [], chests: [] });
  }
  return chunks.get(key);
}

function chunkOf(x, z) {
  return { cx: Math.floor(x / config.chunkSize), cz: Math.floor(z / config.chunkSize) };
}

let fakeNameCount = 0;
let enterableCount = 0;
let hotspotCount = 0;

for (const entry of oldManifest.chunks) {
  const chunk = JSON.parse(fs.readFileSync(path.join(root, entry.file), 'utf8'));
  for (const road of chunk.roads || []) {
    const pts = clipPts(remapPts(road.pts));
    if (pts.length < 2) continue;
    const c = chunkOf(pts[0][0], pts[0][1]);
    ensure(c.cx, c.cz).roads.push({ ...road, pts });
  }
  for (const water of chunk.water || []) {
    const pts = clipPts(remapPts(water.pts));
    if (pts.length < 2) continue;
    const c = chunkOf(pts[0][0], pts[0][1]);
    ensure(c.cx, c.cz).water.push({ ...water, pts });
  }
  for (const b of chunk.buildings || []) {
    const pts = clipPts(remapPts(b.pts));
    if (pts.length < 3) continue;
    const next = { ...b, pts };
    if (b.doorway) {
      const d = remapPoint(b.doorway.x, b.doorway.z);
      next.doorway = { ...b.doorway, x: round(d.x), z: round(d.z) };
    }
    if (b.interiorCover) {
      next.interiorCover = b.interiorCover.map((c) => {
        const p = remapPoint(c.x, c.z);
        return { ...c, x: round(p.x), z: round(p.z) };
      });
    }
    if (b.chests) {
      next.chests = b.chests.map((ch) => {
        const p = remapPoint(ch.x, ch.z);
        return { ...ch, x: round(p.x), z: round(p.z) };
      });
    }
    const c = chunkOf(pts[0][0], pts[0][1]);
    ensure(c.cx, c.cz).buildings.push(next);
    if (next.fakeName) fakeNameCount++;
    if (next.enterable) enterableCount++;
    if (next.hotspot) hotspotCount++;
  }
  for (const t of chunk.trees || []) {
    const p = remapPoint(t.x, t.z);
    if (!inside(p.x, p.z)) continue;
    const c = chunkOf(p.x, p.z);
    ensure(c.cx, c.cz).trees.push({ ...t, x: round(p.x), z: round(p.z) });
  }
  for (const a of chunk.deerAnchors || []) {
    const p = remapPoint(a.x, a.z);
    if (!inside(p.x, p.z)) continue;
    const c = chunkOf(p.x, p.z);
    ensure(c.cx, c.cz).deerAnchors.push({ ...a, x: round(p.x), z: round(p.z) });
  }
  for (const ch of chunk.chests || []) {
    const p = remapPoint(ch.x, ch.z);
    if (!inside(p.x, p.z)) continue;
    const c = chunkOf(p.x, p.z);
    ensure(c.cx, c.cz).chests.push({ ...ch, x: round(p.x), z: round(p.z) });
  }
}

const spawns = config.spawns.map((s) => {
  const p = project(s.lat, s.lon, newBBox);
  return { id: s.id, label: s.label, x: round(p.x), z: round(p.z) };
});

const maxCx = Math.ceil(size.width / config.chunkSize);
const maxCz = Math.ceil(size.depth / config.chunkSize);
const chunkList = [...chunks.values()].filter(
  (c) =>
    c.cx >= -1 &&
    c.cz >= -1 &&
    c.cx <= maxCx &&
    c.cz <= maxCz &&
    (c.roads.length || c.water.length || c.buildings.length || c.deerAnchors.length),
);
chunkList.sort((a, b) => a.cz - b.cz || a.cx - b.cx);

const manifest = {
  id: config.id,
  name: config.name,
  scale: config.scale,
  chunkSize: config.chunkSize,
  bbox: newBBox,
  origin: { lat: newBBox.south, lon: newBBox.west },
  worldSize: size,
  defaultSpawnId: config.defaultSpawnId,
  spawns,
  chunks: chunkList.map((c) => ({ cx: c.cx, cz: c.cz, file: `chunks/${c.cx}_${c.cz}.json` })),
  fakeNameCount,
  enterableCount,
  hotspotCount,
};

fs.rmSync(path.join(root, 'chunks'), { recursive: true, force: true });
fs.mkdirSync(path.join(root, 'chunks'), { recursive: true });
fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest));
for (const chunk of chunkList) {
  fs.writeFileSync(path.join(root, 'chunks', `${chunk.cx}_${chunk.cz}.json`), JSON.stringify(chunk));
}
console.log(`Cropped ${chunkList.length} chunks, world ${size.width} x ${size.depth}`);
console.log(spawns);

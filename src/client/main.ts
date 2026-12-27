import * as THREE from 'three';
import { pickAimAssistTarget } from '../shared/aimAssist.js';
import { resolveThirdPersonCamera } from '../shared/camera.js';
import { type ServerMessage } from '../shared/protocol.js';

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}
import type { MapManifest, Skills } from '../shared/types.js';
import { WEAPONS } from '../shared/weapons.js';
import { GameAudio } from './audio.js';
import { ChunkStreamer } from './chunks.js';
import { drawMinimap } from './minimap.js';
import { disposeObject, makeDeerMesh, makePlayerMesh } from './models.js';

const TOKEN_KEY = 'deerdash2-token';
const audio = new GameAudio();

type Snap = Extract<ServerMessage, { type: 'snapshot' }>;

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="screen" id="login">
    <div class="card">
      <h1>Deerdash2</h1>
      <p>Mequon Madness — guest accounts work immediately.</p>
      <input id="name" maxlength="24" placeholder="Display name" value="Guest Deer" />
      <div class="row">
        <button id="play">Play as guest</button>
        <button id="google" class="secondary">Google</button>
      </div>
      <p class="note" id="googleNote">Google sign-in activates once GOOGLE_CLIENT_ID is configured.</p>
    </div>
  </div>
  <div class="screen hidden" id="spawn">
    <div class="card">
      <h1>Choose spawn</h1>
      <div id="spawnList" class="row"></div>
      <p class="note">Default spawn is Cowy Mooey. Teammates appear if you have a team.</p>
    </div>
  </div>
  <div id="game" class="hidden">
    <div class="hud">
      <div class="crosshair"></div>
      <div class="topbar panel">
        <div>
          <div id="who"></div>
          <div class="hpbar"><div id="hpfill"></div></div>
        </div>
        <div id="xp"></div>
        <button id="camBtn" class="ghost">Camera (V)</button>
        <button id="muteBtn" class="ghost">Mute</button>
        <button id="creditsBtn" class="ghost">Credits</button>
      </div>
      <div class="skills panel" id="skills"></div>
      <div class="hotbar panel" id="hotbar"></div>
      <div class="minimap-wrap panel"><canvas id="minimap" width="220" height="220"></canvas></div>
      <div class="help panel">WASD move · Shift sprint · Space jump · Mouse aim/fire · R reload · 1-5 weapons · E interact · V camera</div>
      <div class="event panel hidden" id="eventLine"></div>
      <div class="teams panel">
        <div>Teams</div>
        <input id="teamName" placeholder="Team name" />
        <div class="row">
          <button id="teamCreate">Create</button>
          <button id="teamLeave" class="secondary">Leave</button>
        </div>
        <div id="teamList"></div>
        <button id="upgradeBtn" class="secondary">Upgrade to Google</button>
      </div>
    </div>
  </div>
  <div class="modal hidden" id="credits">
    <div class="card">
      <h1>Credits</h1>
      <p>Sound effects are original Web Audio tones (all frequencies above 250 Hz).</p>
      <p>Music/audio hooks reserved for royalty-free tracks from <a href="https://incompetech.com" target="_blank" rel="noreferrer">incompetech.com</a> (Kevin MacLeod).</p>
      <p>Map data © OpenStreetMap contributors.</p>
      <button id="creditsClose">Close</button>
    </div>
  </div>
`;

const keys = new Set<string>();
let yaw = 0;
let pitch = -0.28;
let firstPerson = false;
let firing = false;
let seq = 0;
let ws: WebSocket | null = null;
let token = localStorage.getItem(TOKEN_KEY) || '';
let lastSnap: Snap | null = null;
let manifest: MapManifest | null = null;
let streamer: ChunkStreamer | null = null;
let googleEnabled = false;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b7e0);
scene.fog = new THREE.Fog(0x87b7e0, 140, 620);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 800);
scene.add(new THREE.HemisphereLight(0xfff2cc, 0x4d6a3a, 1.05));
const sun = new THREE.DirectionalLight(0xffffff, 0.85);
sun.position.set(40, 80, 20);
scene.add(sun);

const playerMeshes = new Map<string, THREE.Group>();
const deerMeshes = new Map<string, THREE.Group>();

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

async function bootConfig() {
  try {
    const cfg = await (await fetch('/api/config')).json();
    googleEnabled = Boolean(cfg.googleEnabled);
    $('googleNote').textContent = googleEnabled
      ? 'Google sign-in is configured. Guests can upgrade mid-session without losing progress.'
      : 'Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest accounts work now.';
  } catch {
    // server may still be starting in vite proxy setups
  }
}

function connect(name: string) {
  ws = new WebSocket(wsUrl());
  ws.addEventListener('open', () => {
    ws!.send(JSON.stringify({ type: 'hello', token: token || undefined, name }));
  });
  ws.addEventListener('message', (ev) => onMessage(JSON.parse(String(ev.data)) as ServerMessage));
}

function onMessage(msg: ServerMessage) {
  if (msg.type === 'welcome') {
    token = msg.token;
    localStorage.setItem(TOKEN_KEY, token);
    googleEnabled = msg.googleEnabled;
    $('who').textContent = msg.name;
  } else if (msg.type === 'needSpawn') {
    $('login').classList.add('hidden');
    $('spawn').classList.remove('hidden');
    const list = $('spawnList');
    list.innerHTML = '';
    for (const s of msg.spawns) {
      const b = document.createElement('button');
      b.textContent = s.label;
      b.onclick = () => {
        ws?.send(JSON.stringify({ type: 'spawn', spawnId: s.id }));
        enterGame();
      };
      list.appendChild(b);
    }
    for (const t of msg.teammates) {
      const b = document.createElement('button');
      b.className = 'secondary';
      b.textContent = `Spawn on ${t.name}`;
      b.onclick = () => {
        ws?.send(JSON.stringify({ type: 'spawn', teammateId: t.id }));
        enterGame();
      };
      list.appendChild(b);
    }
  } else if (msg.type === 'snapshot') {
    lastSnap = msg;
    if (msg.you.alive === false) {
      $('spawn').classList.remove('hidden');
    }
    const notes: string[] = [];
    for (const e of msg.events) {
      if (e.kind === 'hit') {
        audio.hit();
        notes.push(`Hit for ${Math.round(e.amount)}`);
      }
      if (e.kind === 'kill') {
        audio.deer();
        notes.push(`${e.rarity} ${e.deerType} down`);
      }
      if (e.kind === 'loot') {
        audio.loot();
        notes.push(e.text);
      }
      if (e.kind === 'teamWarn') notes.push(e.text);
    }
    if (notes.length) showEvent(notes.join(' · '));
  } else if (msg.type === 'googleUpgrade') {
    if (msg.url) window.open(msg.url, 'google-upgrade', 'width=480,height=640');
    else alert(msg.message);
  } else if (msg.type === 'error') {
    alert(msg.message);
  }
}

async function enterGame() {
  $('spawn').classList.add('hidden');
  $('game').classList.remove('hidden');
  if (!renderer.domElement.parentElement) $('game').prepend(renderer.domElement);
  if (!manifest) {
    const loaded = (await (await fetch('/maps/mequon-madness/manifest.json')).json()) as MapManifest;
    manifest = loaded;
    streamer = new ChunkStreamer(scene, loaded, 'mequon-madness');
  }
  renderer.domElement.requestPointerLock?.();
}

function showEvent(text: string): void {
  const line = $('eventLine');
  line.textContent = text;
  line.classList.remove('hidden');
  window.clearTimeout(showEvent.timer);
  showEvent.timer = window.setTimeout(() => line.classList.add('hidden'), 2200);
}
showEvent.timer = 0;

function gameOpen(): boolean {
  return !$('game').classList.contains('hidden');
}

function sendInput() {
  if (!ws || ws.readyState !== WebSocket.OPEN || !lastSnap) return;
  const mx = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
  const mz = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
  ws.send(
    JSON.stringify({
      type: 'input',
      seq: ++seq,
      mx,
      mz,
      yaw,
      pitch,
      sprint: keys.has('shift'),
      jump: keys.has(' '),
      fire: firing,
      reload: keys.has('r'),
    }),
  );
}

function updateHud() {
  if (!lastSnap) return;
  const you = lastSnap.you;
  $('hpfill').style.width = `${Math.max(0, (you.hp / you.maxHp) * 100)}%`;
  $('xp').textContent = `Lv ${you.level} · XP ${you.xp} · SP ${you.unspent}`;
  const hotbar = $('hotbar');
  hotbar.innerHTML = you.hotbar
    .map((w, i) => `<div class="slot ${w === you.weapon ? 'active' : ''}">${i + 1}<br>${w ? WEAPONS[w].name : '—'}</div>`)
    .join('');
  const skills = you.skills as Skills;
  $('skills').innerHTML = `Skills<br>${Object.entries(skills)
    .map(([k, v]) => `<button data-skill="${k}">${k} ${v}</button>`)
    .join(' ')} ${you.alive ? '' : '<button id="respecBtn">Respec</button>'}`;
  $('skills').querySelectorAll('button[data-skill]').forEach((btn) => {
    (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'skill', skill: (btn as HTMLElement).dataset.skill }));
  });
  const respec = document.getElementById('respecBtn');
  if (respec) respec.onclick = () => ws?.send(JSON.stringify({ type: 'respec' }));
  $('teamList').innerHTML = lastSnap.teams
    .map((t) => `<div>${t.name} (${t.members.length}) <button data-join="${t.id}">Join</button></div>`)
    .join('');
  $('teamList').querySelectorAll('button[data-join]').forEach((btn) => {
    (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'teamJoin', teamId: (btn as HTMLElement).dataset.join }));
  });
}

function syncMeshes() {
  if (!lastSnap) return;
  const seenP = new Set<string>();
  for (const p of lastSnap.players) {
    seenP.add(p.id);
    let mesh = playerMeshes.get(p.id);
    if (!mesh) {
      mesh = makePlayerMesh(p.teamId && p.teamId === lastSnap.you.teamId ? 0x3d9a62 : 0x3d6ea8);
      playerMeshes.set(p.id, mesh);
      scene.add(mesh);
    }
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = p.yaw;
    mesh.visible = !(firstPerson && p.id === lastSnap.you.id);
  }
  for (const [id, mesh] of playerMeshes) {
    if (!seenP.has(id)) {
      scene.remove(mesh);
      disposeObject(mesh);
      playerMeshes.delete(id);
    }
  }
  const seenD = new Set<string>();
  for (const d of lastSnap.deer) {
    seenD.add(d.id);
    let mesh = deerMeshes.get(d.id);
    if (!mesh) {
      mesh = makeDeerMesh(d.type, d.rarity);
      deerMeshes.set(d.id, mesh);
      scene.add(mesh);
    }
    mesh.position.set(d.x, d.y, d.z);
    mesh.rotation.y = d.yaw;
    if (mesh.userData.spinAntlers) mesh.rotation.y += performance.now() / 80;
  }
  for (const [id, mesh] of deerMeshes) {
    if (!seenD.has(id)) {
      scene.remove(mesh);
      disposeObject(mesh);
      deerMeshes.delete(id);
    }
  }
}

function updateCamera() {
  if (!lastSnap) return;
  const you = lastSnap.you;
  const eye = new THREE.Vector3(you.x, you.y + 1.6, you.z);
  const look = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  if (firstPerson) {
    camera.position.copy(eye);
    camera.position.y = Math.max(1.2, camera.position.y);
    camera.lookAt(eye.clone().add(look));
  } else {
    const indoors = Boolean(you.insideBuildingId);
    const back = look.clone().multiplyScalar(indoors ? -3.2 : -8);
    const desired = { x: you.x + back.x, y: you.y + (indoors ? 2.3 : 5.4), z: you.z + back.z };
    const resolved = resolveThirdPersonCamera(
      { x: you.x, y: you.y, z: you.z },
      desired,
      streamer?.buildings ?? [],
    );
    camera.position.set(resolved.x, Math.max(1.2, resolved.y), resolved.z);
    camera.lookAt(you.x, you.y + 1.4, you.z);
  }
  const assist = pickAimAssistTarget({
    origin: { x: you.x, y: you.y + 1.6, z: you.z },
    yaw,
    pitch,
    lastHitBy: you.lastHitBy,
    candidates: [
      ...lastSnap.deer.map((d) => ({ id: d.id, kind: 'deer' as const, x: d.x, y: d.y + 1, z: d.z })),
      ...lastSnap.players.filter((p) => p.id !== you.id).map((p) => ({ id: p.id, kind: 'player' as const, x: p.x, y: p.y + 1.4, z: p.z })),
    ],
  });
  void assist;
}

let lastChunkUpdate = 0;
async function frame(t: number) {
  requestAnimationFrame(frame);
  if (lastSnap && streamer && t - lastChunkUpdate > 250) {
    lastChunkUpdate = t;
    await streamer.update(lastSnap.you.x, lastSnap.you.z);
  }
  sendInput();
  syncMeshes();
  updateCamera();
  updateHud();
  if (lastSnap && streamer && manifest) {
    const chunks = [...streamer.loaded.values()].map((x) => x.chunk);
    drawMinimap($('minimap') as HTMLCanvasElement, {
      you: lastSnap.you,
      players: lastSnap.players,
      chunks,
      heat: lastSnap.heat,
      chunkSize: manifest.chunkSize,
    });
  }
  renderer.render(scene, camera);
}

$('play').onclick = () => {
  audio.ui();
  connect(($('name') as HTMLInputElement).value);
};
$('google').onclick = () => {
  if (!googleEnabled) {
    alert('Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest accounts work now.');
    return;
  }
  connect(($('name') as HTMLInputElement).value);
  setTimeout(() => ws?.send(JSON.stringify({ type: 'upgradeGoogle' })), 400);
};
$('camBtn').onclick = () => {
  firstPerson = !firstPerson;
};
$('muteBtn').onclick = () => {
  audio.setMuted(!audio.muted);
  $('muteBtn').textContent = audio.muted ? 'Unmute' : 'Mute';
};
$('creditsBtn').onclick = () => $('credits').classList.remove('hidden');
$('creditsClose').onclick = () => $('credits').classList.add('hidden');
$('teamCreate').onclick = () => ws?.send(JSON.stringify({ type: 'teamCreate', name: ($('teamName') as HTMLInputElement).value }));
$('teamLeave').onclick = () => ws?.send(JSON.stringify({ type: 'teamLeave' }));
$('upgradeBtn').onclick = () => ws?.send(JSON.stringify({ type: 'upgradeGoogle' }));

window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'v') firstPerson = !firstPerson;
  if (e.key >= '1' && e.key <= '5') ws?.send(JSON.stringify({ type: 'hotbar', slot: Number(e.key) }));
  if (e.key.toLowerCase() === 'e') ws?.send(JSON.stringify({ type: 'interact' }));
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('mousedown', (e) => {
  if (!gameOpen()) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('button, input, a, .panel, .modal')) return;
  if (!document.pointerLockElement) renderer.domElement.requestPointerLock?.();
  firing = true;
  audio.shoot();
});
window.addEventListener('mouseup', () => {
  firing = false;
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) firing = false;
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement) {
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.2, Math.min(1.2, pitch - e.movementY * 0.0022));
  }
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

bootConfig();
requestAnimationFrame(frame);

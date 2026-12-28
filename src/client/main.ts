import * as THREE from 'three';
import { pickAimAssistTarget } from '../shared/aimAssist.js';
import { resolveThirdPersonCamera } from '../shared/camera.js';
import { type ServerMessage } from '../shared/protocol.js';

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}
import type { HotbarSlot, MapManifest, Skills } from '../shared/types.js';
import { SKILL_IDS, type SkillId } from '../shared/constants.js';
import { averageDeerPower, canShowDeerHoverName, deerSightRange, rarityNameColor } from '../shared/deerRules.js';
import { ammoLabel, chatLineOpacity, clickPrefersInteract, escapeHtml, interactPrompt, levelLabel, MAX_STAMINA, panelHotkeyLabel, sessionMoveHintVisible, sessionReloadHintVisible, shouldRefreshSpawnScreen, skillChevrons, skillLabel, stepStamina, teamPanelHoldRender, toggleCollapsed } from '../shared/hudFormat.js';
import { WEAPONS } from '../shared/weapons.js';
import { GameAudio } from './audio.js';
import { ChunkStreamer } from './chunks.js';
import { bigMapPoint, drawBigMap, drawMinimap } from './minimap.js';
import type { MapChunk } from '../shared/types.js';
import { CritterField } from './critters.js';
import { disposeObject, makeDeerMesh, makePlayerMesh } from './models.js';
import { lerpPose, predictLocal, reconcileLocal, type Pose } from './predict.js';
import { mountGoogleButton, postGoogleIdToken, prepareGoogleSignIn } from './googleGis.js';
import { createGameRenderer } from './webgl.js';
import { webglNotice, webglUnavailableMessage } from '../shared/webgl.js';

const GOOGLE_G = `<svg class="gicon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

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
        <span class="google-wrap">
          <button id="google" class="google-btn">${GOOGLE_G}<span>Sign in with Google</span></button>
          <div id="googleGis" class="gis-overlay hidden"></div>
        </span>
        <button id="creditsBtn" class="secondary">Credits</button>
      </div>
      <p class="note" id="googleNote">Google sign-in activates once GOOGLE_CLIENT_ID is configured.</p>
    </div>
  </div>
  <div class="screen hidden" id="spawn">
    <div class="spawn-map-wrap">
      <h1>Choose spawn</h1>
      <p class="note">Click a spawn icon. Power badges show nearby deer strength. The first spawn has the weakest deer.</p>
      <div class="spawn-map-stage">
        <canvas id="spawnMap" width="1100" height="720"></canvas>
        <div id="spawnMarkers"></div>
      </div>
    </div>
  </div>
  <div id="game" class="hidden">
    <div class="hud">
      <div class="crosshair"></div>
      <div class="topbar panel">
        <div>
          <div id="who"></div>
          <div class="hpbar"><div id="hpfill"></div></div>
          <div class="stamina-row">
            <div class="staminabar"><div id="staminaFill"></div></div>
            <span class="stamina-meta"><svg class="run-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="14.2" cy="4.2" r="2.1" fill="currentColor"/><path fill="currentColor" d="M8.2 21.2 10 13.6 7.4 11.2 5 14.1 3.4 12.8 7.1 8.3l3.3 1.5 2.2-2.6 3.7 1.7-.8 2.1-2.4-1.1-1.5 2.1 2.3 2.2-1.1 6.9h-2.1l.7-4.6-2.1-1.7-1.2 6.4z"/></svg>[SHIFT]</span>
          </div>
        </div>
        <div id="xp"></div>
        <button id="camBtn" class="ghost">Camera (V)</button>
        <button id="settingsBtn" class="ghost" title="Settings">⚙ [ESC]</button>
        <span class="google-wrap">
          <button id="upgradeBtn" class="google-btn compact">${GOOGLE_G}<span>Login with Google</span></button>
          <div id="upgradeGis" class="gis-overlay hidden"></div>
        </span>
      </div>
      <div class="skills panel" id="skills"></div>
      <div class="chat-feed" id="chatFeed"></div>
      <input id="chatInput" class="chat-inline hidden" maxlength="160" placeholder="Chat" />
      <div class="hotbar panel" id="hotbar"></div>
      <div class="minimap-wrap panel"><canvas id="minimap" width="220" height="220"></canvas><div class="minimap-m">[M]</div></div>
      <div class="event panel hidden" id="eventLine"></div>
      <div class="teams panel" id="teams"></div>
      <div class="session-hint hidden" id="moveHint"><span>W</span><span>A</span><span>S</span><span>D</span><span>Space</span></div>
      <div class="session-hint hidden" id="reloadHint"><span>R</span> Reload</div>
      <div id="deerTags"></div>
      <div id="interactTip" class="interact-tip hidden"></div>
    </div>
  </div>
  <div class="modal hidden" id="bigmap">
    <div class="map-card">
      <div class="map-head"><strong>Mequon Madness</strong><span class="map-hint">[M] / Esc</span></div>
      <canvas id="bigmapCanvas" width="960" height="640"></canvas>
    </div>
  </div>
  <div class="modal hidden" id="settings">
    <div class="card">
      <h1>Settings</h1>
      <label>Master <input id="volMaster" type="range" min="0" max="100" value="100" /></label>
      <label>Music <input id="volMusic" type="range" min="0" max="100" value="70" /></label>
      <label>SFX <input id="volSfx" type="range" min="0" max="100" value="100" /></label>
      <button id="settingsClose">Close</button>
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
let googleClientId = '';
let googleNonce = '';
let googleClicksBound = false;
let googleUpgradeInSession = false;
let accountKind: 'guest' | 'google' = 'guest';
let playerId = '';
let localPose: Pose | null = null;
let prevSnap: Snap | null = null;
let snapAt = 0;
let lastFrame = performance.now();
let chunkBusy = false;
let mapOpen = false;
let hudKey = '';
let teamsKey = '';
let skillsCollapsed = false;
let teamsCollapsed = false;
let chatOpen = false;
let settingsOpen = false;
let fullMapChunks: MapChunk[] | null = null;
let spawnChoices: { id: string; label: string; x: number; z: number }[] = [];
let spawnMates: { id: string; name: string; x: number; z: number }[] = [];
let localStamina = MAX_STAMINA;
let localStaminaDelay = 0;
let choosingSpawn = false;
let spawnScreenGen = 0;
let firstSpawnDone = false;
let sessionMoved = false;
let shotOnce = false;
let reloadedOnce = false;
let lastMag = 12;
const chatSeenAt = new Map<string, number>();
const deerHurtAt = new Map<string, number>();
const remotePrev = new Map<string, Pose>();

function showWebglUnavailable(): void {
  const copy = webglUnavailableMessage();
  const overlay = document.createElement('div');
  overlay.id = 'webglError';
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="card webgl-card">
    <h1>${copy.title}</h1>
    <p>${copy.body}</p>
    <ol class="webgl-steps">
      <li>Restart the browser</li>
      <li>End a stuck GPU process</li>
      <li>Enable graphics acceleration</li>
    </ol>
    <button id="webglRetry">${copy.retryLabel}</button>
  </div>`;
  app.appendChild(overlay);
  overlay.querySelector('#webglRetry')?.addEventListener('click', () => location.reload());
}

function showWebglNotice(text: string | null): void {
  let notice = document.getElementById('webglNotice');
  if (!text) {
    notice?.classList.add('hidden');
    return;
  }
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'webglNotice';
    notice.className = 'webgl-notice panel';
    app.appendChild(notice);
  }
  notice.textContent = text;
  notice.classList.remove('hidden');
}

const createdRenderer = createGameRenderer();
if (!createdRenderer.ok) {
  showWebglUnavailable();
} else {
  const renderer = createdRenderer.value;
  let contextLost = false;
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
    showWebglNotice(webglNotice('lost'));
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    showWebglNotice(webglNotice('ready'));
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b7e0);
  scene.fog = new THREE.Fog(0x87b7e0, 180, 780);
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 980);
  scene.add(new THREE.HemisphereLight(0xfff2cc, 0x4d6a3a, 1.05));
  const sun = new THREE.DirectionalLight(0xffffff, 0.85);
  sun.position.set(40, 80, 20);
  scene.add(sun);

  const playerMeshes = new Map<string, THREE.Group>();
  const deerMeshes = new Map<string, THREE.Group>();
  const dropMeshes = new Map<string, THREE.Mesh>();
  const critters = new CritterField(scene);

  function $(id: string): HTMLElement {
    return document.getElementById(id)!;
  }

  function syncGoogleButtons() {
    const showGisUpgrade = Boolean(googleEnabled && googleClientId && accountKind !== 'google');
    $('upgradeBtn').closest('.google-wrap')?.classList.toggle('hidden', accountKind === 'google');
    $('upgradeGis').classList.toggle('hidden', !showGisUpgrade);
  }

  function mountGoogleButtons() {
    mountGoogleButton($('googleGis'), Math.max(220, $('google').offsetWidth || 220));
    mountGoogleButton($('upgradeGis'), Math.max(180, $('upgradeBtn').offsetWidth || 180));
  }

  async function bootConfig() {
    try {
      const cfg = await (await fetch('/api/auth/config')).json();
      googleEnabled = Boolean(cfg.googleEnabled && cfg.googleClientId);
      googleClientId = cfg.googleClientId || '';
      googleNonce = cfg.nonce || '';
      $('googleNote').textContent = googleEnabled
        ? 'Google sign-in is configured. Guests can upgrade mid-session without losing progress.'
        : 'Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest accounts work now.';
      if (googleEnabled && googleClientId) {
        await prepareGoogleSignIn(googleClientId, (idToken) => {
          void finishGoogleSignIn(idToken);
        }, googleNonce);
        mountGoogleButtons();
        $('googleGis').classList.remove('hidden');
        $('google').setAttribute('aria-hidden', 'true');
        $('upgradeBtn').setAttribute('aria-hidden', 'true');
        if (!googleClicksBound) {
          $('googleGis').addEventListener('click', () => {
            googleUpgradeInSession = false;
          }, true);
          $('upgradeGis').addEventListener('click', () => {
            googleUpgradeInSession = true;
            document.exitPointerLock?.();
          }, true);
          googleClicksBound = true;
        }
      }
      syncGoogleButtons();
    } catch {
      if (googleEnabled) {
        $('googleNote').textContent = 'Google sign-in could not load. Guest accounts still work.';
      }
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
      playerId = msg.playerId;
      localStorage.setItem(TOKEN_KEY, token);
      googleEnabled = msg.googleEnabled;
      accountKind = msg.kind;
      $('who').textContent = msg.name;
      syncGoogleButtons();
    } else if (msg.type === 'needSpawn') {
      spawnChoices = msg.spawns;
      spawnMates = msg.teammates;
      void showSpawnScreen();
    } else if (msg.type === 'snapshot') {
      prevSnap = lastSnap;
      lastSnap = msg;
      snapAt = performance.now();
      localStamina = msg.you.stamina ?? localStamina;
      const serverPose = { x: msg.you.x, y: msg.you.y, z: msg.you.z, yaw: msg.you.yaw };
      localPose = localPose ? reconcileLocal(localPose, serverPose) : serverPose;
      if (msg.you.mag < lastMag) shotOnce = true;
      if (msg.you.mag > lastMag) reloadedOnce = true;
      lastMag = msg.you.mag;
      for (const d of msg.deer) {
        const before = prevSnap?.deer.find((o) => o.id === d.id);
        if (before && d.hp < before.hp) deerHurtAt.set(d.id, performance.now());
      }
      if (msg.you.alive === false) {
        spawnMates = msg.players
          .filter((p) => p.alive && p.teamId && p.teamId === msg.you.teamId && p.id !== msg.you.id)
          .map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z }));
        if (shouldRefreshSpawnScreen(msg.you.alive, choosingSpawn)) {
          choosingSpawn = true;
          void showSpawnScreen();
        }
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
      googleUpgradeInSession = true;
      if (!googleEnabled || !googleClientId) explainGoogleUnavailable();
    } else if (msg.type === 'error') {
      alert(msg.message);
    }
  }

  async function ensureManifest() {
    if (manifest) return manifest;
    const loaded = (await (await fetch('/maps/mequon-madness/manifest.json')).json()) as MapManifest;
    manifest = loaded;
    streamer = new ChunkStreamer(scene, loaded, 'mequon-madness');
    return loaded;
  }

  async function loadFullMap(): Promise<MapChunk[]> {
    if (fullMapChunks) return fullMapChunks;
    const man = await ensureManifest();
    const chunks: MapChunk[] = [];
    for (let i = 0; i < man.chunks.length; i += 40) {
      const batch = man.chunks.slice(i, i + 40);
      const loaded = await Promise.all(batch.map(async (c) => {
        const res = await fetch(`/maps/${man.id}/chunks/${c.cx}_${c.cz}.json`);
        return res.ok ? ((await res.json()) as MapChunk) : null;
      }));
      for (const chunk of loaded) if (chunk) chunks.push(chunk);
    }
    fullMapChunks = chunks;
    return chunks;
  }

  async function showSpawnScreen() {
    const gen = ++spawnScreenGen;
    choosingSpawn = true;
    $('login').classList.add('hidden');
    $('game').classList.add('hidden');
    $('spawn').classList.remove('hidden');
    document.exitPointerLock?.();
    const man = await ensureManifest();
    const chunks = await loadFullMap();
    if (gen !== spawnScreenGen || !choosingSpawn) return;
    const canvas = $('spawnMap') as HTMLCanvasElement;
    drawBigMap(canvas, {
      you: { x: man.spawns[0]?.x || 0, z: man.spawns[0]?.z || 0, yaw: 0, teamId: lastSnap?.you.teamId ?? null },
      players: [],
      chunks,
      heat: lastSnap?.heat || [],
      chunkSize: man.chunkSize,
      worldSize: man.worldSize,
    });
    const markers = $('spawnMarkers');
    markers.innerHTML = '';
    const origin = man.spawns[0] || { x: 0, z: 0 };
    const mapCssW = canvas.clientWidth || 1;
    const mapCssH = canvas.clientHeight || 1;
    for (const s of spawnChoices.length ? spawnChoices : man.spawns) {
      const pt = bigMapPoint(canvas, chunks, s.x, s.z, man.chunkSize, man.worldSize);
      const power = averageDeerPower(s.x, s.z, origin, man.worldSize);
      const btn = document.createElement('button');
      btn.className = 'spawn-marker';
      btn.style.left = `${(pt.x / mapCssW) * 100}%`;
      btn.style.top = `${(pt.y / mapCssH) * 100}%`;
      btn.innerHTML = `<span class="spawn-pin"></span><span class="spawn-label">${s.label}</span><span class="spawn-power">Pwr ${power.toFixed(1)}</span>`;
      btn.onclick = () => {
        ws?.send(JSON.stringify({ type: 'spawn', spawnId: s.id }));
        void enterGame();
      };
      markers.appendChild(btn);
    }
    for (const t of spawnMates) {
      const pt = bigMapPoint(canvas, chunks, t.x, t.z, man.chunkSize, man.worldSize);
      const btn = document.createElement('button');
      btn.className = 'spawn-marker mate';
      btn.style.left = `${(pt.x / mapCssW) * 100}%`;
      btn.style.top = `${(pt.y / mapCssH) * 100}%`;
      btn.innerHTML = `<span class="spawn-pin mate"></span><span class="spawn-label">${t.name}</span>`;
      btn.onclick = () => {
        ws?.send(JSON.stringify({ type: 'spawn', teammateId: t.id }));
        void enterGame();
      };
      markers.appendChild(btn);
    }
  }

  async function enterGame() {
    spawnScreenGen += 1;
    choosingSpawn = false;
    $('spawn').classList.add('hidden');
    $('game').classList.remove('hidden');
    if (googleEnabled && googleClientId) mountGoogleButtons();
    if (!renderer.domElement.parentElement) $('game').prepend(renderer.domElement);
    await ensureManifest();
    if (!firstSpawnDone) {
      $('moveHint').classList.remove('hidden');
    }
    firstSpawnDone = true;
    syncPointerLock();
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
    return !$('game').classList.contains('hidden') && !choosingSpawn;
  }

  function typingInField(): boolean {
    const el = document.activeElement;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  }

  function sendInput() {
    if (!ws || ws.readyState !== WebSocket.OPEN || !lastSnap) return;
    const blocked = typingInField();
    const mx = blocked ? 0 : (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
    const mz = blocked ? 0 : (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
    ws.send(
      JSON.stringify({
        type: 'input',
        seq: ++seq,
        mx,
        mz,
        yaw,
        pitch,
        sprint: keys.has('shift') && localStamina > 1,
        jump: keys.has(' '),
        fire: firing,
        reload: keys.has('r'),
      }),
    );
  }

  const raycaster = new THREE.Raycaster();
  function aimedObjects(objects: THREE.Object3D[]): THREE.Intersection[] {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    return raycaster.intersectObjects(objects, true);
  }

  function aimedInteractable(): boolean {
    if (!lastSnap || !localPose) return false;
    const objects: THREE.Object3D[] = [...dropMeshes.values()];
    if (streamer) {
      for (const { group } of streamer.loaded.values()) {
        if (!group) continue;
        group.traverse((obj) => {
          if ((obj as THREE.Mesh).userData?.chestId) objects.push(obj);
        });
      }
    }
    const hit = aimedObjects(objects)[0];
    if (!hit) return false;
    const chestId = (hit.object as THREE.Mesh).userData?.chestId as string | undefined;
    if (chestId) {
      const chest = lastSnap.chests.find((c) => c.id === chestId);
      return Boolean(chest && Math.hypot(chest.x - localPose.x, chest.z - localPose.z) <= 3.4);
    }
    for (const drop of lastSnap.drops) {
      if (Math.hypot(drop.x - hit.point.x, drop.z - hit.point.z) < 1.2 && Math.hypot(drop.x - localPose.x, drop.z - localPose.z) <= 2.6) {
        return true;
      }
    }
    return false;
  }

  function aimedInteractTarget(): { name: string } | null {
    if (!lastSnap || !localPose) return null;
    const objects: THREE.Object3D[] = [...dropMeshes.values()];
    if (streamer) {
      for (const { group } of streamer.loaded.values()) {
        if (!group) continue;
        group.traverse((obj) => {
          if ((obj as THREE.Mesh).userData?.chestId) objects.push(obj);
        });
      }
    }
    const hit = aimedObjects(objects)[0];
    if (hit) {
      const chestId = (hit.object as THREE.Mesh).userData?.chestId as string | undefined;
      if (chestId) {
        const chest = lastSnap.chests.find((c) => c.id === chestId);
        if (chest && !chest.open && Math.hypot(chest.x - localPose.x, chest.z - localPose.z) <= 3.4) {
          return { name: 'Chest' };
        }
      }
      for (const drop of lastSnap.drops) {
        if (Math.hypot(drop.x - hit.point.x, drop.z - hit.point.z) < 1.2 && Math.hypot(drop.x - localPose.x, drop.z - localPose.z) <= 2.6) {
          return { name: drop.label };
        }
      }
    }
    let nearest: { name: string; dist: number } | null = null;
    for (const drop of lastSnap.drops) {
      const d = Math.hypot(drop.x - localPose.x, drop.z - localPose.z);
      if (d <= 5.5 && (!nearest || d < nearest.dist)) nearest = { name: drop.label, dist: d };
    }
    for (const chest of lastSnap.chests) {
      if (chest.open) continue;
      const d = Math.hypot(chest.x - localPose.x, chest.z - localPose.z);
      if (d <= 6.5 && (!nearest || d < nearest.dist)) nearest = { name: 'Chest', dist: d };
    }
    return nearest ? { name: nearest.name } : null;
  }

  function updateInteractTip(): void {
    const tip = $('interactTip');
    const target = gameOpen() && !mapOpen ? aimedInteractTarget() : null;
    if (!target) {
      tip.classList.add('hidden');
      return;
    }
    tip.textContent = interactPrompt(target.name);
    tip.classList.remove('hidden');
  }

  function aimedDeerId(): string | null {
    const hit = aimedObjects([...deerMeshes.values()])[0];
    if (hit) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        for (const [id, mesh] of deerMeshes) if (mesh === obj) return id;
        obj = obj.parent;
      }
    }
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.updateProjectionMatrix();
    let best: string | null = null;
    let bestDist = 280;
    for (const [id, mesh] of deerMeshes) {
      const pos = mesh.position.clone();
      pos.y += 1.2;
      pos.project(camera);
      if (pos.z > 1 || pos.z < -1) continue;
      const sx = (pos.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-pos.y * 0.5 + 0.5) * window.innerHeight;
      const dist = Math.hypot(sx - window.innerWidth / 2, sy - window.innerHeight / 2);
      if (dist < bestDist) {
        bestDist = dist;
        best = id;
      }
    }
    return best;
  }

  function updateDeerTags(): void {
    const root = $('deerTags');
    if (!lastSnap) {
      root.innerHTML = '';
      return;
    }
    const hover = aimedDeerId();
    const now = Date.now();
    const bits: string[] = [];
    const px = localPose?.x ?? lastSnap.you.x;
    const pz = localPose?.z ?? lastSnap.you.z;
    for (const d of lastSnap.deer) {
      const mesh = deerMeshes.get(d.id);
      if (!mesh) continue;
      const showHp = (deerHurtAt.get(d.id) || 0) + 4000 > performance.now() || d.hurtUntil > now;
      const showName = canShowDeerHoverName({
        dist: Math.hypot(d.x - px, d.z - pz),
        sight: deerSightRange(d.type),
        hurt: showHp,
        hovering: hover === d.id,
      });
      if (!showHp && !showName) continue;
      const pos = mesh.position.clone();
      pos.y += 2.1;
      pos.project(camera);
      if (pos.z > 1 || pos.z < -1) continue;
      const x = (pos.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-pos.y * 0.5 + 0.5) * window.innerHeight;
      const hp = Math.max(0, (d.hp / d.maxHp) * 100);
      bits.push(`<div class="deer-tag" style="left:${x}px;top:${y}px;color:${rarityNameColor(d.rarity)}">${showName ? d.name : ''}${showHp ? `<div class="deer-hp"><div style="width:${hp}%"></div></div>` : ''}</div>`);
    }
    root.innerHTML = bits.join('');
  }

  function updateHud() {
    if (!lastSnap) return;
    const you = lastSnap.you;
    $('hpfill').style.width = `${Math.max(0, (you.hp / you.maxHp) * 100)}%`;
    $('staminaFill').style.width = `${Math.max(0, (localStamina / MAX_STAMINA) * 100)}%`;
    $('xp').textContent = `${levelLabel(you.level)} · XP ${you.xp}`;
    const nextKey = JSON.stringify({
      hp: you.hp,
      mag: you.mag,
      ammo: you.ammo,
      weapon: you.weapon,
      hotbar: you.hotbar,
      skills: you.skills,
      unspent: you.unspent,
      alive: you.alive,
      chat: lastSnap.chat?.length,
    });
    syncTeamsPanel();
    updateSessionHints();
    if (nextKey === hudKey) return;
    hudKey = nextKey;
    const hotbar = $('hotbar');
    hotbar.innerHTML = you.hotbar
      .map((slot, i) => {
        if (!slot) return `<div class="slot ${''}">${i + 1}<br>—</div>`;
        const active = i === you.hotbarSlot;
        return `<div class="slot ${active ? 'active' : ''}">${i + 1}<br>${WEAPONS[slot.weapon].name}<div class="ammo">${ammoLabel(slot.weapon, slot.mag, you.ammo)}</div></div>`;
      })
      .join('');
    $('skills').classList.toggle('can-upgrade', you.unspent > 0);
    const skills = you.skills as Skills;
    $('skills').classList.toggle('collapsed', skillsCollapsed);
    $('skills').innerHTML = `<button type="button" class="panel-toggle" id="skillsToggle">${panelHotkeyLabel('Skills', 'K')}</button>
      <div class="panel-body">${SKILL_IDS.map((k) => {
      const level = skills[k];
      const pips = skillChevrons(level).map((on) => `<span class="chev ${on ? 'on' : ''}">❯</span>`).join('');
      return `<button class="skill-row ${you.unspent > 0 ? 'ready' : ''}" data-skill="${k}" ${you.unspent > 0 ? '' : 'disabled'}><span>${skillLabel(k as SkillId)}${you.unspent > 0 ? ' +' : ''}</span><span class="chevs">${pips}</span></button>`;
    }).join('')}</div>`;
    $('skillsToggle').onclick = () => setSkillsCollapsed(toggleCollapsed(skillsCollapsed));
    $('skills').querySelectorAll('button[data-skill]').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'skill', skill: (btn as HTMLElement).dataset.skill }));
    });
    renderChat();
  }

  function updateSessionHints(): void {
    const moving = sessionMoved || keys.has('w') || keys.has('a') || keys.has('s') || keys.has('d') || keys.has(' ');
    if (moving) sessionMoved = true;
    $('moveHint').classList.toggle('hidden', !sessionMoveHintVisible({ firstSpawnDone: false, moved: sessionMoved }) || !firstSpawnDone);
    $('reloadHint').classList.toggle('hidden', !sessionReloadHintVisible({ shotOnce, reloadedOnce }));
  }

  function uiNeedsCursor(): boolean {
    return mapOpen || settingsOpen || chatOpen || (!skillsCollapsed && gameOpen());
  }

  function syncPointerLock(): void {
    if (!gameOpen()) return;
    if (uiNeedsCursor()) document.exitPointerLock?.();
    else renderer.domElement.requestPointerLock?.();
  }

  function setSkillsCollapsed(collapsed: boolean): void {
    skillsCollapsed = collapsed;
    $('skills').classList.toggle('collapsed', skillsCollapsed);
    syncPointerLock();
  }

  function setTeamsCollapsed(collapsed: boolean): void {
    teamsCollapsed = collapsed;
    $('teams').classList.toggle('collapsed', teamsCollapsed);
  }

  function syncTeamsPanel(): void {
    if (!lastSnap) return;
    const inputFocused = document.activeElement instanceof HTMLInputElement && document.activeElement.id === 'teamName';
    if (teamPanelHoldRender(inputFocused, lastSnap.you.teamId)) return;
    const nextTeamsKey = JSON.stringify({ teamId: lastSnap.you.teamId, teams: lastSnap.teams });
    if (nextTeamsKey === teamsKey) return;
    teamsKey = nextTeamsKey;
    renderTeams();
  }

  function renderTeams(): void {
    if (!lastSnap) return;
    const you = lastSnap.you;
    const box = $('teams');
    box.classList.toggle('collapsed', teamsCollapsed);
    const header = `<button type="button" class="panel-toggle" id="teamsToggle">${panelHotkeyLabel('Teams', 'T')}</button>`;
    if (!you.teamId) {
      box.innerHTML = `${header}<div class="panel-body">
        <button id="teamCreate">Create Team</button>
        <div id="teamCreateRow" class="hidden"><input id="teamName" maxlength="24" placeholder="Team name" /><button id="teamCreateGo">Create</button></div>
        <div class="team-scroll">${lastSnap.teams.map((t) => `<div class="team-line"><span>${t.name}</span><button data-join="${t.id}">Join</button></div>`).join('') || '<div class="note">No teams yet</div>'}</div>
      </div>`;
      $('teamsToggle').onclick = () => setTeamsCollapsed(toggleCollapsed(teamsCollapsed));
      $('teamCreate').onclick = () => $('teamCreateRow').classList.remove('hidden');
      const go = document.getElementById('teamCreateGo');
      if (go) go.onclick = () => ws?.send(JSON.stringify({ type: 'teamCreate', name: ($('teamName') as HTMLInputElement).value }));
      box.querySelectorAll('button[data-join]').forEach((btn) => {
        (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'teamJoin', teamId: (btn as HTMLElement).dataset.join }));
      });
      return;
    }
    const team = lastSnap.teams.find((t) => t.id === you.teamId);
    box.innerHTML = `${header}<div class="panel-body">
      <div class="team-title">${escapeHtml(team?.name || 'Team')}</div>
      <div class="team-scroll">${(team?.members || []).map((m) => `<div>${escapeHtml(m.name)}</div>`).join('')}</div>
      <div class="team-title">Join requests</div>
      <div class="team-scroll">${(team?.pending || []).map((p) => `<div class="team-line"><span>${escapeHtml(p.name)}</span><button data-approve="${p.id}">Approve</button><button class="secondary" data-decline="${p.id}">Decline</button></div>`).join('') || '<div class="note">None</div>'}</div>
      <button id="teamLeave" class="secondary">Leave</button>
    </div>`;
    $('teamsToggle').onclick = () => setTeamsCollapsed(toggleCollapsed(teamsCollapsed));
    $('teamLeave').onclick = () => ws?.send(JSON.stringify({ type: 'teamLeave' }));
    box.querySelectorAll('button[data-approve]').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'teamApprove', playerId: (btn as HTMLElement).dataset.approve }));
    });
    box.querySelectorAll('button[data-decline]').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'teamDecline', playerId: (btn as HTMLElement).dataset.decline }));
    });
  }

  function renderChat(): void {
    if (!lastSnap) return;
    const now = performance.now();
    const feed = $('chatFeed');
    const lines = (lastSnap.chat || []).slice(-12);
    for (const m of lines) if (!chatSeenAt.has(m.id)) chatSeenAt.set(m.id, now);
    feed.innerHTML = lines
      .map((m) => {
        const opacity = chatLineOpacity(now - (chatSeenAt.get(m.id) || now));
        if (opacity <= 0 && !chatOpen) return '';
        return `<div class="${m.kind === 'join' ? 'chat-join' : 'chat-normal'}" style="opacity:${opacity}">${m.kind === 'join' ? escapeHtml(m.text) : `${escapeHtml(m.from)}: ${escapeHtml(m.text)}`}</div>`;
      })
      .join('');
  }

  function interpAlpha(): number {
    return Math.max(0, Math.min(1, (performance.now() - snapAt) / 50));
  }

  function remotePose(id: string, now: Pose): Pose {
    const prev = remotePrev.get(id) || now;
    return lerpPose(prev, now, interpAlpha());
  }

  function syncMeshes() {
    if (!lastSnap) return;
    const seenP = new Set<string>();
    for (const p of lastSnap.players) {
      seenP.add(p.id);
      let mesh = playerMeshes.get(p.id);
      if (!mesh) {
        const self = p.id === lastSnap.you.id;
        const mate = Boolean(p.teamId && p.teamId === lastSnap.you.teamId);
        mesh = makePlayerMesh(self ? 0x3d6ea8 : mate ? 0x3d9a62 : 0xb85a3a);
        playerMeshes.set(p.id, mesh);
        scene.add(mesh);
      }
      const pose = p.id === lastSnap.you.id && localPose
        ? localPose
        : remotePose(p.id, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
      mesh.position.set(pose.x, pose.y, pose.z);
      mesh.rotation.y = p.id === lastSnap.you.id ? yaw : pose.yaw;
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
      const before = prevSnap?.deer.find((o) => o.id === d.id);
      const pose = remotePose(d.id, { x: d.x, y: d.y, z: d.z, yaw: d.yaw });
      if (before) {
        const blended = lerpPose({ x: before.x, y: before.y, z: before.z, yaw: before.yaw }, { x: d.x, y: d.y, z: d.z, yaw: d.yaw }, interpAlpha());
        mesh.position.set(blended.x, blended.y, blended.z);
        mesh.rotation.y = blended.yaw;
      } else {
        mesh.position.set(pose.x, pose.y, pose.z);
        mesh.rotation.y = pose.yaw;
      }
      if (mesh.userData.spinAntlers) {
        const antlers = mesh.children.filter((c) => c instanceof THREE.Mesh && (c as THREE.Mesh).geometry?.type === 'ConeGeometry');
        for (const ant of antlers) ant.rotation.y = performance.now() / 80;
      }
    }
    for (const [id, mesh] of deerMeshes) {
      if (!seenD.has(id)) {
        scene.remove(mesh);
        disposeObject(mesh);
        deerMeshes.delete(id);
      }
    }
  }

  function syncLoot() {
    if (!lastSnap || !streamer) return;
    const open = new Map((lastSnap.chests || []).map((c) => [c.id, c.open]));
    for (const { group } of streamer.loaded.values()) {
      if (!group) continue;
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        const id = mesh.userData?.chestId as string | undefined;
        if (!id || !mesh.material || Array.isArray(mesh.material)) return;
        const mat = mesh.material as THREE.MeshLambertMaterial;
        mat.color.setHex(open.get(id) ? 0x4a2c18 : 0xf07818);
      });
    }
    const seen = new Set<string>();
    for (const drop of lastSnap.drops || []) {
      seen.add(drop.id);
      let mesh = dropMeshes.get(drop.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.BoxGeometry(drop.kind === 'weapon' ? 0.95 : 0.58, 0.34, drop.kind === 'weapon' ? 0.38 : 0.58),
          new THREE.MeshLambertMaterial({
            color: drop.kind === 'weapon' ? 0xf0d36a : 0xfff6e8,
            emissive: drop.kind === 'weapon' ? 0x6a5410 : 0x5a5340,
          }),
        );
        dropMeshes.set(drop.id, mesh);
        scene.add(mesh);
      }
      const ground = streamer?.groundHeight(drop.x, drop.z) ?? 0;
      mesh.position.set(drop.x, ground + 0.28 + Math.sin(performance.now() / 220) * 0.06, drop.z);
      mesh.rotation.y = performance.now() / 700;
    }
    for (const [id, mesh] of dropMeshes) {
      if (!seen.has(id)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        dropMeshes.delete(id);
      }
    }
  }

  function updateCamera() {
    if (!lastSnap) return;
    const you = lastSnap.you;
    const px = localPose?.x ?? you.x;
    const py = localPose?.y ?? you.y;
    const pz = localPose?.z ?? you.z;
    if (![px, py, pz, yaw, pitch].every(Number.isFinite)) return;
    const eye = new THREE.Vector3(px, py + 1.6, pz);
    const look = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    if (look.lengthSq() < 1e-6) look.set(0, 0, 1);
    if (firstPerson) {
      camera.position.copy(eye);
      camera.position.y = Math.max(py + 1.2, camera.position.y);
      camera.lookAt(eye.clone().add(look));
    } else {
      const indoors = Boolean(you.insideBuildingId);
      const back = look.clone().multiplyScalar(indoors ? -3.2 : -8);
      const desired = { x: px + back.x, y: py + (indoors ? 2.3 : 5.4), z: pz + back.z };
      const resolved = resolveThirdPersonCamera(
        { x: px, y: py, z: pz },
        desired,
        streamer?.buildings ?? [],
      );
      const cx = Number.isFinite(resolved.x) ? resolved.x : px;
      const cy = Number.isFinite(resolved.y) ? resolved.y : py + 1.7;
      const cz = Number.isFinite(resolved.z) ? resolved.z : pz - 0.8;
      camera.position.set(cx, Math.max(py + 1.2, cy), cz);
      const target = new THREE.Vector3(px, py + 1.4, pz);
      if (camera.position.distanceToSquared(target) < 0.04) camera.position.z -= 0.7;
      camera.lookAt(target);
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
  function frame(t: number) {
    requestAnimationFrame(frame);
    if (contextLost) return;
    const dt = Math.min(0.05, Math.max(0, (t - lastFrame) / 1000));
    lastFrame = t;
    if (lastSnap && localPose && !typingInField()) {
      localPose = predictLocal(
        localPose,
        {
          mx: (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0),
          mz: (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0),
          yaw,
          sprint: keys.has('shift') && localStamina > 1,
        },
        lastSnap.you.skills,
        streamer?.buildings ?? [],
        dt,
        (x, z) => streamer?.groundHeight(x, z) ?? 0,
      );
    }
    if (lastSnap && streamer && !chunkBusy && t - lastChunkUpdate > 250) {
      lastChunkUpdate = t;
      chunkBusy = true;
      const at = localPose || lastSnap.you;
      void streamer.update(at.x, at.z).finally(() => {
        chunkBusy = false;
      });
    }
    const moving = keys.has('w') || keys.has('a') || keys.has('s') || keys.has('d');
    const staminaStep = stepStamina(localStamina, keys.has('shift') && localStamina > 1, moving, dt, localStaminaDelay);
    localStamina = staminaStep.stamina;
    localStaminaDelay = staminaStep.delayLeftMs;
    sendInput();
    syncMeshes();
    syncLoot();
    if (lastSnap && streamer) {
      const at = localPose || lastSnap.you;
      critters.update(at.x, at.z, streamer.loadedChunks(), (x, z) => streamer!.groundHeight(x, z), dt);
    }
    updateCamera();
    updateHud();
    updateDeerTags();
    updateInteractTip();
    if (lastSnap && streamer && manifest) {
      const chunks = [...streamer.loaded.values()].map((x) => x.chunk);
      const you = localPose ? { ...lastSnap.you, x: localPose.x, z: localPose.z, yaw } : { ...lastSnap.you, yaw };
      drawMinimap($('minimap') as HTMLCanvasElement, {
        you,
        players: lastSnap.players,
        chunks,
        heat: lastSnap.heat,
        chunkSize: manifest.chunkSize,
      });
      if (mapOpen) {
        const mapChunks = fullMapChunks || chunks;
        drawBigMap($('bigmapCanvas') as HTMLCanvasElement, {
          you,
          players: lastSnap.players,
          chunks: mapChunks,
          heat: lastSnap.heat,
          chunkSize: manifest.chunkSize,
          worldSize: manifest.worldSize,
        });
      }
    }
    if (lastSnap) {
      for (const p of lastSnap.players) remotePrev.set(p.id, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
    }
    renderer.render(scene, camera);
  }

  $('play').onclick = () => {
    audio.ui();
    connect(($('name') as HTMLInputElement).value);
  };
  async function finishGoogleSignIn(idToken: string) {
    try {
      const upgradeInSession = googleUpgradeInSession;
      const result = await postGoogleIdToken(idToken, token || undefined, googleNonce || undefined);
      const switchedAccount = Boolean(playerId && result.playerId !== playerId);
      token = result.token;
      playerId = result.playerId;
      localStorage.setItem(TOKEN_KEY, token);
      accountKind = 'google';
      syncGoogleButtons();
      void bootConfig();
      if (!upgradeInSession || switchedAccount || !ws || ws.readyState !== WebSocket.OPEN) {
        if (ws && ws.readyState === WebSocket.OPEN) ws.close();
        connect(result.name);
      } else {
        $('who').textContent = result.name;
      }
    } catch (err) {
      void bootConfig();
      alert(err instanceof Error ? err.message : 'Google sign-in failed');
    }
  }

  function explainGoogleUnavailable() {
    alert('Google sign-in activates once GOOGLE_CLIENT_ID is configured. Guest accounts work now.');
  }

  $('google').onclick = () => {
    audio.ui();
    if (googleEnabled && googleClientId) return;
    explainGoogleUnavailable();
  };
  $('camBtn').onclick = () => {
    firstPerson = !firstPerson;
  };
  function applyVolumes() {
    audio.setVolumes(
      Number(($('volMaster') as HTMLInputElement).value) / 100,
      Number(($('volMusic') as HTMLInputElement).value) / 100,
      Number(($('volSfx') as HTMLInputElement).value) / 100,
    );
  }
  function setSettingsOpen(open: boolean) {
    settingsOpen = open;
    $('settings').classList.toggle('hidden', !open);
    if (open) document.exitPointerLock?.();
    else syncPointerLock();
  }
  function setChatOpen(open: boolean) {
    chatOpen = open;
    $('chatInput').classList.toggle('hidden', !open);
    if (open) {
      document.exitPointerLock?.();
      ($('chatInput') as HTMLInputElement).focus();
    } else {
      ($('chatInput') as HTMLInputElement).blur();
      syncPointerLock();
    }
  }
  $('settingsBtn').onclick = () => setSettingsOpen(!settingsOpen);
  $('settingsClose').onclick = () => setSettingsOpen(false);
  $('volMaster').oninput = applyVolumes;
  $('volMusic').oninput = applyVolumes;
  $('volSfx').oninput = applyVolumes;
  $('creditsBtn').onclick = () => $('credits').classList.remove('hidden');
  $('creditsClose').onclick = () => $('credits').classList.add('hidden');
  $('upgradeBtn').onclick = () => {
    if (googleEnabled && googleClientId) return;
    explainGoogleUnavailable();
  };
  $('chatInput').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      ($('chatInput') as HTMLInputElement).value = '';
      setChatOpen(false);
      return;
    }
    if (e.key !== 'Enter') return;
    const input = $('chatInput') as HTMLInputElement;
    const text = input.value;
    input.value = '';
    if (text.trim()) ws?.send(JSON.stringify({ type: 'chat', text }));
    setChatOpen(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (chatOpen) {
        setChatOpen(false);
        return;
      }
      if (mapOpen) {
        mapOpen = false;
        $('bigmap').classList.add('hidden');
        syncPointerLock();
        return;
      }
      if (!$('credits').classList.contains('hidden')) return;
      if (gameOpen()) setSettingsOpen(!settingsOpen);
      return;
    }
    if (e.key === 'Enter' && gameOpen() && !chatOpen && !settingsOpen && !typingInField()) {
      setChatOpen(true);
      return;
    }
    if (typingInField()) return;
    keys.add(e.key.toLowerCase());
    if (['w', 'a', 's', 'd', ' '].includes(e.key.toLowerCase()) || e.key === ' ') sessionMoved = true;
    if (e.key.toLowerCase() === 'r') reloadedOnce = true;
    if (e.key.toLowerCase() === 'v') firstPerson = !firstPerson;
    if (e.key.toLowerCase() === 'm' && gameOpen()) {
      mapOpen = !mapOpen;
      $('bigmap').classList.toggle('hidden', !mapOpen);
      if (mapOpen) void loadFullMap();
      syncPointerLock();
    }
    if (e.key.toLowerCase() === 'k' && gameOpen()) setSkillsCollapsed(toggleCollapsed(skillsCollapsed));
    if (e.key.toLowerCase() === 't' && gameOpen()) setTeamsCollapsed(toggleCollapsed(teamsCollapsed));
    if (e.key >= '1' && e.key <= '5') ws?.send(JSON.stringify({ type: 'hotbar', slot: Number(e.key) }));
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('mousedown', (e) => {
    if (!gameOpen() || settingsOpen || chatOpen || mapOpen) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, a, .panel, .modal')) return;
    if (!document.pointerLockElement && skillsCollapsed) renderer.domElement.requestPointerLock?.();
    if (clickPrefersInteract(aimedInteractable())) {
      firing = false;
      ws?.send(JSON.stringify({ type: 'interact' }));
      return;
    }
    firing = true;
    audio.shoot();
    shotOnce = true;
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
}

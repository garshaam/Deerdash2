import * as THREE from 'three';
import { pickAimAssistTarget } from '../shared/aimAssist.js';
import { resolveThirdPersonCamera } from '../shared/camera.js';
import { type ServerMessage } from '../shared/protocol.js';

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}
import type { MapManifest, Skills } from '../shared/types.js';
import { SKILL_IDS, type SkillId } from '../shared/constants.js';
import { ammoLabel, panelHotkeyLabel, skillChevrons, skillLabel, teamPanelHoldRender, toggleCollapsed } from '../shared/hudFormat.js';
import { WEAPONS } from '../shared/weapons.js';
import { GameAudio } from './audio.js';
import { ChunkStreamer } from './chunks.js';
import { drawBigMap, drawMinimap } from './minimap.js';
import { disposeObject, makeDeerMesh, makePlayerMesh } from './models.js';
import { lerpPose, predictLocal, reconcileLocal, type Pose } from './predict.js';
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
        <button id="google" class="google-btn">${GOOGLE_G}<span>Sign in with Google</span></button>
        <button id="creditsBtn" class="secondary">Credits</button>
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
        <button id="upgradeBtn" class="google-btn compact">${GOOGLE_G}<span>Login with Google</span></button>
      </div>
      <div class="skills panel" id="skills"></div>
      <div class="hotbar panel" id="hotbar"></div>
      <div class="minimap-wrap panel"><canvas id="minimap" width="220" height="220"></canvas></div>
      <div class="help panel">WASD move · Shift sprint · Space jump · Mouse aim/fire · R reload · 1-5 weapons · E interact · V camera · M map · K skills · T teams</div>
      <div class="event panel hidden" id="eventLine"></div>
      <div class="teams panel" id="teams"></div>
      <div class="chat panel">
        <div id="chatLog" class="chat-log"></div>
        <input id="chatInput" maxlength="160" placeholder="Chat" />
      </div>
    </div>
  </div>
  <div class="modal hidden" id="bigmap">
    <div class="map-card">
      <div class="map-head"><strong>Mequon Madness</strong><button id="bigmapClose" class="secondary">Close</button></div>
      <canvas id="bigmapCanvas" width="960" height="640"></canvas>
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
  scene.fog = new THREE.Fog(0x87b7e0, 140, 620);
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 800);
  scene.add(new THREE.HemisphereLight(0xfff2cc, 0x4d6a3a, 1.05));
  const sun = new THREE.DirectionalLight(0xffffff, 0.85);
  sun.position.set(40, 80, 20);
  scene.add(sun);

  const playerMeshes = new Map<string, THREE.Group>();
  const deerMeshes = new Map<string, THREE.Group>();
  const dropMeshes = new Map<string, THREE.Mesh>();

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
      prevSnap = lastSnap;
      lastSnap = msg;
      snapAt = performance.now();
      const serverPose = { x: msg.you.x, y: msg.you.y, z: msg.you.z, yaw: msg.you.yaw };
      localPose = localPose ? reconcileLocal(localPose, serverPose) : serverPose;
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
    if (nextKey === hudKey) return;
    hudKey = nextKey;
    const hotbar = $('hotbar');
    hotbar.innerHTML = you.hotbar
      .map((w, i) => {
        if (!w) return `<div class="slot ${''}">${i + 1}<br>—</div>`;
        const mag = w === you.weapon ? you.mag : WEAPONS[w].magSize;
        return `<div class="slot ${w === you.weapon ? 'active' : ''}">${i + 1}<br>${WEAPONS[w].name}<div class="ammo">${ammoLabel(w, mag, you.ammo)}</div></div>`;
      })
      .join('');
    const skills = you.skills as Skills;
    $('skills').classList.toggle('collapsed', skillsCollapsed);
    $('skills').innerHTML = `<button type="button" class="panel-toggle" id="skillsToggle">${panelHotkeyLabel('Skills', 'K')}</button>
      <div class="panel-body"><div class="skills-sp">SP ${you.unspent}</div>${SKILL_IDS.map((k) => {
      const level = skills[k];
      const pips = skillChevrons(level).map((on) => `<span class="chev ${on ? 'on' : ''}">❯</span>`).join('');
      return `<button class="skill-row" data-skill="${k}" ${you.unspent > 0 ? '' : 'disabled'}><span>${skillLabel(k as SkillId)}</span><span class="chevs">${pips}</span></button>`;
    }).join('')}${you.alive ? '' : '<button id="respecBtn">Respec</button>'}</div>`;
    $('skillsToggle').onclick = () => setSkillsCollapsed(toggleCollapsed(skillsCollapsed));
    $('skills').querySelectorAll('button[data-skill]').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = () => ws?.send(JSON.stringify({ type: 'skill', skill: (btn as HTMLElement).dataset.skill }));
    });
    const respec = document.getElementById('respecBtn');
    if (respec) respec.onclick = () => ws?.send(JSON.stringify({ type: 'respec' }));
    renderChat();
  }

  function setSkillsCollapsed(collapsed: boolean): void {
    skillsCollapsed = collapsed;
    $('skills').classList.toggle('collapsed', skillsCollapsed);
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
      <div class="team-title">${team?.name || 'Team'}</div>
      <div class="team-scroll">${(team?.members || []).map((m) => `<div>${m.name}</div>`).join('')}</div>
      <div class="team-title">Join requests</div>
      <div class="team-scroll">${(team?.pending || []).map((p) => `<div class="team-line"><span>${p.name}</span><button data-approve="${p.id}">Approve</button><button class="secondary" data-decline="${p.id}">Decline</button></div>`).join('') || '<div class="note">None</div>'}</div>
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
    const log = $('chatLog');
    log.innerHTML = (lastSnap.chat || [])
      .slice(-12)
      .map((m) => `<div class="${m.kind === 'join' ? 'chat-join' : 'chat-normal'}">${m.kind === 'join' ? m.text : `${m.from}: ${m.text}`}</div>`)
      .join('');
    log.scrollTop = log.scrollHeight;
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
        mesh = makePlayerMesh(p.teamId && p.teamId === lastSnap.you.teamId ? 0x3d9a62 : 0x3d6ea8);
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
      mesh.position.set(drop.x, 0.28 + Math.sin(performance.now() / 220) * 0.06, drop.z);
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
      camera.position.y = Math.max(1.2, camera.position.y);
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
      camera.position.set(cx, Math.max(1.2, cy), cz);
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
          sprint: keys.has('shift'),
        },
        lastSnap.you.skills,
        streamer?.buildings ?? [],
        dt,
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
    sendInput();
    syncMeshes();
    syncLoot();
    updateCamera();
    updateHud();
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
        drawBigMap($('bigmapCanvas') as HTMLCanvasElement, {
          you,
          players: lastSnap.players,
          chunks,
          heat: lastSnap.heat,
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
  $('upgradeBtn').onclick = () => ws?.send(JSON.stringify({ type: 'upgradeGoogle' }));
  $('bigmapClose').onclick = () => {
    mapOpen = false;
    $('bigmap').classList.add('hidden');
  };
  $('chatInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const input = $('chatInput') as HTMLInputElement;
    const text = input.value;
    input.value = '';
    if (text.trim()) ws?.send(JSON.stringify({ type: 'chat', text }));
    input.blur();
  });

  window.addEventListener('keydown', (e) => {
    if (typingInField()) return;
    keys.add(e.key.toLowerCase());
    if (e.key.toLowerCase() === 'v') firstPerson = !firstPerson;
    if (e.key.toLowerCase() === 'm' && gameOpen()) {
      mapOpen = !mapOpen;
      $('bigmap').classList.toggle('hidden', !mapOpen);
    }
    if (e.key.toLowerCase() === 'k' && gameOpen()) setSkillsCollapsed(toggleCollapsed(skillsCollapsed));
    if (e.key.toLowerCase() === 't' && gameOpen()) setTeamsCollapsed(toggleCollapsed(teamsCollapsed));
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
}

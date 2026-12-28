import { randomUUID } from 'node:crypto';
import {
  CHEST_RESPAWN_MS,
  DEER_RESPAWN_MS,
  GRAVITY,
  JUMP_SPEED,
  HEAT_CELL,
  MAX_PLAYERS,
  PLAYER_HEIGHT,
  SPRINT_SPEED,
  TICK_DT,
  WALK_SPEED,
  type SkillId,
  type WeaponId,
} from '../shared/constants.js';
import { canDamagePlayer } from '../shared/combat.js';
import { computeHitDamage } from '../shared/combat.js';
import { circleHitsBuildingWalls, deerHitsBuilding, deerSpawnClear, deerSpawnClearOfWater, isInsideEnterable, pointInPolygon, resolveMovement } from '../shared/collision.js';
import {
  ALL_DEER_TYPES,
  DEER_DEFS,
  averageDeerPower,
  canRespawnAt,
  deerDisplayName,
  deerMaxHp,
  nearbyAggroIds,
  packSize,
  packTypes,
  pickAffixes,
  pickRarity,
  taserAttractsDeer,
  type DeerAffix,
} from '../shared/deerRules.js';
import { MAX_STAMINA, stepStamina } from '../shared/hudFormat.js';
import { chunkCoord, dist } from '../shared/geo.js';
import { moveFromInput } from '../shared/movement.js';
import {
  allocateSkill,
  applyDeathPenalty,
  applyLogoffPenalty,
  canRespec,
  emptySkills,
  levelFromXp,
  maxHpFromSkills,
  moveSpeedMul,
  reloadMul,
  respecSkills,
  skillPointsForLevel,
  spentSkillPoints,
  xpFromDeer,
} from '../shared/progression.js';
import type { ChatLine, GameEvent, ServerMessage } from '../shared/protocol.js';
import type { HeatCell, HotbarSlot, PublicDeer, PublicPlayer, Skills } from '../shared/types.js';
import { WEAPONS } from '../shared/weapons.js';
import { findById, saveAccount, unspentPoints, type Account } from './accounts.js';
import { MapStore } from './mapStore.js';

export type InputState = {
  seq: number;
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  jump: boolean;
  fire: boolean;
  reload: boolean;
};

type LivePlayer = {
  id: string;
  accountId: string;
  name: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  xp: number;
  skills: Skills;
  teamId: string | null;
  formerTeamId: string | null;
  leftTeamAt: number | null;
  weapon: WeaponId;
  rarity: 'common' | 'magic' | 'rare' | 'unique';
  mag: number;
  ammo: number;
  hotbar: (HotbarSlot | null)[];
  hotbarSlot: number;
  lastFire: number;
  reloadingUntil: number;
  lastHitBy: string | null;
  alive: boolean;
  needsSpawn: boolean;
  stamina: number;
  staminaDelayMs: number;
  slowUntil: number;
  input: InputState;
  events: GameEvent[];
};

type LiveDeer = {
  id: string;
  type: (typeof ALL_DEER_TYPES)[number];
  rarity: 'common' | 'magic' | 'rare' | 'unique';
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  hotspot: boolean;
  homeX: number;
  homeZ: number;
  state: string;
  slamUntil: number;
  lastAttack: number;
  aggroUntil: number;
  deadUntil: number;
  level: number;
  affixes: DeerAffix[];
  packId: string;
  hurtUntil: number;
  chargeAt: number;
  blinkAt: number;
};

type LiveProj = {
  id: string;
  owner: string;
  ownerKind: 'player' | 'deer';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  weapon?: WeaponId;
  ttl: number;
  vsPlayer: boolean;
};

type Chest = { id: string; x: number; z: number; readyAt: number };

type GroundDrop = {
  id: string;
  chestId: string;
  x: number;
  z: number;
  label: string;
  kind: 'heal' | 'weapon';
  weapon?: WeaponId;
  heal?: number;
};

type Team = { id: string; name: string; members: Set<string>; pending: Map<string, string> };

const MAX_DEER = 780;
const MAP_PACK_SIZE = 3;

function makeHotbarSlot(weapon: WeaponId, mag = WEAPONS[weapon].magSize, rarity: HotbarSlot['rarity'] = 'common'): HotbarSlot {
  return { weapon, rarity, mag, reloadingUntil: 0 };
}
const PACK_AGGRO_RADIUS = 32;

const emptyInput = (): InputState => ({
  seq: 0,
  mx: 0,
  mz: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  jump: false,
  fire: false,
  reload: false,
});

export class World {
  map: MapStore;
  players = new Map<string, LivePlayer>();
  deer = new Map<string, LiveDeer>();
  projectiles = new Map<string, LiveProj>();
  chests = new Map<string, Chest>();
  drops = new Map<string, GroundDrop>();
  teams = new Map<string, Team>();
  chatLog: ChatLine[] = [];
  tick = 0;
  now = Date.now();

  constructor(map = new MapStore()) {
    this.map = map;
    this.seedDeer();
    this.seedChests();
    for (const c of this.map.allChunks()) this.seededChunks.add(`${c.cx}_${c.cz}`);
  }

  playerCount(): number {
    return this.players.size;
  }

  addPlayer(account: Account): LivePlayer | { error: string } {
    if (this.players.size >= MAX_PLAYERS) return { error: 'Server is full (100 players).' };
    const skills = { ...emptySkills(), ...account.skills };
    const maxHp = maxHpFromSkills(skills);
    const spawn = this.map.defaultSpawn();
    const start = this.outsideIfInside(account.x || spawn.x, account.z || spawn.z);
    const p: LivePlayer = {
      id: account.id,
      accountId: account.id,
      name: account.displayName,
      x: start.x,
      y: 0,
      z: start.z,
      vy: 0,
      yaw: 0,
      pitch: 0,
      hp: Math.min(account.hp || maxHp, maxHp),
      maxHp,
      xp: account.xp,
      skills,
      teamId: account.teamId,
      formerTeamId: null,
      leftTeamAt: null,
      weapon: 'basic_pistol',
      rarity: 'common',
      mag: WEAPONS.basic_pistol.magSize,
      ammo: 999,
      hotbar: [makeHotbarSlot('basic_pistol'), null, null, null, null],
      hotbarSlot: 0,
      lastFire: 0,
      reloadingUntil: 0,
      lastHitBy: null,
      alive: (account.hp || maxHp) > 0,
      needsSpawn: true,
      stamina: MAX_STAMINA,
      staminaDelayMs: 0,
      slowUntil: 0,
      input: emptyInput(),
      events: [],
    };
    this.players.set(p.id, p);
    if (p.teamId) {
      const t = this.teams.get(p.teamId) || { id: p.teamId, name: 'Team', members: new Set<string>(), pending: new Map<string, string>() };
      t.members.add(p.id);
      this.teams.set(t.id, t);
    }
    return p;
  }

  removePlayer(id: string, logoff: boolean): void {
    const p = this.players.get(id);
    if (!p) return;
    if (logoff) {
      const pen = applyLogoffPenalty(p.xp, p.hp, p.maxHp);
      p.xp = pen.xp;
    }
    this.persist(p);
    if (p.teamId) this.teams.get(p.teamId)?.members.delete(p.id);
    for (const team of this.teams.values()) team.pending.delete(id);
    this.players.delete(id);
  }

  applyAccountIdentity(account: Account): void {
    const p = this.players.get(account.id);
    if (!p) return;
    p.name = account.displayName;
  }

  persist(p: LivePlayer): void {
    const acc = findById(p.accountId);
    if (!acc) return;
    acc.xp = p.xp;
    acc.hp = p.hp;
    acc.maxHp = p.maxHp;
    acc.x = p.x;
    acc.z = p.z;
    acc.y = p.y;
    acc.skills = p.skills;
    acc.teamId = p.teamId;
    acc.displayName = p.name;
    saveAccount(acc);
  }

  persistAll(): void {
    for (const p of this.players.values()) this.persist(p);
  }

  setInput(id: string, input: InputState): void {
    const p = this.players.get(id);
    if (p) p.input = input;
  }

  spawnPlayer(id: string, spawnId?: string, teammateId?: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (teammateId) {
      const mate = this.players.get(teammateId);
      if (mate && p.teamId && mate.teamId === p.teamId) {
        p.x = mate.x + 2;
        p.z = mate.z + 2;
      }
    } else {
      const spawn = this.map.manifest.spawns.find((s) => s.id === spawnId) || this.map.defaultSpawn();
      const placed = this.outsideIfInside(spawn.x, spawn.z);
      p.x = placed.x;
      p.z = placed.z;
    }
    p.y = this.map.groundHeight(p.x, p.z);
    p.hp = p.maxHp;
    p.alive = true;
    p.needsSpawn = false;
    p.weapon = 'basic_pistol';
    p.rarity = 'common';
    p.hotbarSlot = 0;
    p.hotbar[0] = makeHotbarSlot('basic_pistol');
    p.mag = WEAPONS.basic_pistol.magSize;
    p.reloadingUntil = 0;
    p.stamina = MAX_STAMINA;
    p.slowUntil = 0;
  }

  private syncActiveSlot(p: LivePlayer): void {
    const slot = p.hotbar[p.hotbarSlot];
    if (!slot) return;
    slot.mag = p.mag;
    slot.reloadingUntil = p.reloadingUntil;
    slot.rarity = p.rarity;
  }

  setHotbar(id: string, slot: number): void {
    const p = this.players.get(id);
    if (!p || slot < 0 || slot > 4) return;
    const next = p.hotbar[slot];
    if (!next) return;
    this.syncActiveSlot(p);
    p.hotbarSlot = slot;
    p.weapon = next.weapon;
    p.rarity = next.rarity;
    p.mag = next.mag;
    p.reloadingUntil = next.reloadingUntil;
  }

  hurtPlayerForTest(id: string, amount: number): void {
    const p = this.players.get(id);
    if (p) this.hurtPlayer(p, amount, id);
  }

  interact(id: string): void {
    const p = this.players.get(id);
    if (!p || !p.alive) return;
    for (const drop of this.drops.values()) {
      if (dist(p.x, p.z, drop.x, drop.z) > 2.4) continue;
      this.collectDrop(p, drop);
      return;
    }
    for (const chest of this.chests.values()) {
      if (this.now < chest.readyAt) continue;
      if (dist(p.x, p.z, chest.x, chest.z) > 3.2) continue;
      chest.readyAt = this.now + CHEST_RESPAWN_MS;
      this.spillChestLoot(chest, Math.random() < 0.35 + p.skills.lootLuck * 0.04, p.x, p.z);
      p.events.push({ kind: 'loot', text: 'Opened a chest' });
      return;
    }
  }

  allocSkill(id: string, skill: SkillId): void {
    const p = this.players.get(id);
    if (!p) return;
    const unspent = Math.max(0, skillPointsForLevel(levelFromXp(p.xp)) - spentSkillPoints(p.skills));
    const next = allocateSkill(p.skills, skill, unspent);
    if (!next) return;
    p.skills = next.skills;
    p.maxHp = maxHpFromSkills(p.skills);
  }

  respec(id: string): void {
    const p = this.players.get(id);
    if (!p || !canRespec(p.alive)) return;
    const r = respecSkills(levelFromXp(p.xp));
    p.skills = r.skills;
    p.maxHp = maxHpFromSkills(p.skills);
  }

  createTeam(id: string, name: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.teamId) this.leaveTeam(id);
    const team: Team = { id: randomUUID(), name: name.slice(0, 24) || 'Herd', members: new Set([id]), pending: new Map() };
    this.teams.set(team.id, team);
    p.teamId = team.id;
  }

  joinTeam(id: string, teamId: string): void {
    const p = this.players.get(id);
    const team = this.teams.get(teamId);
    if (!p || !team || p.teamId === teamId) return;
    if (team.pending.has(id)) return;
    team.pending.set(id, p.name);
    this.pushChat({
      from: p.name,
      text: `${p.name} wants to join your team — approve in the Team menu`,
      kind: 'join',
      teamId: team.id,
    });
  }

  approveJoin(approverId: string, playerId: string): void {
    const approver = this.players.get(approverId);
    const joiner = this.players.get(playerId);
    if (!approver?.teamId || !joiner) return;
    const team = this.teams.get(approver.teamId);
    if (!team || !team.members.has(approverId) || !team.pending.has(playerId)) return;
    team.pending.delete(playerId);
    if (joiner.teamId) this.leaveTeam(playerId);
    team.members.add(playerId);
    joiner.teamId = team.id;
  }

  declineJoin(approverId: string, playerId: string): void {
    const approver = this.players.get(approverId);
    if (!approver?.teamId) return;
    const team = this.teams.get(approver.teamId);
    if (!team || !team.members.has(approverId)) return;
    team.pending.delete(playerId);
  }

  chatMessage(id: string, text: string): void {
    const p = this.players.get(id);
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!p || !clean) return;
    this.pushChat({ from: p.name, text: clean, kind: 'normal' });
  }

  chat(id: string, text: string): void {
    this.chatMessage(id, text);
  }

  private pushChat(line: Omit<ChatLine, 'id'>): void {
    this.chatLog.push({ id: randomUUID(), ...line });
    if (this.chatLog.length > 40) this.chatLog.splice(0, this.chatLog.length - 40);
  }

  leaveTeam(id: string): void {
    const p = this.players.get(id);
    if (!p || !p.teamId) return;
    const team = this.teams.get(p.teamId);
    p.formerTeamId = p.teamId;
    p.leftTeamAt = this.now;
    team?.members.delete(id);
    if (team) {
      for (const mid of team.members) {
        this.players.get(mid)?.events.push({
          kind: 'teamWarn',
          text: `${p.name} left the team. No friendly fire for 60s.`,
        });
      }
      if (team.members.size === 0) this.teams.delete(team.id);
    }
    p.teamId = null;
  }

  step(): void {
    this.tick++;
    this.now = Date.now();
    this.refreshChests();
    for (const p of this.players.values()) this.stepPlayer(p);
    for (const d of this.deer.values()) this.stepDeer(d);
    for (const proj of [...this.projectiles.values()]) this.stepProj(proj);
    if (this.tick % 20 === 0) this.ensurePopulation();
    if (this.tick % 40 === 0) this.persistAll();
  }

  private seededChunks = new Set<string>();

  private ensurePopulation(): void {
    for (const p of this.players.values()) {
      for (const c of this.map.chunksAround(p.x, p.z, 3)) {
        const key = `${c.cx}_${c.cz}`;
        if (!this.seededChunks.has(key)) {
          this.seededChunks.add(key);
          for (const a of c.deerAnchors) {
            if (this.deer.size >= MAX_DEER) break;
            this.spawnPack(a.x, a.z, a.hotspot, a.minLevel);
          }
        }
        for (const ch of c.chests) {
          if (!this.chests.has(ch.id)) this.chests.set(ch.id, { ...ch, readyAt: 0 });
        }
      }
    }
  }

  snapshotFor(id: string): ServerMessage | null {
    const you = this.players.get(id);
    if (!you) return null;
    this.syncActiveSlot(you);
    const { cx, cz } = chunkCoord(you.x, you.z, this.map.manifest.chunkSize);
    const players: PublicPlayer[] = [];
    for (const p of this.players.values()) {
      const pc = chunkCoord(p.x, p.z, this.map.manifest.chunkSize);
      if (Math.abs(pc.cx - cx) > 2 || Math.abs(pc.cz - cz) > 2) continue;
      players.push(this.publicPlayer(p));
    }
    const deer: PublicDeer[] = [];
    const heatMap = new Map<string, number>();
    for (const d of this.deer.values()) {
      if (d.hp <= 0) continue;
      const hx = Math.floor(d.x / HEAT_CELL);
      const hz = Math.floor(d.z / HEAT_CELL);
      heatMap.set(`${hx}_${hz}`, (heatMap.get(`${hx}_${hz}`) || 0) + 1);
      const dc = chunkCoord(d.x, d.z, this.map.manifest.chunkSize);
      if (Math.abs(dc.cx - cx) > 2 || Math.abs(dc.cz - cz) > 2) continue;
      deer.push({
        id: d.id,
        type: d.type,
        rarity: d.rarity,
        x: d.x,
        y: d.y,
        z: d.z,
        yaw: d.yaw,
        hp: d.hp,
        maxHp: d.maxHp,
        state: d.state,
        affixes: d.affixes,
        name: deerDisplayName(d.type, d.rarity, d.affixes),
        hurtUntil: d.hurtUntil,
      });
    }
    const heat: HeatCell[] = [...heatMap.entries()].map(([k, density]) => {
      const [hx, hz] = k.split('_').map(Number);
      return { cx: hx, cz: hz, density };
    });
    const events = you.events.splice(0, you.events.length);
    const inside = this.map.buildingsAround(you.x, you.z).find((b) => isInsideEnterable(you.x, you.z, b));
    return {
      type: 'snapshot',
      t: this.now,
      you: {
        ...this.publicPlayer(you),
        xp: you.xp,
        level: levelFromXp(you.xp),
        unspent: Math.max(0, skillPointsForLevel(levelFromXp(you.xp)) - spentSkillPoints(you.skills)),
        skills: you.skills,
        ammo: you.ammo,
        mag: you.mag,
        hotbar: you.hotbar.map((slot) => (slot ? { ...slot } : null)),
        hotbarSlot: you.hotbarSlot,
        lastHitBy: you.lastHitBy,
        insideBuildingId: inside?.id ?? null,
        stamina: you.stamina,
      },
      players,
      deer,
      chests: [...this.chests.values()]
        .filter((c) => dist(c.x, c.z, you.x, you.z) < 220)
        .map((c) => ({ id: c.id, x: c.x, z: c.z, open: this.now < c.readyAt })),
      drops: [...this.drops.values()]
        .filter((d) => dist(d.x, d.z, you.x, you.z) < 220)
        .map((d) => ({ id: d.id, x: d.x, z: d.z, label: d.label, kind: d.kind })),
      projectiles: [...this.projectiles.values()]
        .filter((pr) => dist(pr.x, pr.z, you.x, you.z) < 180)
        .map((pr) => ({ id: pr.id, x: pr.x, y: pr.y, z: pr.z, kind: pr.weapon || 'bolt' })),
      heat,
      teams: [...this.teams.values()].map((t) => ({
        id: t.id,
        name: t.name,
        members: [...t.members].map((id) => ({ id, name: this.players.get(id)?.name || 'Deer' })),
        pending: [...t.pending.entries()].map(([id, name]) => ({ id, name })),
      })),
      chat: this.chatLog.filter((line) => line.kind !== 'join' || line.teamId === you.teamId),
      events,
    };
  }

  needSpawnMessage(id: string): ServerMessage {
    const p = this.players.get(id);
    const teammates = p?.teamId
      ? [...this.players.values()]
          .filter((o) => o.teamId === p.teamId && o.id !== p.id && o.alive)
          .map((o) => ({ id: o.id, name: o.name, x: o.x, z: o.z }))
      : [];
    return { type: 'needSpawn', spawns: this.map.manifest.spawns, teammates };
  }

  private outsideIfInside(x: number, z: number): { x: number; z: number } {
    for (const b of this.map.buildingsAround(x, z, 1)) {
      if (!pointInPolygon(x, z, b.pts)) continue;
      if (b.doorway) {
        return { x: b.doorway.x + b.doorway.nx * 12, z: b.doorway.z + b.doorway.nz * 12 };
      }
      const c = b.pts[0];
      return { x: c[0] - 6, z: c[1] - 6 };
    }
    return { x, z };
  }

  private publicPlayer(p: LivePlayer): PublicPlayer {
    const c = chunkCoord(p.x, p.z, this.map.manifest.chunkSize);
    return {
      id: p.id,
      name: p.name,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: p.maxHp,
      teamId: p.teamId,
      weapon: p.weapon,
      alive: p.alive,
      cx: c.cx,
      cz: c.cz,
    };
  }

  private stepPlayer(p: LivePlayer): void {
    if (!p.alive) return;
    const input = p.input;
    p.yaw = input.yaw;
    p.pitch = input.pitch;
    const moving = Math.hypot(input.mx, input.mz) > 0.05;
    const canSprint = input.sprint && p.stamina > 1;
    const staminaStep = stepStamina(p.stamina, canSprint, moving, TICK_DT, p.staminaDelayMs);
    p.stamina = staminaStep.stamina;
    p.staminaDelayMs = staminaStep.delayLeftMs;
    const slow = this.now < p.slowUntil ? 0.55 : 1;
    const speed = (canSprint ? SPRINT_SPEED : WALK_SPEED) * moveSpeedMul(p.skills) * slow;
    const moved = moveFromInput(input.mx, input.mz, p.yaw);
    const wx = moved.x;
    const wz = moved.z;
    const nx = p.x + wx * speed * TICK_DT;
    const nz = p.z + wz * speed * TICK_DT;
    const buildings = this.map.buildingsAround(p.x, p.z, 1);
    const resolved = resolveMovement(p.x, p.z, nx, nz, buildings);
    p.x = resolved.x;
    p.z = resolved.z;
    const ground = this.map.groundHeight(p.x, p.z);
    if (input.jump && p.y <= ground + 0.05) p.vy = JUMP_SPEED;
    p.vy -= GRAVITY * TICK_DT;
    p.y = Math.max(ground, p.y + p.vy * TICK_DT);
    if (p.y <= ground + 0.001) {
      p.y = ground;
      p.vy = 0;
    }

    this.finishDueReloads(p);
    const def = WEAPONS[p.weapon];
    if (input.reload && this.now >= p.reloadingUntil) {
      p.reloadingUntil = this.now + def.reloadMs * reloadMul(p.skills);
    }
    if (this.now >= p.reloadingUntil && p.reloadingUntil > 0 && p.mag < def.magSize) {
      this.completeReload(p);
    }
    if (input.fire && this.now - p.lastFire >= def.fireMs && this.now >= p.reloadingUntil) {
      if (p.mag <= 0) {
        p.reloadingUntil = this.now + def.reloadMs * reloadMul(p.skills);
      } else {
        p.mag -= 1;
        p.lastFire = this.now;
        this.firePlayer(p);
      }
    }
    this.syncActiveSlot(p);
  }

  private finishDueReloads(p: LivePlayer): void {
    for (let i = 0; i < p.hotbar.length; i++) {
      const slot = p.hotbar[i];
      if (!slot || slot.reloadingUntil <= 0 || this.now < slot.reloadingUntil) continue;
      if (i === p.hotbarSlot) {
        p.reloadingUntil = slot.reloadingUntil;
        p.mag = slot.mag;
        this.completeReload(p);
      } else {
        const def = WEAPONS[slot.weapon];
        if (slot.mag < def.magSize) {
          if (def.infiniteAmmo) slot.mag = def.magSize;
          else {
            const need = def.magSize - slot.mag;
            const take = Math.min(need, p.ammo);
            slot.mag += take;
            p.ammo -= take;
          }
        }
        slot.reloadingUntil = 0;
      }
    }
  }

  private completeReload(p: LivePlayer): void {
    const def = WEAPONS[p.weapon];
    if (def.infiniteAmmo) p.mag = def.magSize;
    else {
      const need = def.magSize - p.mag;
      const take = Math.min(need, p.ammo);
      p.mag += take;
      p.ammo -= take;
    }
    p.reloadingUntil = 0;
  }

  private firePlayer(p: LivePlayer): void {
    const def = WEAPONS[p.weapon];
    const yaw = p.yaw + (Math.random() - 0.5) * def.spread;
    const pitch = p.pitch;
    const speed = def.projectileSpeed;
    const dirx = Math.sin(yaw) * Math.cos(pitch);
    const diry = Math.sin(pitch);
    const dirz = Math.cos(yaw) * Math.cos(pitch);
    const proj: LiveProj = {
      id: randomUUID(),
      owner: p.id,
      ownerKind: 'player',
      x: p.x,
      y: p.y + PLAYER_HEIGHT * 0.7,
      z: p.z,
      vx: dirx * speed,
      vy: diry * speed,
      vz: dirz * speed,
      damage: computeHitDamage({ weapon: p.weapon, rarity: p.rarity, vsPlayer: false, deerDamageSkill: p.skills.deerDamage }),
      weapon: p.weapon,
      ttl: def.range / speed,
      vsPlayer: false,
    };
    this.projectiles.set(proj.id, proj);
    if (def.attractsDeer) {
      for (const d of this.deer.values()) {
        if (d.hp <= 0) continue;
        if (taserAttractsDeer(d.x, d.z, p.x, p.z, def.deerAttractRadius)) {
          d.aggroUntil = this.now + 8000;
          d.state = 'aggro';
        }
      }
    }
  }

  private stepDeer(d: LiveDeer): void {
    if (d.hp <= 0) {
      if (this.now >= d.deadUntil) this.respawnDeer(d);
      return;
    }
    const def = DEER_DEFS[d.type];
    let target: LivePlayer | null = null;
    let best = d.aggroUntil > this.now ? 90 : 38;
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const dd = dist(d.x, d.z, p.x, p.z);
      if (dd < best) {
        best = dd;
        target = p;
      }
    }
    if (!target) {
      d.state = 'idle';
      const nx = d.x + Math.sin(this.tick / 30 + d.homeX) * 0.05;
      const nz = d.z + Math.cos(this.tick / 34 + d.homeZ) * 0.05;
      this.moveDeer(d, nx, nz, this.map.groundHeight(nx, nz));
      return;
    }
    d.yaw = Math.atan2(target.x - d.x, target.z - d.z);
    const haste = d.affixes.includes('hasted') ? 1.4 : 1;
    if (d.affixes.includes('blink') && this.now >= d.blinkAt && best > 6) {
      d.blinkAt = this.now + 3800;
      const blink = this.findClearDeerSpot(target.x + Math.sin(d.yaw + 1.2) * 5, target.z + Math.cos(d.yaw + 1.2) * 5, def.radius);
      d.x = blink.x;
      d.z = blink.z;
      d.state = 'blink';
    }
    if (d.affixes.includes('shocking') && best < 4.2 && this.now - d.lastAttack > 900) {
      this.hurtPlayer(target, Math.max(4, def.damage * 0.35), d.id);
    }
    if (d.type === 'helicop') {
      if (d.state !== 'slam' && best < 22) {
        d.state = 'fly';
        const hover = this.map.groundHeight(d.x, d.z) + 10;
        this.moveDeer(d, d.x, d.z, Math.min(hover, d.y + 8 * TICK_DT));
      }
      if (d.state === 'fly' && d.y >= this.map.groundHeight(d.x, d.z) + 9) {
        d.state = 'slam';
        d.slamUntil = this.now + 400;
      }
      if (d.state === 'slam') {
        const ground = this.map.groundHeight(d.x, d.z);
        const ny = Math.max(ground, d.y - 22 * TICK_DT);
        this.moveDeer(d, d.x + Math.sin(d.yaw) * def.speed * 1.4 * haste * TICK_DT, d.z + Math.cos(d.yaw) * def.speed * 1.4 * haste * TICK_DT, ny);
        if (d.y <= ground + 0.05) {
          for (const p of this.players.values()) {
            if (p.alive && dist(d.x, d.z, p.x, p.z) < 6) this.hurtDeerTarget(p, d, def.damage);
          }
          d.state = 'chase';
        }
        return;
      }
    }
    if (d.type === 'fast' && best < 16 && best > 5 && this.now - d.lastAttack > 1400) {
      d.state = 'leap';
      this.moveDeer(
        d,
        d.x + Math.sin(d.yaw) * def.speed * 1.6 * haste * TICK_DT,
        d.z + Math.cos(d.yaw) * def.speed * 1.6 * haste * TICK_DT,
        Math.min(this.map.groundHeight(d.x, d.z) + 3.2, d.y + 10 * TICK_DT),
      );
      if (best < def.radius + 1.1) {
        d.lastAttack = this.now;
        this.hurtDeerTarget(target, d, def.damage);
        d.y = this.map.groundHeight(d.x, d.z);
      }
      return;
    }
    if (def.ranged) {
      d.state = best < 12 ? 'kite' : 'shoot';
      const side = Math.sin(this.tick / 18 + d.homeX) > 0 ? 1 : -1;
      let nx = d.x;
      let nz = d.z;
      if (best < 12) {
        nx -= Math.sin(d.yaw) * def.speed * haste * TICK_DT;
        nz -= Math.cos(d.yaw) * def.speed * haste * TICK_DT;
      } else if (best > 26) {
        nx += Math.sin(d.yaw) * def.speed * haste * TICK_DT;
        nz += Math.cos(d.yaw) * def.speed * haste * TICK_DT;
      }
      nx += Math.cos(d.yaw) * side * def.speed * 0.7 * TICK_DT;
      nz -= Math.sin(d.yaw) * side * def.speed * 0.7 * TICK_DT;
      this.moveDeer(d, nx, nz, this.map.groundHeight(nx, nz));
      if (best < 34 && this.now - d.lastAttack > 1100) {
        d.lastAttack = this.now;
        const speed = d.type === 'magical' ? 28 : 34;
        this.spawnDeerBolt(d, speed, 0, def.damage);
        if (d.affixes.includes('arcane')) this.spawnDeerBolt(d, 18, 10, def.damage * 0.8);
      }
      return;
    }
    const bull = d.type === 'rabid' || d.type === 'destroyer' || d.type === 'big_slow';
    if (bull && best < 18 && best > 6) {
      if (d.chargeAt === 0) d.chargeAt = this.now + 450;
      if (this.now < d.chargeAt) {
        d.state = 'telegraph';
        return;
      }
      d.state = 'charge';
      this.moveDeer(
        d,
        d.x + Math.sin(d.yaw) * def.speed * 2.1 * haste * TICK_DT,
        d.z + Math.cos(d.yaw) * def.speed * 2.1 * haste * TICK_DT,
        this.map.groundHeight(
          d.x + Math.sin(d.yaw) * def.speed * 2.1 * haste * TICK_DT,
          d.z + Math.cos(d.yaw) * def.speed * 2.1 * haste * TICK_DT,
        ),
      );
      if (best < def.radius + 1 && this.now - d.lastAttack > 800) {
        d.lastAttack = this.now;
        d.chargeAt = 0;
        this.hurtDeerTarget(target, d, def.damage * 1.15);
      }
      return;
    }
    d.chargeAt = 0;
    d.state = 'chase';
    const pack = [...this.deer.values()].filter((o) => o.packId === d.packId && o.hp > 0);
    const flank = pack.length > 1 ? ((pack.findIndex((o) => o.id === d.id) % 2) * 2 - 1) * 0.45 : 0;
    const yaw = d.yaw + flank;
    this.moveDeer(
      d,
      d.x + Math.sin(yaw) * def.speed * haste * TICK_DT,
      d.z + Math.cos(yaw) * def.speed * haste * TICK_DT,
      Math.max(this.map.groundHeight(d.x, d.z), d.y - 6 * TICK_DT),
    );
    if (best < def.radius + 0.9 && this.now - d.lastAttack > 800) {
      d.lastAttack = this.now;
      this.hurtDeerTarget(target, d, def.damage);
    }
  }

  private spawnDeerBolt(d: LiveDeer, speed: number, vy: number, damage: number): void {
    const id = randomUUID();
    this.projectiles.set(id, {
      id,
      owner: d.id,
      ownerKind: 'deer',
      x: d.x,
      y: d.y + 1.4,
      z: d.z,
      vx: Math.sin(d.yaw) * speed,
      vy,
      vz: Math.cos(d.yaw) * speed,
      damage,
      ttl: vy > 0 ? 2.2 : 1.6,
      vsPlayer: true,
    });
  }

  private hurtDeerTarget(p: LivePlayer, d: LiveDeer, amount: number): void {
    this.hurtPlayer(p, amount, d.id);
    if (d.affixes.includes('frost')) p.slowUntil = this.now + 1800;
    if (d.affixes.includes('vampiric')) d.hp = Math.min(d.maxHp, d.hp + amount * 0.35);
  }

  private alertNearbyDeer(source: LiveDeer): void {
    source.aggroUntil = this.now + 8000;
    source.hurtUntil = this.now + 4000;
    const living = [...this.deer.values()].filter((d) => d.hp > 0).map((d) => ({ id: d.id, x: d.x, z: d.z }));
    for (const id of nearbyAggroIds(source, living, PACK_AGGRO_RADIUS)) {
      const other = this.deer.get(id);
      if (!other) continue;
      other.aggroUntil = this.now + 8000;
      other.state = 'aggro';
    }
  }

  private stepProj(pr: LiveProj): void {
    pr.x += pr.vx * TICK_DT;
    pr.y += pr.vy * TICK_DT;
    pr.z += pr.vz * TICK_DT;
    pr.ttl -= TICK_DT;
    if (pr.ttl <= 0 || pr.y < this.map.groundHeight(pr.x, pr.z)) {
      this.projectiles.delete(pr.id);
      return;
    }
    if (pr.ownerKind === 'player') {
      const owner = this.players.get(pr.owner);
      for (const d of this.deer.values()) {
        if (d.hp <= 0) continue;
        if (dist(pr.x, pr.z, d.x, d.z) < DEER_DEFS[d.type].radius + 0.5 && Math.abs(pr.y - (d.y + 1)) < 2) {
          d.hp -= pr.damage;
          this.alertNearbyDeer(d);
          this.projectiles.delete(pr.id);
          if (d.hp <= 0 && owner) this.killDeer(owner, d);
          return;
        }
      }
      for (const p of this.players.values()) {
        if (!owner || p.id === owner.id || !p.alive) continue;
        if (!canDamagePlayer(owner, p, this.now)) continue;
        if (dist(pr.x, pr.z, p.x, p.z) < 0.8 && Math.abs(pr.y - (p.y + 1)) < 1.6) {
          const dmg = computeHitDamage({
            weapon: pr.weapon || 'basic_pistol',
            rarity: owner.rarity,
            vsPlayer: true,
          });
          this.hurtPlayer(p, dmg, owner.id);
          this.projectiles.delete(pr.id);
          return;
        }
      }
    } else {
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (dist(pr.x, pr.z, p.x, p.z) < 0.8) {
          this.hurtPlayer(p, pr.damage, pr.owner);
          this.projectiles.delete(pr.id);
          return;
        }
      }
    }
  }

  private hurtPlayer(p: LivePlayer, amount: number, fromId: string): void {
    if (!p.alive) return;
    p.hp -= amount;
    if (this.players.has(fromId)) p.lastHitBy = fromId;
    p.events.push({ kind: 'hit', target: p.id, amount });
    if (p.hp <= 0) this.killPlayer(p);
  }

  private killPlayer(p: LivePlayer): void {
    p.alive = false;
    p.hp = 0;
    p.needsSpawn = true;
    const pen = applyDeathPenalty(p.xp);
    p.xp = pen.xp;
    const refund = respecSkills(levelFromXp(p.xp));
    p.skills = refund.skills;
    p.maxHp = maxHpFromSkills(p.skills);
    p.events.push({ kind: 'death' });
    this.persist(p);
  }

  private killDeer(p: LivePlayer, d: LiveDeer): void {
    d.hp = 0;
    d.deadUntil = this.now + DEER_RESPAWN_MS;
    const gain = xpFromDeer(d.rarity, d.level);
    const before = levelFromXp(p.xp);
    p.xp += gain;
    const after = levelFromXp(p.xp);
    p.events.push({ kind: 'kill', deerType: d.type, rarity: d.rarity });
    if (after > before) p.events.push({ kind: 'level', level: after });
    if (Math.random() < 0.45 + p.skills.lootLuck * 0.05) this.dropDeerLoot(d, d.rarity !== 'common');
  }

  private dropDeerLoot(d: LiveDeer, fancy: boolean): void {
    const roll = Math.random();
    const drop: GroundDrop = {
      id: randomUUID(),
      chestId: '',
      x: d.x,
      z: d.z,
      label: fancy ? 'Medkit' : 'Bandage',
      kind: 'heal',
      heal: fancy ? 50 : 25,
    };
    if (roll >= 0.35) {
      const weapons: WeaponId[] = ['heavy_pistol', 'lever_rifle', 'bow', 'taser'];
      const w = weapons[Math.floor(Math.random() * weapons.length)];
      drop.kind = 'weapon';
      drop.weapon = w;
      drop.label = WEAPONS[w].name;
      drop.heal = undefined;
    }
    if (!this.dropSpotClear(drop.x, drop.z)) {
      drop.x += 1.2;
    }
    this.drops.set(drop.id, drop);
  }

  private refreshChests(): void {
    for (const chest of this.chests.values()) {
      if (chest.readyAt > 0 && this.now >= chest.readyAt) {
        chest.readyAt = 0;
        for (const [id, drop] of this.drops) {
          if (drop.chestId === chest.id) this.drops.delete(id);
        }
      }
    }
  }

  private spillChestLoot(chest: Chest, fancy: boolean, fromX: number, fromZ: number): void {
    for (const [id, drop] of this.drops) {
      if (drop.chestId === chest.id) this.drops.delete(id);
    }
    const spot = this.dropSpotBesideChest(chest, fromX, fromZ);
    const roll = Math.random();
    const drop: GroundDrop = {
      id: randomUUID(),
      chestId: chest.id,
      x: spot.x,
      z: spot.z,
      label: 'Bandage',
      kind: 'heal',
      heal: fancy ? 50 : 25,
    };
    if (roll < 0.35) {
      drop.label = fancy ? 'Medkit' : 'Bandage';
    } else {
      const weapons: WeaponId[] = ['heavy_pistol', 'lever_rifle', 'bow', 'taser'];
      const w = weapons[Math.floor(Math.random() * weapons.length)];
      drop.kind = 'weapon';
      drop.weapon = w;
      drop.label = WEAPONS[w].name;
      drop.heal = undefined;
    }
    this.drops.set(drop.id, drop);
  }

  private dropSpotBesideChest(chest: Chest, fromX: number, fromZ: number): { x: number; z: number } {
    const candidates: { x: number; z: number }[] = [];
    const dx = fromX - chest.x;
    const dz = fromZ - chest.z;
    const len = Math.hypot(dx, dz);
    if (len >= 0.2) candidates.push({ x: chest.x + (dx / len) * 1.35, z: chest.z + (dz / len) * 1.35 });
    candidates.push(
      { x: chest.x + 1.35, z: chest.z },
      { x: chest.x - 1.35, z: chest.z },
      { x: chest.x, z: chest.z + 1.35 },
      { x: chest.x, z: chest.z - 1.35 },
    );
    for (const spot of candidates) {
      if (this.dropSpotClear(spot.x, spot.z)) return spot;
    }
    return candidates[0];
  }

  private dropSpotClear(x: number, z: number): boolean {
    for (const building of this.map.buildingsAround(x, z, 1)) {
      if (circleHitsBuildingWalls(x, z, 0.35, building)) return false;
    }
    return true;
  }

  private collectDrop(p: LivePlayer, drop: GroundDrop): void {
    this.drops.delete(drop.id);
    if (drop.kind === 'heal') {
      p.hp = Math.min(p.maxHp, p.hp + (drop.heal || 25));
      p.events.push({ kind: 'loot', text: drop.label });
      return;
    }
    const w = drop.weapon || 'heavy_pistol';
    const slot = p.hotbar.findIndex((h, i) => i > 0 && !h);
    const idx = slot === -1 ? 1 + Math.floor(Math.random() * 4) : slot;
    if (idx === p.hotbarSlot) this.syncActiveSlot(p);
    p.hotbar[idx] = makeHotbarSlot(w);
    if (idx === p.hotbarSlot) {
      p.weapon = w;
      p.rarity = 'common';
      p.mag = WEAPONS[w].magSize;
      p.reloadingUntil = 0;
    }
    p.ammo += 18;
    p.events.push({ kind: 'loot', text: drop.label });
  }

  private seedDeer(): void {
    const chunks = this.map.allChunks();
    for (const c of chunks) {
      if (this.deer.size >= MAX_DEER) return;
      const anchor = c.deerAnchors.find((a) => a.hotspot) || c.deerAnchors[0];
      if (!anchor) continue;
      this.spawnPack(anchor.x, anchor.z, anchor.hotspot, anchor.minLevel, MAP_PACK_SIZE);
    }
    for (const c of chunks) {
      for (const a of c.deerAnchors) {
        if (this.deer.size >= MAX_DEER) return;
        if (this.deerNear(a.x, a.z, 18)) continue;
        this.spawnPack(a.x, a.z, a.hotspot, a.minLevel, MAP_PACK_SIZE);
      }
    }
  }

  private deerNear(x: number, z: number, radius: number): boolean {
    const r2 = radius * radius;
    for (const d of this.deer.values()) {
      const dx = d.x - x;
      const dz = d.z - z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }

  private seedChests(): void {
    const spawn = this.map.defaultSpawn();
    for (const c of this.map.chunksAround(spawn.x, spawn.z, 4)) {
      for (const ch of c.chests) this.chests.set(ch.id, { ...ch, readyAt: 0 });
    }
  }

  private spawnPack(x: number, z: number, hotspot: boolean, minLevel: number, maxCount = packSize(Math.random)): void {
    const count = Math.max(1, Math.min(maxCount, packSize(Math.random)));
    const origin = this.map.manifest.spawns[0] || this.map.defaultSpawn();
    const power = averageDeerPower(x, z, origin, this.map.manifest.worldSize);
    const types = packTypes(Math.random, hotspot, power);
    const packId = randomUUID();
    for (let i = 0; i < count; i++) {
      if (this.deer.size >= MAX_DEER) return;
      const ang = (i / count) * Math.PI * 2;
      const rad = i === 0 ? 0 : 6 + i * 1.6;
      const type = types[i % types.length];
      this.spawnDeerAt(x + Math.cos(ang) * rad, z + Math.sin(ang) * rad, hotspot, minLevel, type, packId);
    }
  }

  private spawnDeerAt(
    x: number,
    z: number,
    hotspot: boolean,
    minLevel: number,
    type = packTypes(Math.random, hotspot)[0],
    packId = randomUUID(),
  ): void {
    const rarity = pickRarity(Math.random, hotspot, 0);
    const origin = this.map.manifest.spawns[0] || this.map.defaultSpawn();
    const power = averageDeerPower(x, z, origin, this.map.manifest.worldSize);
    const clear = this.findClearDeerSpot(x, z, DEER_DEFS[type].radius);
    x = clear.x;
    z = clear.z;
    for (let n = 0; n < 8 && [...this.deer.values()].some((o) => o.hp > 0 && Math.hypot(o.x - x, o.z - z) < 2.2); n++) {
      const nudged = this.findClearDeerSpot(x + Math.cos(n) * (3 + n), z + Math.sin(n) * (3 + n), DEER_DEFS[type].radius);
      x = nudged.x;
      z = nudged.z;
    }
    const hp = deerMaxHp(type, rarity, hotspot, power);
    const affixes = pickAffixes(rarity, Math.random);
    const id = randomUUID();
    this.deer.set(id, {
      id,
      type,
      rarity,
      x,
      y: this.map.groundHeight(x, z),
      z,
      yaw: 0,
      hp,
      maxHp: hp,
      hotspot,
      homeX: x,
      homeZ: z,
      state: 'idle',
      slamUntil: 0,
      lastAttack: 0,
      aggroUntil: 0,
      deadUntil: 0,
      level: Math.max(minLevel, Math.round(power)) + (hotspot ? 1 : 0),
      affixes,
      packId,
      hurtUntil: 0,
      chargeAt: 0,
      blinkAt: 0,
    });
  }

  private respawnDeer(d: LiveDeer): void {
    const players = [...this.players.values()].map((p) => ({ x: p.x, z: p.z }));
    let x = d.homeX;
    let z = d.homeZ;
    if (!d.hotspot) {
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 60 + Math.random() * 80;
        const nx = d.homeX + Math.cos(ang) * rad;
        const nz = d.homeZ + Math.sin(ang) * rad;
        if (canRespawnAt(nx, nz, players, false)) {
          x = nx;
          z = nz;
          break;
        }
      }
      if (!canRespawnAt(x, z, players, false) && players.length) {
        d.deadUntil = this.now + 4000;
        return;
      }
    }
    const clear = this.findClearDeerSpot(x, z, DEER_DEFS[d.type].radius);
    d.x = clear.x;
    d.z = clear.z;
    d.y = this.map.groundHeight(d.x, d.z);
    d.hp = d.maxHp;
    d.state = 'idle';
  }

  private deerSpotClear(x: number, z: number, radius: number): boolean {
    if (!deerSpawnClearOfWater(x, z, this.map.watersAround(x, z, 1))) return false;
    return deerSpawnClear(x, z, radius, this.nearbyDeerBuildings(x, z));
  }

  private findClearDeerSpot(x: number, z: number, radius: number): { x: number; z: number } {
    if (this.deerSpotClear(x, z, radius)) return { x, z };
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      const rad = 4 + Math.floor(i / 7) * 4;
      const nx = x + Math.cos(ang) * rad;
      const nz = z + Math.sin(ang) * rad;
      if (this.deerSpotClear(nx, nz, radius)) return { x: nx, z: nz };
    }
    const pushed = this.outsideIfInside(x, z);
    if (this.deerSpotClear(pushed.x, pushed.z, radius)) return pushed;
    for (let i = 0; i < 16; i++) {
      const nx = pushed.x + Math.cos(i) * (22 + i);
      const nz = pushed.z + Math.sin(i) * (22 + i);
      if (this.deerSpotClear(nx, nz, radius)) return { x: nx, z: nz };
    }
    return pushed;
  }

  private nearbyDeerBuildings(x: number, z: number) {
    return this.map.buildingsAround(x, z, 1);
  }

  private moveDeer(d: LiveDeer, nx: number, nz: number, ny: number): void {
    const radius = DEER_DEFS[d.type].radius;
    const buildings = this.nearbyDeerBuildings(d.x, d.z);
    const blocked = (x: number, z: number, y: number) => buildings.some((b) => deerHitsBuilding(x, z, y, radius, b));
    if (!blocked(nx, nz, ny)) {
      d.x = nx;
      d.z = nz;
      d.y = ny;
      return;
    }
    if (DEER_DEFS[d.type].flying || ny > 0.4) {
      const roof = Math.max(...buildings.filter((b) => deerHitsBuilding(nx, nz, 0, radius, b)).map((b) => b.height + 1), ny);
      if (!blocked(nx, nz, roof)) {
        d.x = nx;
        d.z = nz;
        d.y = roof;
        return;
      }
    }
    if (!blocked(nx, d.z, d.y)) {
      d.x = nx;
      return;
    }
    if (!blocked(d.x, nz, d.y)) {
      d.z = nz;
    }
  }
}

export function playerUnspent(account: Account): number {
  return unspentPoints(account);
}

void pointInPolygon;

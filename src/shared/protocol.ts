import type { SkillId, WeaponId } from './constants.js';
import type { HeatCell, HotbarSlot, PublicDeer, PublicPlayer, PublicProjectile, Skills } from './types.js';

export type ClientMessage =
  | { type: 'hello'; token?: string; name?: string }
  | { type: 'input'; seq: number; mx: number; mz: number; yaw: number; pitch: number; sprint: boolean; jump: boolean; fire: boolean; reload: boolean }
  | { type: 'spawn'; spawnId?: string; teammateId?: string }
  | { type: 'hotbar'; slot: number }
  | { type: 'interact' }
  | { type: 'skill'; skill: SkillId }
  | { type: 'respec' }
  | { type: 'teamCreate'; name: string }
  | { type: 'teamJoin'; teamId: string }
  | { type: 'teamLeave' }
  | { type: 'teamApprove'; playerId: string }
  | { type: 'teamDecline'; playerId: string }
  | { type: 'chat'; text: string }
  | { type: 'upgradeGoogle' };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      token: string;
      name: string;
      kind: 'guest' | 'google';
      googleEnabled: boolean;
      mapId: string;
      needsSpawn: boolean;
    }
  | { type: 'error'; message: string }
  | {
      type: 'snapshot';
      t: number;
      you: PublicPlayer & {
        xp: number;
        level: number;
        unspent: number;
        skills: Skills;
        ammo: number;
        mag: number;
        hotbar: (HotbarSlot | null)[];
        hotbarSlot: number;
        lastHitBy: string | null;
        insideBuildingId: string | null;
        stamina: number;
      };
      players: PublicPlayer[];
      deer: PublicDeer[];
      projectiles: PublicProjectile[];
      chests: { id: string; x: number; z: number; open: boolean }[];
      drops: { id: string; x: number; z: number; label: string; kind: 'heal' | 'weapon' }[];
      heat: HeatCell[];
      teams: {
        id: string;
        name: string;
        members: { id: string; name: string }[];
        pending: { id: string; name: string }[];
      }[];
      chat: ChatLine[];
      events: GameEvent[];
    }
  | { type: 'needSpawn'; spawns: { id: string; label: string; x: number; z: number }[]; teammates: { id: string; name: string; x: number; z: number }[] }
  | { type: 'googleUpgrade'; url: string | null; message: string };

export type ChatLine = {
  id: string;
  from: string;
  text: string;
  kind: 'normal' | 'join';
  teamId?: string;
};

export type GameEvent =
  | { kind: 'hit'; target: string; amount: number }
  | { kind: 'kill'; deerType: string; rarity: string }
  | { kind: 'death' }
  | { kind: 'loot'; text: string }
  | { kind: 'teamWarn'; text: string }
  | { kind: 'level'; level: number };


import { SPRITE_PX_PER_METER } from './soldier-poses';
import { UNITS_PER_METER } from './units';
/**
 * Friendly soldiers who make the HQ feel lived in: a clerk at a desk, a jogger on the road,
 * a shooter at the range. Map pieces (editor Props tab), drawn by the renderer only: the sim never
 * sees them, nobody can shoot them, and they don't block anyone.
 *
 * Each one is placed at `at`. `to` is where a jogger or walker turns back, or what a shooter fires
 * at; without it they stand (or sit) facing `facing`.
 */

export type NpcAct = 'sit' | 'stand' | 'walk' | 'jog' | 'shoot';

export interface NpcDef {
  /** Written on the placeholder. */
  label: string;
  does: NpcAct;
  /** What the real art is, for whoever draws it. */
  brief: string;
}

const defs = {
  desk_clerk: {
    label: 'Desk clerk',
    does: 'sit',
    brief: 'Soldier in shirt sleeves seated at a desk, typing.',
  },
  officer: {
    label: 'Officer',
    does: 'stand',
    brief: 'Officer in service cap, hands behind the back, looking over a map table.',
  },
  guard: {
    label: 'Guard',
    does: 'stand',
    brief: 'Sentry with a slung rifle, standing at ease by a door or gate.',
  },
  jogger: {
    label: 'Jogger',
    does: 'jog',
    brief: 'Soldier in PT kit (grey shirt, black shorts) jogging.',
  },
  patrol: {
    label: 'Patrol',
    does: 'walk',
    brief: 'Soldier in full kit walking a beat, rifle held low.',
  },
  shooter: {
    label: 'Shooter',
    does: 'shoot',
    brief: 'Soldier at a firing line, rifle shouldered, aiming downrange.',
  },
  mechanic: {
    label: 'Mechanic',
    does: 'stand',
    brief: 'Mechanic in coveralls leaning over an engine with a wrench.',
  },
  scientist: {
    label: 'Scientist',
    does: 'stand',
    brief: 'Lab tech in a white coat over fatigues, holding a clipboard.',
  },
  comms: {
    label: 'Comms',
    does: 'stand',
    brief: 'Comms officer with a headset round the neck, a handset in one hand, by a radio set.',
  },
  trooper: {
    label: 'Trooper',
    does: 'stand',
    brief:
      'One of your classes, kitted out as you set it in the armory (weapon, armor, gear). Stands at ease.',
  },
  projectionist: {
    label: 'Film tech',
    does: 'sit',
    brief: 'Soldier seated by a film projector, threading a reel.',
  },
} as const satisfies Record<string, NpcDef>;

export type NpcKey = keyof typeof defs;
export const NPCS: Readonly<Record<NpcKey, NpcDef>> = defs;
export const NPC_KEYS = Object.keys(defs) as NpcKey[];
export const isNpcKey = (k: unknown): k is NpcKey =>
  typeof k === 'string' && Object.prototype.hasOwnProperty.call(defs, k);

/** The asset manifest's key of an NPC's picture. */
export const npcImage = <K extends NpcKey>(k: K): `npc_${K}` => `npc_${k}`;

export const NPC_PIXELS = 64;
export const NPC_BAKE_PIXELS = 200;
export const NPC_WORLD_SCALE =
  (NPC_BAKE_PIXELS / SPRITE_PX_PER_METER) * (UNITS_PER_METER / NPC_PIXELS);
export const NPC_WALK_FRAMES = 8;
export const NPC_WALKS = {
  patrol: { key: 'npc_move_patrol', cycleMs: 960 },
  jogger: { key: 'npc_move_jogger', cycleMs: 600 },
} as const;

export function npcWalk(key: string) {
  return key === 'patrol' || key === 'jogger' ? NPC_WALKS[key] : undefined;
}

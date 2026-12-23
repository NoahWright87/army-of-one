import type { BaseRoleId, KitId, RoleId, VehicleRoleId } from '../contracts/mission';
import {
  CLASSES,
  classDef,
  isLegalKit,
  kitCost,
  parseKit,
  parseRig,
  vehicleOf,
  weaponDef,
  type GearId,
  type LoadoutSet,
  kitsOf,
} from './loadouts';
import type { StringKey } from './strings';

/**
 * (07-c) Soldier roles ([D36]), (PHASE12-a) Sniper, Shield, Shotgunner, Bazooka ([D59]–[D62]): picked per new soldier on the respawn screen. No limits on how
 * many of each; every role has a spawn cost. The Rifleman is free ([D18]: you can always
 * throw another soldier in); the others are paid for from the mission's money (PHASE11).
 */
export interface RoleDef {
  id: RoleId;
  /** Key into strings.ts. */
  nameKey: StringKey;
  /** Key into strings.ts: one line for the picker. */
  blurbKey: StringKey;
  /** Spawn cost, spent at the soldier's spawn tick ([D36], [D51]). */
  cost: number;
  /**
   * What the fire button does. (PHASE12-a) 'sniper': a pistol, or the rifle once set up
   * ([D59]); 'pistol': the Shield's sidearm ([D60]); 'shotgun' ([D61]); 'rocket' ([D62]).
   */
  weapon:
    | 'rifle'
    | 'smg'
    | 'grenade'
    | 'mg'
    | 'sniper'
    | 'pistol'
    | 'shotgun'
    | 'rocket'
    | 'shell'
    /** (PHASE26) 'molotov': throws fire; 'flame': sprays it ([D222]). */
    | 'molotov'
    | 'flame';
  /** (PHASE12-b) A vehicle you drive ([D55], [D63]): its driving numbers are `tuning.drive.*`. */
  vehicle?: VehicleRoleId;
  /** (07-d) How an AI soldier of this role behaves ([D46]). */
  ai: AiProfile;
}

/**
 * (07-d) AI personality ([D46]): the same brain runs for every role; these numbers change what
 * it prefers. All TUNE.
 */
export interface AiProfile {
  /** How much it wants cover when there's a fight (0..1). */
  coverPreference: number;
  /** Fights from this share of its weapon's range. */
  preferredRange: number;
  /** Advancing vs holding (0..1). */
  aggression: number;
  /** Danger tolerance: retreats when visible enemy threat ÷ its side's threat exceeds this. */
  bravery: number;
  /** Retreats below this share of max HP. */
  retreatHp: number;
  /** How far from its post it will chase, world units. */
  leash: number;
  /** Fires while its spread at the target is within this many target hitbox radii. */
  burstTolerance: number;
  /** Threat this unit poses to the other side (others' danger sums). */
  threat: number;
  /** (PHASE13) How it wanders between its group's rally points when idle ([Q54]). */
  roam: RoamProfile;
  /**
   * (PHASE13) Shot at from well beyond its own range: close in fast ('charge', when healthy) or
   * fall back toward its friends ('fallback').
   */
  outranged: 'charge' | 'fallback';
  /** (PHASE13) How keen it is to step between a hurt squadmate and the shooter (0..1). */
  protect: number;
  /** (PHASE17) How keen it is to get in front of its friends (the Shield, 0..1). */
  screen?: number;
  /** (PHASE17) How keen it is to dig in at cover facing the threat (the MG, 0..1). */
  digIn?: number;
  /** (PHASE18) Sees this × `tuning.ai.sightRange` (default 1): the Sniper spots you far off. */
  sight?: number;
  /**
   * (Prototype, `ai.tactics`) How keen it is to come at you from the side, hopping cover to cover
   * (0..1, × the difficulty's `tactics.flank`). Close-range roles flank hardest.
   */
  flank?: number;
  /**
   * (Prototype, `ai.tactics`) Holds a firing position and covers its squad (Sniper, Machine
   * Gunner, Mortar): keeps firing instead of retreating, moves less, hangs back.
   */
  anchor?: boolean;
}

/**
 * (PHASE13) Idle temperament ([Q54]): loiter for a while, then score every rally point of the
 * group (including the one it's at) and walk to the best. Positive weights pull, negative push.
 * All TUNE.
 */
export interface RoamProfile {
  /** Seconds it stays put after arriving, [min, max]. */
  loiter: readonly [number, number];
  /** Likes far points (+) or staying close (−). */
  travel: number;
  /** Bonus for staying at the point it's already at. */
  stay: number;
  /** Toward (+) or away from (−) points our soldiers are near. */
  danger: number;
  /** Toward (+) or away from (−) points where its side is under attack (+ = sprints there). */
  assist: number;
  /** Dislikes (+) or likes (−) points other enemy soldiers already hold. */
  crowd: number;
  /** Loves (+) or avoids (−) points with cover around them. */
  cover: number;
  /** Prefers points far from the front (the side we attack from). */
  rear: number;
  /** Random variance, so every rifleman doesn't pick the same point. */
  jitter: number;
  /** Walking pace while roaming (share of full speed). */
  walk: number;
}

export const DEFAULT_ROLE: BaseRoleId = 'rifleman';

/** The built-in roles. Kits (a class and its loadout) resolve through `roleDef`. */
export const ROLES: readonly (RoleDef & { id: BaseRoleId })[] = [
  {
    id: 'rifleman',
    nameKey: 'role.rifleman',
    blurbKey: 'role.rifleman.blurb',
    cost: 0,
    weapon: 'rifle',
    ai: {
      coverPreference: 0.5, // TUNE
      preferredRange: 0.75, // TUNE
      aggression: 0.55, // TUNE
      bravery: 2.5, // TUNE
      retreatHp: 0.35, // TUNE
      leash: 650, // TUNE
      burstTolerance: 1.2, // TUNE
      threat: 1, // TUNE
      roam: {
        loiter: [3, 8],
        travel: 0.3,
        stay: 0.1,
        danger: -0.2,
        assist: 0.8,
        crowd: 0.4,
        cover: 0.3,
        rear: 0,
        jitter: 0.6,
        walk: 0.55,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.3, // TUNE
      flank: 0.4, // TUNE (prototype tactics)
    },
  },
  // (PHASE24, [D178]) Free like the Rifleman: faster, weaker, shorter-ranged.
  {
    id: 'smg',
    nameKey: 'role.smg',
    blurbKey: 'role.smg.blurb',
    cost: 0,
    weapon: 'smg',
    ai: {
      coverPreference: 0.5, // TUNE
      preferredRange: 0.6, // TUNE
      aggression: 0.7, // TUNE [D178]: closes in
      bravery: 2.5, // TUNE
      retreatHp: 0.35, // TUNE
      leash: 650, // TUNE
      burstTolerance: 1.2, // TUNE
      threat: 1, // TUNE
      roam: {
        loiter: [3, 8],
        travel: 0.3,
        stay: 0.1,
        danger: -0.2,
        assist: 0.8,
        crowd: 0.4,
        cover: 0.3,
        rear: 0,
        jitter: 0.6,
        walk: 0.55,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.3, // TUNE
      flank: 0.7, // TUNE (prototype tactics)
    },
  },
  {
    id: 'grenadier',
    nameKey: 'role.grenadier',
    blurbKey: 'role.grenadier.blurb',
    cost: 30, // TUNE [D51]
    weapon: 'grenade',
    ai: {
      coverPreference: 0.6, // TUNE
      preferredRange: 0.8, // TUNE
      aggression: 0.45, // TUNE
      bravery: 2, // TUNE
      retreatHp: 0.4, // TUNE
      leash: 550, // TUNE
      burstTolerance: 1,
      threat: 1, // TUNE
      roam: {
        loiter: [4, 9],
        travel: 0.2,
        stay: 0.2,
        danger: -0.2,
        assist: 0.6,
        crowd: 0.4,
        cover: 0.4,
        rear: 0.1,
        jitter: 0.5,
        walk: 0.55,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0.1, // TUNE
      flank: 0.5, // TUNE (prototype tactics)
    },
  },
  {
    id: 'gunner',
    nameKey: 'role.gunner',
    blurbKey: 'role.gunner.blurb',
    cost: 50, // TUNE [D51] (owner's example: a $50 Machine Gunner)
    weapon: 'mg',
    ai: {
      coverPreference: 0.95, // TUNE: seeks cover, then mounts
      preferredRange: 0.9, // TUNE
      aggression: 0.2, // TUNE: holds a position
      bravery: 3, // TUNE
      retreatHp: 0.25, // TUNE
      leash: 380, // TUNE
      burstTolerance: 1.8, // TUNE: long bursts (tight when mounted)
      threat: 1.5, // TUNE
      roam: {
        loiter: [12, 25],
        travel: -0.5,
        stay: 0.6,
        danger: -0.2,
        assist: 0.2,
        crowd: 0.6,
        cover: 0.9,
        rear: 0,
        jitter: 0.3,
        walk: 0.5,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      anchor: true, // TUNE (prototype tactics)
      digIn: 1, // TUNE (PHASE17): heads for cover facing the threat and mounts there
    },
  },
  // (PHASE12-a) [D59]–[D62]. Costs are first guesses ([D51]).
  {
    id: 'sniper',
    nameKey: 'role.sniper',
    blurbKey: 'role.sniper.blurb',
    cost: 40, // TUNE
    weapon: 'sniper',
    ai: {
      coverPreference: 0.8, // TUNE: likes cover (it steadies the rifle further)
      preferredRange: 0.85, // TUNE: fights from far away
      aggression: 0.15, // TUNE
      bravery: 1.5, // TUNE
      retreatHp: 0.45, // TUNE
      leash: 350, // TUNE
      burstTolerance: 1, // TUNE
      threat: 1.3, // TUNE
      roam: {
        loiter: [20, 40],
        travel: -0.6,
        stay: 0.8,
        danger: -0.8,
        assist: -0.4,
        crowd: -0.3,
        cover: 1,
        rear: 0.9,
        jitter: 0.2,
        walk: 0.5,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      anchor: true, // TUNE (prototype tactics)
      sight: 1.42, // TUNE (PHASE18): ~850, it opens fire well before you're close
    },
  },
  // (PHASE24, [D182]) The Scout: a pistol, little HP, fast, sees far and through concealment.
  {
    id: 'scout',
    nameKey: 'role.scout',
    blurbKey: 'role.scout.blurb',
    cost: 20, // TUNE
    weapon: 'pistol',
    ai: {
      coverPreference: 0.4, // TUNE
      preferredRange: 0.9, // TUNE: keeps its distance
      aggression: 0.3, // TUNE
      bravery: 1.2, // TUNE: spots, then runs
      retreatHp: 0.6, // TUNE
      leash: 700, // TUNE: ranges wide
      burstTolerance: 1.2, // TUNE
      threat: 0.4, // TUNE
      roam: {
        loiter: [2, 5],
        travel: 0.8,
        stay: -0.2,
        danger: 0.2,
        assist: 0.3,
        crowd: 0.6,
        cover: 0.2,
        rear: -0.2,
        jitter: 0.7,
        walk: 0.7,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      flank: 0.6, // TUNE (prototype tactics)
      sight: 1.6, // TUNE [D182]: ~960, sees well past everyone else
    },
  },
  // (PHASE24, [D183]) The Engineer: an SMG, sandbags on Q, spots hidden mines for the team.
  {
    id: 'engineer',
    nameKey: 'role.engineer',
    blurbKey: 'role.engineer.blurb',
    cost: 25, // TUNE
    weapon: 'smg',
    ai: {
      coverPreference: 0.8, // TUNE
      preferredRange: 0.7, // TUNE
      aggression: 0.4, // TUNE
      bravery: 1, // TUNE
      retreatHp: 0.4, // TUNE
      leash: 400, // TUNE
      burstTolerance: 1, // TUNE
      threat: 0.6, // TUNE
      roam: {
        loiter: [8, 16],
        travel: 0,
        stay: 0.4,
        danger: -0.3,
        assist: 0.2,
        crowd: 0.2,
        cover: 0.8,
        rear: 0.3,
        jitter: 0.4,
        walk: 0.6,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      flank: 0.3, // TUNE (prototype tactics)
      sight: 1, // TUNE
    },
  },
  // (PHASE24, [D184], [D190]) The Mortar: a pistol on the move; deployed (Z), it lobs shells over
  // cover, out past everyone's guns but not close in.
  {
    id: 'mortar',
    nameKey: 'role.mortar',
    blurbKey: 'role.mortar.blurb',
    cost: 45, // TUNE
    weapon: 'pistol',
    ai: {
      coverPreference: 0.9, // TUNE
      preferredRange: 1, // TUNE
      aggression: 0.2, // TUNE
      bravery: 0.8, // TUNE
      retreatHp: 0.5, // TUNE
      leash: 300, // TUNE
      burstTolerance: 1, // TUNE
      threat: 0.7, // TUNE
      roam: {
        loiter: [8, 16],
        travel: 0,
        stay: 0.4,
        danger: -0.3,
        assist: 0.4,
        crowd: 0.3,
        cover: 0.8,
        rear: 0.6,
        jitter: 0.4,
        walk: 0.6,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      anchor: true, // TUNE (prototype tactics)
      sight: 1.3, // TUNE
    },
  },
  // (PHASE24, [D185], [D191]) The Medic: a pistol; soldiers near it (itself too) regenerate faster.
  {
    id: 'medic',
    nameKey: 'role.medic',
    blurbKey: 'role.medic.blurb',
    cost: 30, // TUNE
    weapon: 'pistol',
    ai: {
      coverPreference: 0.7, // TUNE
      preferredRange: 0.8, // TUNE
      aggression: 0.3, // TUNE
      bravery: 1, // TUNE
      retreatHp: 0.4, // TUNE
      leash: 350, // TUNE
      burstTolerance: 1, // TUNE
      threat: 0.5, // TUNE
      roam: {
        loiter: [8, 16],
        travel: 0,
        stay: 0.4,
        danger: -0.3,
        assist: 0.4,
        crowd: 0.3,
        cover: 0.8,
        rear: 0.6,
        jitter: 0.4,
        walk: 0.6,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0, // TUNE
      sight: 1, // TUNE
    },
  },
  {
    id: 'shield',
    nameKey: 'role.shield',
    blurbKey: 'role.shield.blurb',
    cost: 35, // TUNE
    weapon: 'pistol',
    ai: {
      coverPreference: 0.1, // TUNE: it is the cover
      preferredRange: 0.5, // TUNE
      aggression: 0.5, // TUNE
      bravery: 4, // TUNE: holds the line
      retreatHp: 0.2, // TUNE
      leash: 320, // TUNE: stays with its squad
      burstTolerance: 1.5, // TUNE
      threat: 0.7, // TUNE
      roam: {
        loiter: [4, 9],
        travel: 0.2,
        stay: 0.2,
        danger: 0,
        assist: 1,
        crowd: 0.3,
        cover: 0,
        rear: -0.3,
        jitter: 0.5,
        walk: 0.5,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 1, // TUNE
      screen: 1, // TUNE (PHASE17): gets in front
    },
  },
  {
    id: 'shotgun',
    nameKey: 'role.shotgun',
    blurbKey: 'role.shotgun.blurb',
    cost: 30, // TUNE
    weapon: 'shotgun',
    ai: {
      coverPreference: 0.3, // TUNE
      preferredRange: 0.6, // TUNE: closes in
      aggression: 0.85, // TUNE
      bravery: 3, // TUNE
      retreatHp: 0.25, // TUNE
      leash: 700, // TUNE: chases
      burstTolerance: 3, // TUNE: the spread is the point
      threat: 1.2, // TUNE
      roam: {
        loiter: [3, 7],
        travel: 0.5,
        stay: 0,
        danger: 0.1,
        assist: 1,
        crowd: 0.4,
        cover: 0.2,
        rear: -0.2,
        jitter: 0.6,
        walk: 0.6,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.5, // TUNE
      flank: 1, // TUNE (prototype tactics)
    },
  },
  {
    id: 'bazooka',
    nameKey: 'role.bazooka',
    blurbKey: 'role.bazooka.blurb',
    cost: 60, // TUNE
    weapon: 'rocket',
    ai: {
      coverPreference: 0.7, // TUNE
      preferredRange: 0.8, // TUNE
      aggression: 0.3, // TUNE
      bravery: 2, // TUNE
      retreatHp: 0.35, // TUNE
      leash: 450, // TUNE
      burstTolerance: 4, // TUNE
      threat: 1.5, // TUNE: scary for vehicles later
      roam: {
        loiter: [6, 12],
        travel: 0,
        stay: 0.3,
        danger: -0.3,
        assist: 0.5,
        crowd: 0.4,
        cover: 0.6,
        rear: 0.3,
        jitter: 0.4,
        walk: 0.5,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0.1, // TUNE
      flank: 0.2, // TUNE (prototype tactics)
    },
  },
  // (PHASE26, [D222]) The fire classes. Costs are first guesses.
  {
    id: 'molotov',
    nameKey: 'role.molotov',
    blurbKey: 'role.molotov.blurb',
    cost: 30, // TUNE
    weapon: 'molotov',
    ai: {
      coverPreference: 0.6, // TUNE
      preferredRange: 0.8, // TUNE
      aggression: 0.5, // TUNE
      bravery: 2, // TUNE
      retreatHp: 0.4, // TUNE
      leash: 550, // TUNE
      burstTolerance: 1, // TUNE
      threat: 1.1, // TUNE
      roam: {
        loiter: [4, 9],
        travel: 0.2,
        stay: 0.2,
        danger: -0.2,
        assist: 0.6,
        crowd: 0.4,
        cover: 0.4,
        rear: 0.1,
        jitter: 0.5,
        walk: 0.55,
      }, // TUNE
      outranged: 'fallback', // TUNE
      protect: 0.1, // TUNE
      flank: 0.5, // TUNE
    },
  },
  {
    id: 'flamethrower',
    nameKey: 'role.flamethrower',
    blurbKey: 'role.flamethrower.blurb',
    cost: 45, // TUNE
    weapon: 'flame',
    ai: {
      coverPreference: 0.3, // TUNE
      preferredRange: 0.7, // TUNE: closes in
      aggression: 0.8, // TUNE
      bravery: 3, // TUNE
      retreatHp: 0.25, // TUNE
      leash: 650, // TUNE
      burstTolerance: 4, // TUNE: it sprays
      threat: 1.4, // TUNE
      roam: {
        loiter: [3, 7],
        travel: 0.4,
        stay: 0,
        danger: 0.1,
        assist: 0.9,
        crowd: 0.6,
        cover: 0.2,
        rear: -0.1,
        jitter: 0.6,
        walk: 0.55,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.3, // TUNE
      flank: 1, // TUNE
    },
  },
  // (PHASE12-b) Vehicles ([D63]): very expensive, very powerful.
  {
    id: 'truck',
    nameKey: 'role.truck',
    blurbKey: 'role.truck.blurb',
    cost: 120, // TUNE
    weapon: 'mg',
    vehicle: 'truck',
    ai: {
      coverPreference: 0, // TUNE
      preferredRange: 0.7, // TUNE
      aggression: 0.7, // TUNE
      bravery: 4, // TUNE
      retreatHp: 0.2, // TUNE
      leash: 900, // TUNE
      burstTolerance: 2, // TUNE
      threat: 3, // TUNE
      roam: {
        loiter: [2, 5],
        travel: 0.8,
        stay: -0.3,
        danger: 0,
        assist: 0.6,
        crowd: 0.5,
        cover: -0.8,
        rear: 0,
        jitter: 0.6,
        walk: 0.6,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.4, // TUNE
      flank: 0.3, // TUNE (prototype tactics)
    },
  },
  {
    id: 'tank',
    nameKey: 'role.tank',
    blurbKey: 'role.tank.blurb',
    cost: 250, // TUNE
    weapon: 'shell',
    vehicle: 'tank',
    ai: {
      coverPreference: 0, // TUNE
      preferredRange: 0.75, // TUNE
      aggression: 0.5, // TUNE
      bravery: 8, // TUNE
      retreatHp: 0.15, // TUNE
      leash: 800, // TUNE
      burstTolerance: 4, // TUNE
      threat: 6, // TUNE: scary ([D46])
      roam: {
        loiter: [6, 12],
        travel: 0.3,
        stay: 0.2,
        danger: 0.2,
        assist: 0.8,
        crowd: 0.5,
        cover: -0.8,
        rear: -0.2,
        jitter: 0.4,
        walk: 0.6,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.6, // TUNE
    },
  },
  {
    id: 'sidecar',
    nameKey: 'role.sidecar',
    blurbKey: 'role.sidecar.blurb',
    cost: 65, // TUNE
    weapon: 'mg',
    vehicle: 'sidecar',
    ai: {
      coverPreference: 0, // TUNE
      preferredRange: 0.7, // TUNE
      aggression: 0.7, // TUNE
      bravery: 2, // TUNE
      retreatHp: 0.2, // TUNE
      leash: 900, // TUNE
      burstTolerance: 2, // TUNE
      threat: 1.8, // TUNE
      roam: {
        loiter: [2, 5],
        travel: 0.8,
        stay: -0.3,
        danger: 0,
        assist: 0.6,
        crowd: 0.5,
        cover: -0.8,
        rear: 0,
        jitter: 0.6,
        walk: 0.6,
      }, // TUNE
      outranged: 'charge', // TUNE
      protect: 0.4, // TUNE
    },
  },
];

const kitDefs = new Map<KitId, RoleDef>();

export function roleDef(id: RoleId | undefined): RoleDef {
  const kit = parseKit(id);
  if (!kit) {
    const v = vehicleOf(id);
    if (!v || v === id) return ROLES.find((r) => r.id === id) ?? ROLES[0]!;
  }
  const key = id as KitId;
  let def = kitDefs.get(key);
  if (!def && !kit) {
    // ([D239]) A vehicle: its own role, whatever it's fitted with.
    def = { ...ROLES.find((r) => r.id === vehicleOf(id))!, id: key };
    kitDefs.set(key, def);
  }
  if (!def && kit) {
    // The weapon's role gives the weapon code and the AI; the class gives the name and price.
    const base = ROLES.find((r) => r.id === weaponDef(kit.weapon).role)!;
    const c = classDef(kit.classId);
    def = { ...base, id: key, nameKey: c.nameKey, blurbKey: c.blurbKey, cost: kitCost(kit) };
    if (kitDefs.size >= 2000) kitDefs.clear();
    kitDefs.set(key, def);
  }
  return def!;
}

export function isRoleId(v: unknown): v is RoleId {
  return ROLES.some((r) => r.id === v) || parseKit(v) !== null || parseRig(v) !== null;
}

/** (PHASE27) A role someone may deploy as: a built-in one, or a kit the current rules allow. */
export function isDeployable(v: unknown): v is RoleId {
  return ROLES.some((r) => r.id === v) || isLegalKit(v) || parseRig(v) !== null;
}

/** (PHASE27) The built-in role behind an id: itself, or the one a kit's weapon works like. */
export function baseRole(id: RoleId | undefined): BaseRoleId {
  const kit = parseKit(id);
  if (kit) return weaponDef(kit.weapon).role;
  return vehicleOf(id) ?? (id as BaseRoleId | undefined) ?? 'rifleman';
}

/** (PHASE27) Gear the old specialists have built in. */
const BUILT_IN: Partial<Record<BaseRoleId, readonly GearId[]>> = {
  medic: ['medkit'],
  engineer: ['sandbags', 'mineDetector'],
  scout: ['binoculars'],
};

/** (PHASE27) Does this soldier have that gear's ability: a kit's gear, or an old specialist's own? */
export function hasGear(id: RoleId | undefined, gear: GearId): boolean {
  const kit = parseKit(id);
  return kit
    ? kit.gear.includes(gear)
    : !!BUILT_IN[(id ?? 'rifleman') as BaseRoleId]?.includes(gear);
}

/** (PHASE27) The built-in role whose figure and icon a soldier wears. */
export function lookRole(id: RoleId | undefined): BaseRoleId {
  const kit = parseKit(id);
  if (!kit) return baseRole(id);
  if (kit.classId === 'engineer') return 'engineer';
  if (kit.classId === 'support' && kit.weapon !== 'shield') return 'medic';
  return weaponDef(kit.weapon).role;
}

/** (PHASE27) What the spawn picker offers: the six classes, then the vehicles, as configured. */
export function rosterOf(set: LoadoutSet): RoleId[] {
  return kitsOf(set);
}

/** (PHASE27) The free soldier to fall back on: the roster's Infantry, else the Rifleman ([D18]). */
export function freeRole(roster: readonly RoleId[] | undefined): RoleId {
  const free = CLASSES[0]!.id;
  return roster?.find((r) => parseKit(r)?.classId === free) ?? DEFAULT_ROLE;
}

/** (PHASE27) What the picker lists for a map: its roster of kits, else every built-in role. */
export function pickerRoster(roles: readonly RoleId[] | undefined): readonly RoleId[] {
  return roles?.some((id) => parseKit(id)) ? roles : ROLES.map((r) => r.id);
}

import type { Tick } from '../sim/core/time';

export type SoldierId = string; // "S1", "S2", ... allocated in spawn order
export type SpawnPointId = string;
export type MissionId = string;
/** What a soldier can call out. 'ready' is only in older recordings now. */
export type EmoteId = 'countdown' | 'cover' | 'hold' | 'medic' | 'move' | 'ready';
/**
 * The built-in roles: what enemies, squads, the editor, the arena and basic
 * training use, and what a loadout resolves to for its weapon's behaviour (`baseRole`).
 */
export type BaseRoleId =
  | 'rifleman'
  /** Free, fast-firing, short-ranged. */
  | 'smg'
  | 'grenadier'
  | 'gunner'
  | 'sniper'
  /** Fragile and fast; sees far and through concealment; reveals for the team. */
  | 'scout'
  /** Builds sandbags; spots hidden mines for the team. */
  | 'engineer'
  /** Deploys to lob shells over cover, with a minimum range. */
  | 'mortar'
  /** Nearby soldiers (and itself) regenerate faster. */
  | 'medic'
  | 'shield'
  | 'shotgun'
  | 'bazooka'
  /** Throws bottles that set the ground on fire. */
  | 'molotov'
  /** Sprays fire in a short cone. */
  | 'flamethrower'
  /** Vehicles: one unit you drive. */
  | 'truck'
  | 'tank'
  | 'sidecar';

export type VehicleRoleId = Extract<BaseRoleId, 'truck' | 'tank' | 'sidecar'>;

/** The six classes a player configures. */
export type ClassId = 'infantry' | 'heavy' | 'support' | 'engineer' | 'demolitions' | 'recon';

/**
 * A class with its loadout, spelled out:
 * `kit:<class>/<weapon>/<sidearm or ->/<armor>/<gear+gear or ->` (`content/loadouts.ts` reads and
 * writes it). The id *is* the loadout, so whatever carries a role (recordings, saves, the party
 * wire, the money ledger, the tape) carries the exact loadout too.
 * A vehicle's is `kit:<vehicle>/<weapon>/<body>`.
 */
export type KitId = `kit:${string}`;

/**
 * A soldier's role, picked per new soldier on the respawn screen. A resumed soldier
 * keeps theirs. Absent on a record means 'rifleman' (older records).
 */
export type RoleId = BaseRoleId | KitId;

/** What campaign reserves are counted by: a class, or a vehicle. */
export type RosterKey = ClassId | VehicleRoleId;

/**
 * What fired a recorded shot. Absent on a shot action = the role's own gun (older
 * recordings). Needed because a Sniper fires a pistol or a rifle depending on its set-up.
 */
export type ShotWeapon =
  'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun' | 'rocket' | 'shell' | 'flame';

/**
 * A stance a soldier has settled into; standing is the absence of one.
 * Braced: steadied on cover. Prone: a Sniper lying down. Deployed: a Machine Gunner's tripod.
 */
export type StanceId = 'braced' | 'prone' | 'deployed';

// ---------- Recording ----------

/** Position + facing the soldier must be at, at tick t. Sorted by t. */
export interface Waypoint {
  t: Tick;
  x: number;
  y: number;
  facing: number;
}

/** Discrete recorded actions. Outcomes (hits, damage, deaths) are NOT recorded: they're re-simulated. */
export type RecordedAction =
  | { kind: 'emote'; t: Tick; emote: EmoteId }
  | {
      kind: 'shot';
      t: Tick;
      x: number;
      y: number;
      angle: number;
      /** The weapon, when it isn't the role's plain gun. */
      gun?: ShotWeapon;
      /** Fired from this mounted gun: an echo only fires it while manning it. */
      mount?: string;
    }
  /** A grenade throw: where it left from, its final angle and throw distance. */
  | {
      kind: 'throw';
      t: Tick;
      x: number;
      y: number;
      angle: number;
      distance: number;
      /** A Mortar's shell, not a grenade. */
      mortar?: true;
      /** A Molotov, not a grenade. */
      molotov?: true;
      /** From this mounted mortar: as for a shot. */
      mount?: string;
    }
  /** He started going over a piece of cover (`id`), from (x, y): echoes may cross it here. */
  | { kind: 'climb'; t: Tick; x: number; y: number; toX: number; toY: number; id: string }
  /**
   * The soldier settled into a stance, or (absent) stood up. Echoes need it
   * for what it does to them (a prone soldier is harder to hit) and to their shots' range.
   */
  | { kind: 'stance'; t: Tick; x: number; y: number; stance?: StanceId }
  /** An Engineer built sandbags from (x, y), facing `angle`. */
  | { kind: 'build'; t: Tick; x: number; y: number; angle: number }
  | {
      kind: 'interact';
      t: Tick;
      x: number;
      y: number;
      targetId: string;
      /**
       * (additive) The state right after the original press: a lever's (true = open/lowered), or
       * whether he got on a mounted gun (true) or off.
       */
      on?: boolean;
    };

/** 'stepOut': the player left this soldier alive on purpose; its lane ends in O. */
export type SegmentEndReason = 'death' | 'missionComplete' | 'suspended' | 'stepOut';

export interface RecordingSegment {
  startTick: Tick; // first tick under direct control
  endTick: Tick; // last tick under direct control (inclusive)
  waypoints: Waypoint[]; // first.t === startTick, last.t === endTick
  actions: RecordedAction[]; // sorted by t
  endReason: SegmentEndReason;
}

/**
 * A soldier's place in their spawn point's arrivals: `spot` is their
 * index in the planned spread order; soldiers who came on a truck or boat also name the `ride`
 * (numbered per spawn point), when it arrived (`rideTick`) and their `seat` (0 = first off).
 * Vehicles driving themselves in have a ride of their own and no seat.
 */
export interface ArrivalTicket {
  spot: number;
  ride?: number;
  rideTick?: Tick;
  seat?: number;
}

export interface SoldierRecord {
  id: SoldierId;
  ordinal: number; // 1-based, for "Soldier 3"
  spawnPointId: SpawnPointId;
  spawnTick: Tick; // === segments[0].startTick
  /** (additive) Absent = 'rifleman'. */
  roleId?: RoleId;
  /** (additive) How this soldier arrived; absent in older saves. */
  arrival?: ArrivalTicket;
  segments: RecordingSegment[]; // contiguous: segments[i+1].startTick === segments[i].endTick + 1
}

// ---------- Observation (what an attempt saw) ----------

export type LaneFate =
  /** Alive at obs.toTick; recording continues past it. `hp`: share of max HP then. */
  | { kind: 'alive'; hp?: number }
  | { kind: 'died'; tick: Tick; cause: string }
  /** Reached end of recording alive → O. `hp`: share of max HP left then. */
  | { kind: 'static'; tick: Tick; hp?: number }
  | { kind: 'interrupted'; tick: Tick; reason: string } // could not follow its schedule; froze
  | { kind: 'neverSpawned'; reason: string }; // spawn point not ours at spawnTick

export type MarkerKind =
  | 'spawn'
  | 'kill'
  | 'hazardDestroyed'
  | 'interact'
  | 'damaged'
  | 'capture'
  | 'objective'
  | 'interrupted'
  | 'death'
  | 'open';

export interface TimelineMarker {
  soldierId: SoldierId;
  tick: Tick;
  kind: MarkerKind;
  stringKey: string; // key into src/content/strings.ts, for tooltips
  refId?: string; // entity involved, if any
}

export interface AttemptObservation {
  kind: 'attempt' | 'resolve'; // 'resolve' = background scrubber pass, no live soldier
  attempt: number; // 1-based attempt index (a resolve pass uses the attempt it follows)
  fromTick: Tick; // first simulated tick (0 or a snapshot tick)
  toTick: Tick; // last simulated tick (a resolve pass may report progressively)
  live?: { soldierId: SoldierId; mode: 'new' | 'resume'; controlFromTick: Tick }; // absent for 'resolve'
  /** Every lane that existed (spawned and not already dead) at some point in [fromTick, toTick]. */
  lanes: Record<SoldierId, LaneFate>;
  markers: TimelineMarker[]; // all markers inside the window
  missionComplete?: { tick: Tick; bySoldierId: SoldierId };
  endReason: SegmentEndReason | 'resolved';
  /**
   * Capture points reaching a stage inside [fromTick, toTick], in tick order.
   * Absent = none observed (same as []).
   */
  captures?: CaptureObservation[];
  /** Enemy soldiers/structures lost inside the window, whatever caused it. */
  enemyLosses?: EnemyLossObservation[];
  /** Capture points that stopped being ours inside the window. */
  pointLosses?: PointLossObservation[];
}

/** The world-level fields of an observation (what capture and loss folds read). */
export type WorldObservation = Pick<
  AttemptObservation,
  'attempt' | 'fromTick' | 'toTick' | 'captures' | 'enemyLosses' | 'pointLosses'
>;

/** What kind of enemy loss earns a bounty. */
export type EnemyLossKind = 'soldier' | 'turret' | 'vehicle' | 'mine';

/** An enemy soldier died, or an enemy structure was destroyed, at `tick`. */
export interface EnemyLossObservation {
  refId: string;
  kind: EnemyLossKind;
  /** Enemy soldiers: their role (bounties may differ by role). */
  roleId?: RoleId;
  tick: Tick;
}

/** A capture point went from ours back to neutral (enemy soldiers retook it). */
export interface PointLossObservation {
  pointId: string;
  tick: Tick;
}

/** World-level loss truth, folded like `CaptureTruth`. */
export interface LossTruth {
  enemies: (EnemyLossObservation & { observedInAttempt: number })[];
  points: (PointLossObservation & { observedInAttempt: number })[];
}

/** A capture point reached `stage` at `tick`; `by` = the soldiers in the circle then. */
export interface CaptureObservation {
  pointId: string;
  stage: 'neutral' | 'ours';
  tick: Tick;
  by: SoldierId[];
}

// ---------- Truth ----------

/**
 * World-level capture truth: when each capture point reached each stage in the latest
 * truth, folded with the same window rules as lanes. At most one entry per
 * (pointId, stage); sorted by tick, then pointId.
 */
export interface CaptureTruth extends CaptureObservation {
  observedInAttempt: number;
}

/** A capture point's 'ours' tick changed in a fold (null = not captured). */
export interface CaptureChange {
  pointId: string;
  before: Tick | null;
  after: Tick | null;
}

export type LaneSpanKind = 'alive' | 'lost' | 'frozen' | 'unresolved';

export interface LaneSpan {
  from: Tick;
  to: Tick; // inclusive
  kind: LaneSpanKind;
  observedInAttempt: number; // which attempt established this span
}

export type LaneEnd =
  | { kind: 'death'; tick: Tick } // X
  /** O: alive at end of recording, resumable. `hp`: share of max HP left. */
  | { kind: 'open'; tick: Tick; hp?: number }
  | { kind: 'interrupted'; tick: Tick } // !  not resumable
  | { kind: 'neverSpawned' } // whole lane greyed
  | { kind: 'unresolved' } // scrubber hasn't caught up
  | { kind: 'complete'; tick: Tick }; // mission completed during this soldier's life

export interface LaneTruth {
  soldierId: SoldierId;
  recordedFrom: Tick;
  recordedTo: Tick;
  spans: LaneSpan[]; // sorted, non-overlapping, exactly covering [recordedFrom, recordedTo]
  end: LaneEnd;
  markers: TimelineMarker[];
}

export interface LaneChange {
  soldierId: SoldierId;
  before: LaneEnd;
  after: LaneEnd;
}

// ---------- Spawn options ----------

export type SpawnOption =
  | {
      kind: 'new';
      spawnPointId: SpawnPointId;
      entryTick: Tick;
      /** The arrival ticket at `entryTick` (for infantry unless picked per role). */
      arrival?: ArrivalTicket;
    }
  | { kind: 'resume'; soldierId: SoldierId; resumeTick: Tick; leadInFromTick: Tick };

// ---------- Persisted mission ----------

export interface InProgressLife {
  soldierId: SoldierId;
  mode: 'new' | 'resume';
  attempt: number;
  attemptFromTick: Tick;
  segmentSoFar: RecordingSegment; // endReason 'suspended'
  /** (additive) Spawn point of a 'new' life: its record doesn't exist yet. */
  spawnPointId?: SpawnPointId;
  /** (additive) Role of a 'new' life. Absent = rifleman. */
  roleId?: RoleId;
  /** (additive) A 'new' life's arrival ticket. */
  arrival?: ArrivalTicket;
  /** Other locally controlled lives, checkpointed at the primary player's tick. */
  companions?: {
    soldierId: SoldierId;
    spawnPointId?: SpawnPointId;
    roleId?: RoleId;
    segmentSoFar: RecordingSegment;
  }[];
}

export interface MissionState {
  schemaVersion: 1;
  missionId: MissionId;
  attemptCount: number;
  soldiers: SoldierRecord[];
  lanes: LaneTruth[];
  completed?: { attempt: number; tick: Tick; bySoldierId: SoldierId };
  inProgress?: InProgressLife;
  /** Capture truth; absent in older saves and on maps without capture points (= []). */
  captureTruth?: CaptureTruth[];
  /** Enemy losses and lost points; absent in older saves (= nothing known yet). */
  lossTruth?: LossTruth;
  /**
   * The map's revision (`MapDef.rev`) when this mission began; absent = 0. A save from
   * another revision is dropped: its recordings were made on a different layout.
   */
  mapRev?: number;
}

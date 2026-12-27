import type { Tick } from '../sim/core/time';

export type SoldierId = string; // "S1", "S2", ... allocated in spawn order
export type SpawnPointId = string;
export type MissionId = string;
/** What a soldier can call out ([D264]). 'ready' is only in older recordings now. */
export type EmoteId = 'countdown' | 'cover' | 'hold' | 'medic' | 'move' | 'ready';
/**
 * (07-c) The built-in roles ([D36]): what enemies, squads, the editor, the arena and basic
 * training use, and what a loadout resolves to for its weapon's behaviour (`baseRole`).
 */
export type BaseRoleId =
  | 'rifleman'
  /** (PHASE24, [D178]) Free, fast-firing, short-ranged. */
  | 'smg'
  | 'grenadier'
  | 'gunner'
  /** (PHASE12-a) [D59]–[D62]. */
  | 'sniper'
  /** (PHASE24, [D182]) Fragile and fast; sees far and through concealment; reveals for the team. */
  | 'scout'
  /** (PHASE24, [D183]) Builds sandbags; spots hidden mines for the team. */
  | 'engineer'
  /** (PHASE24, [D184], [D190]) Deploys to lob shells over cover, with a minimum range. */
  | 'mortar'
  /** (PHASE24, [D185], [D191]) Nearby soldiers (and itself) regenerate faster. */
  | 'medic'
  | 'shield'
  | 'shotgun'
  | 'bazooka'
  /** (PHASE26, [D222]) Throws bottles that set the ground on fire. */
  | 'molotov'
  /** (PHASE26, [D222]) Sprays fire in a short cone. */
  | 'flamethrower'
  /** (PHASE12-b) Vehicles: one unit you drive ([D55], [D63]). */
  | 'truck'
  | 'tank'
  | 'sidecar';

export type VehicleRoleId = Extract<BaseRoleId, 'truck' | 'tank' | 'sidecar'>;

/** (PHASE27, [D227]) The six classes a player configures. */
export type ClassId = 'infantry' | 'heavy' | 'support' | 'engineer' | 'demolitions' | 'recon';

/**
 * (PHASE27, [D228]) A class with its loadout, spelled out:
 * `kit:<class>/<weapon>/<sidearm or ->/<armor>/<gear+gear or ->` (`content/loadouts.ts` reads and
 * writes it). The id *is* the loadout, so whatever carries a role (recordings, saves, the party
 * wire, the money ledger, the tape) carries the exact loadout too.
 * ([D239]) A vehicle's is `kit:<vehicle>/<weapon>/<body>`.
 */
export type KitId = `kit:${string}`;

/**
 * A soldier's role, picked per new soldier on the respawn screen ([D36]). A resumed soldier
 * keeps theirs. Absent on a record means 'rifleman' (records from before 07-c).
 */
export type RoleId = BaseRoleId | KitId;

/** (PHASE27) What campaign reserves are counted by: a class, or a vehicle. */
export type RosterKey = ClassId | VehicleRoleId;

/**
 * (PHASE12-a) What fired a recorded shot. Absent on a shot action = the role's own gun (older
 * recordings). Needed because a Sniper fires a pistol or a rifle depending on its set-up.
 */
export type ShotWeapon =
  'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun' | 'rocket' | 'shell' | 'flame';

/**
 * (PHASE20) A stance a soldier has settled into ([D160]); standing is the absence of one.
 * Braced: steadied on cover. Prone: a Sniper lying down. Deployed: a Machine Gunner's tripod.
 */
export type StanceId = 'braced' | 'prone' | 'deployed';

// ---------- Recording (produced by 03-a, stored by 03-c, read by 03-b for extents) ----------

/** Position + facing the soldier must be at, at tick t. Sorted by t. */
export interface Waypoint {
  t: Tick;
  x: number;
  y: number;
  facing: number;
}

/** Discrete recorded actions. Outcomes (hits, damage, deaths) are NOT recorded: they're re-simulated [E3]. */
export type RecordedAction =
  | { kind: 'emote'; t: Tick; emote: EmoteId }
  | {
      kind: 'shot';
      t: Tick;
      x: number;
      y: number;
      angle: number;
      /** (PHASE12-a) The weapon, when it isn't the role's plain gun ([D59]–[D62]). */
      gun?: ShotWeapon;
    }
  /** (07-c) A grenade throw: where it left from, its final angle and throw distance ([D37]). */
  | {
      kind: 'throw';
      t: Tick;
      x: number;
      y: number;
      angle: number;
      distance: number;
      /** (PHASE24, [D184]) A Mortar's shell, not a grenade. */
      mortar?: true;
      /** (PHASE26) A Molotov, not a grenade. */
      molotov?: true;
    }
  /**
   * (PHASE20) The soldier settled into a stance, or (absent) stood up ([D160]). Echoes need it
   * for what it does to them (a prone soldier is harder to hit) and to their shots' range.
   */
  | { kind: 'stance'; t: Tick; x: number; y: number; stance?: StanceId }
  /** (PHASE24, [D183]) An Engineer built sandbags from (x, y), facing `angle`. */
  | { kind: 'build'; t: Tick; x: number; y: number; angle: number }
  | {
      kind: 'interact';
      t: Tick;
      x: number;
      y: number;
      targetId: string;
      /** (03-a, additive) The lever's state right after the original press (true = open/lowered). */
      on?: boolean;
    };

/** (PHASE24) 'stepOut': the player left this soldier alive on purpose ([D181]); its lane ends in O. */
export type SegmentEndReason = 'death' | 'missionComplete' | 'suspended' | 'stepOut';

export interface RecordingSegment {
  startTick: Tick; // first tick under direct control
  endTick: Tick; // last tick under direct control (inclusive)
  waypoints: Waypoint[]; // first.t === startTick, last.t === endTick
  actions: RecordedAction[]; // sorted by t
  endReason: SegmentEndReason;
}

/**
 * (PHASE25, [D211]–[D214]) A soldier's place in their spawn point's arrivals: `spot` is their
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
  /** (07-c, additive) Absent = 'rifleman'. */
  roleId?: RoleId;
  /** (PHASE25, additive) How this soldier arrived ([D211]); absent in older saves. */
  arrival?: ArrivalTicket;
  segments: RecordingSegment[]; // contiguous: segments[i+1].startTick === segments[i].endTick + 1
}

// ---------- Observation (produced by 03-a's attempt runner, consumed by 03-b) ----------

export type LaneFate =
  /** alive at obs.toTick; recording continues past it. (PHASE12-d) `hp`: share of max HP then. */
  | { kind: 'alive'; hp?: number }
  | { kind: 'died'; tick: Tick; cause: string }
  /** reached end of recording alive → O. (PHASE12-d) `hp`: share of max HP left then. */
  | { kind: 'static'; tick: Tick; hp?: number }
  | { kind: 'interrupted'; tick: Tick; reason: string } // could not follow its schedule; froze [D24]
  | { kind: 'neverSpawned'; reason: string }; // spawn point not ours at spawnTick [D26]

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
  kind: 'attempt' | 'resolve'; // 'resolve' = background scrubber pass, no live soldier [D23]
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
   * (05-a) Capture points reaching a stage inside [fromTick, toTick] ([D11]), in tick order.
   * Absent = none observed (same as []).
   */
  captures?: CaptureObservation[];
  /** (PHASE11) Enemy soldiers/structures lost inside the window, whatever caused it ([D53]). */
  enemyLosses?: EnemyLossObservation[];
  /** (PHASE11) Capture points that stopped being ours inside the window ([D45], [Q25]). */
  pointLosses?: PointLossObservation[];
}

/** (PHASE11) The world-level fields of an observation (what capture and loss folds read). */
export type WorldObservation = Pick<
  AttemptObservation,
  'attempt' | 'fromTick' | 'toTick' | 'captures' | 'enemyLosses' | 'pointLosses'
>;

/** (PHASE11) What kind of enemy loss earns a bounty ([D53]). */
export type EnemyLossKind = 'soldier' | 'turret' | 'vehicle' | 'mine';

/** (PHASE11) An enemy soldier died, or an enemy structure was destroyed, at `tick`. */
export interface EnemyLossObservation {
  refId: string;
  kind: EnemyLossKind;
  /** Enemy soldiers: their role (bounties may differ by role). */
  roleId?: RoleId;
  tick: Tick;
}

/** (PHASE11) A capture point went from ours back to neutral (enemy soldiers retook it). */
export interface PointLossObservation {
  pointId: string;
  tick: Tick;
}

/** (PHASE11) World-level loss truth, folded like `CaptureTruth`. */
export interface LossTruth {
  enemies: (EnemyLossObservation & { observedInAttempt: number })[];
  points: (PointLossObservation & { observedInAttempt: number })[];
}

/** (05-a) A capture point reached `stage` at `tick`; `by` = the soldiers in the circle then. */
export interface CaptureObservation {
  pointId: string;
  stage: 'neutral' | 'ours';
  tick: Tick;
  by: SoldierId[];
}

// ---------- Truth (owned by 03-b, stored by 03-c) ----------

/**
 * (05-a) World-level capture truth: when each capture point reached each stage in the latest
 * truth, folded with the same window rules as lanes ([D2], [D3], [D9]). At most one entry per
 * (pointId, stage); sorted by tick, then pointId.
 */
export interface CaptureTruth extends CaptureObservation {
  observedInAttempt: number;
}

/** (05-a) A capture point's 'ours' tick changed in a fold (null = not captured). */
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
  /** O: alive at end of recording, resumable. (PHASE12-d) `hp`: share of max HP left. */
  | { kind: 'open'; tick: Tick; hp?: number }
  | { kind: 'interrupted'; tick: Tick } // !  not resumable [D24]
  | { kind: 'neverSpawned' } // whole lane greyed [D26]
  | { kind: 'unresolved' } // scrubber hasn't caught up [D23]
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

// ---------- Spawn options (derived by 03-b) ----------

export type SpawnOption =
  | {
      kind: 'new';
      spawnPointId: SpawnPointId;
      entryTick: Tick;
      /** (PHASE25) The arrival ticket at `entryTick` (for infantry unless picked per role). */
      arrival?: ArrivalTicket;
    }
  | { kind: 'resume'; soldierId: SoldierId; resumeTick: Tick; leadInFromTick: Tick };

// ---------- Persisted mission (owned by 03-c) ----------

export interface InProgressLife {
  soldierId: SoldierId;
  mode: 'new' | 'resume';
  attempt: number;
  attemptFromTick: Tick;
  segmentSoFar: RecordingSegment; // endReason 'suspended'
  /** (PHASE04, additive) Spawn point of a 'new' life: its record doesn't exist yet. */
  spawnPointId?: SpawnPointId;
  /** (07-c, additive) Role of a 'new' life ([D36]). Absent = rifleman. */
  roleId?: RoleId;
  /** (PHASE25, additive) A 'new' life's arrival ticket. */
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
  /** (05-a) Capture truth; absent in older saves and on maps without capture points (= []). */
  captureTruth?: CaptureTruth[];
  /** (PHASE11) Enemy losses and lost points; absent in older saves (= nothing known yet). */
  lossTruth?: LossTruth;
  /**
   * (PHASE18) The map's revision (`MapDef.rev`) when this mission began; absent = 0. A save from
   * another revision is dropped: its recordings were made on a different layout.
   */
  mapRev?: number;
}

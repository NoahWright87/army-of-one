import type { TravellingSound } from './ai/senses';
import type { HeatMaps } from './ai/field';
import type { RocketEntity } from './entities/rocket';
import type { BulletEntity } from './combat/shots';
import type { Tuning } from '../content/tuning';
import type { IdCounters } from './core/ids';
import type { Tick } from './core/time';
import type { BoatState } from './entities/boat';
import type { BridgeEntity } from './entities/bridge';
import type { CapturePointEntity } from './entities/capture-point';
import type { GateEntity } from './entities/gate';
import type { GrenadeEntity } from './entities/grenade';
import type { MineEntity } from './entities/mine';
import type { BuiltCover } from './entities/sandbags';
import type { Flare } from './world/flare';
import type { ObjectiveEntity } from './entities/objective';
import type { SoldierState } from './entities/soldier';
import type { VehicleEntity } from './entities/traffic';
import type { TurretEntity } from './entities/turret';
import type { SimEvent } from './events';
import type { EventLog } from './event-log';
import type { MapDef, Rect } from './world/map';
import type { NavGrid } from './world/nav';
import type { CoverPiece } from './world/cover';
import type { SmokeCloud } from './world/concealment';
import type { FireState } from './world/fire-state';
import type { FireGlob } from './entities/fire-glob';
import type { LitDrum } from './entities/drum';

/**
 * Everything that changes during a battle, as plain structured-clone-safe data. Snapshots are
 * just clones of this. Static context (map, tuning, derived caches) lives on `World`, outside it.
 *
 * Entity arrays for map-defined entities (turrets, mines, gates, bridges, objectives) are in the
 * same order as their defs on the MapDef: `state.turrets[i]` belongs to `map.turrets[i]`.
 * Soldiers and vehicles are kept sorted by id (allocation order).
 */
export interface WorldState {
  tick: Tick;
  ids: IdCounters;
  soldiers: SoldierState[];
  turrets: TurretEntity[];
  mines: MineEntity[];
  vehicles: VehicleEntity[];
  gates: GateEntity[];
  bridges: BridgeEntity[];
  objectives: ObjectiveEntity[];
  /**
   * (07-d) Per traffic lane: cars out on the hidden return loop, waiting to re-enter ([D48]).
   * Optional for snapshots from before 07-d.
   */
  trafficPool?: number[];
  /** (07-c) Grenades in flight, sorted by id. Optional for snapshots from before 07-c. */
  grenades?: GrenadeEntity[];
  /** (PHASE12-b) Damage taken so far by cover pieces, by id (breakable cover, [Q40]). */
  coverHp?: Record<string, number>;
  /** (PHASE12-b) Destroyed cover piece ids, sorted. Absent/empty = all standing. */
  coverDestroyed?: string[];
  /** (PHASE24, [D183]) Sandbags built by Engineers, in build order. Optional. */
  built?: BuiltCover[];
  /** (PHASE12-a) Rockets in flight, sorted by id. Optional for older snapshots. */
  rockets?: RocketEntity[];
  /** (PHASE17) Bullets in flight ([D145]), in firing order (ids rise). Optional. */
  bullets?: BulletEntity[];
  smoke?: SmokeCloud[];
  /** ([D305]) Noises still on their way to those who will hear them. Optional. */
  sounds?: TravellingSound[];
  /** ([D295]) Gunboats that have come, in the order they did. Optional for older snapshots. */
  boats?: BoatState[];
  /** ([D294]) Alarm flares fired, in order, burnt out ones too. Optional for older snapshots. */
  flares?: Flare[];
  /** (PHASE26) What's on fire, and the bush already burnt away. Optional. */
  fire?: FireState;
  /** (PHASE26) Burning fuel in the air, in the order it was thrown. Optional. */
  fireGlobs?: FireGlob[];
  /** (PHASE26, [D226]) Oil drums about to go up, in the order they were set off. Optional. */
  drums?: LitDrum[];
  /** (05-a) Parallel to `map.capturePoints`. */
  capturePoints: CapturePointEntity[];
  /** (PHASE18) Ids of map triggers that have fired, sorted. Optional for older snapshots. */
  triggered?: string[];
  /** (PHASE18) A delayed trigger's condition was first met at this tick, by trigger id. */
  triggerMet?: Record<string, number>;
  /** ([D296]) The enemy gave up at this tick and is leaving the map. */
  retreatSince?: Tick;
  /** (2026-12, [D202]) Each team's heat map (`src/sim/ai/field.ts`). Optional. */
  heat?: HeatMaps;
  /** Events emitted during the most recent tick. */
  events: SimEvent[];
  /** Events emitted between ticks (e.g. spawns); they open the next tick's `events`. */
  queuedEvents: SimEvent[];
  /** Set when every objective is done: targets destroyed, flag points ours ([D17]). */
  missionComplete: { tick: Tick; by?: string } | null;
}

export interface World {
  readonly map: MapDef;
  readonly tuning: Tuning;
  /** Static geometry that blocks movement (walls + water). Derived, cached. */
  readonly solids: readonly Rect[];
  /** (07-c) Partial cover with its numbers resolved from the tuning ([D32]). Derived, cached. */
  readonly cover: readonly CoverPiece[];
  /** Walkability grid for pathfinding. Derived from map + state; synced lazily. */
  readonly nav: NavGrid;
  readonly vehicleNav?: NavGrid;
  /** Ring buffer of recent events across ticks. A log, not part of the sim's state. */
  readonly eventLog: EventLog;
  /** True while `step` runs; events emitted outside a step are queued for the next tick. */
  stepping: boolean;
  state: WorldState;
}

/** Records an event for the current tick (or queues it for the next one, between steps). */
export function emit(world: World, event: SimEvent): void {
  if (world.stepping) world.state.events.push(event);
  else world.state.queuedEvents.push(event);
}

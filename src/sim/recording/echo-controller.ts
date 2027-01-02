/**
 * Drives recorded soldiers ("echoes") through their schedules.
 *
 * Per tick, inside `step` at the point where live soldiers move (`StepHooks.moveUncontrolled`):
 * - not spawned yet: nothing (spawning happens between steps, see `spawnDue`);
 * - past the last recorded tick, alive: turns **static** (non-interactive, frozen) → an O;
 * - **on schedule**: if the scheduled pose is within `snapDistance` and the straight move there is
 *   unobstructed, the echo is moved exactly onto it and is kinematic (pushes, isn't pushed);
 * - **off schedule** otherwise: pathfinds toward its pose `lookaheadSeconds` ahead and walks there
 *   so it arrives on time, never early: min(remaining / ticksLeft, speed × catchUpFactor). It is
 *   pushable meanwhile, and snaps back onto the schedule as soon as the snap test passes;
 * - **interrupted** if it stays more than `lateToleranceSeconds` late (or has no path in time) for
 *   `lateGraceSeconds`: frozen in place for the rest of the attempt, still killable.
 * Recorded actions replay in the action phase (`StepHooks.actUncontrolled`) if the echo is within
 * `actionTolerance` of the recorded origin: shots fire from the echo's current position at the
 * recorded angle, interacts use the recorded target if it's in reach. Damage and death are never
 * replayed: the sim decides those.
 *
 * Controller state (`EchoControllerState`) is plain data and goes into world snapshots.
 */
import { goingOver, replayClimb } from '../world/cover-climb';
import { hasLightCannon, launcherStats } from '../../content/gun-stats';
import type { Tuning } from '../../content/tuning';
import type {
  ArrivalTicket,
  SoldierId,
  SoldierRecord,
  Waypoint,
  RoleId,
} from '../../contracts/mission';
import {
  fireGun,
  countEchoRound,
  gunCooldownTicks,
  gunOf,
  reloadScale,
  type GunKind,
} from '../combat/guns';
import { startGearCooldown } from '../combat/weapons';
import { roleDef } from '../../content/roles';
import { fireMounted, getOff, mountOf, placedGun } from '../entities/mounted-gun';
import { throwGrenade } from '../entities/grenade';
import { buildSandbags } from '../entities/sandbags';
import { launchRocket } from '../entities/rocket';
import { sprayFlame } from '../combat/flame';
import { compareIds } from '../core/ids';
import { DT, secondsToTicks, type Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import { interact, isLeverOn } from '../entities/lever';
import {
  driveOf,
  soldierSpeed,
  vehicleSolidsOf,
  wallRadiusOf,
  type SoldierState,
} from '../entities/soldier';
import { emit, type World } from '../state';
import { getSoldier, soldierIndex, spawnSoldier, type StepHooks } from '../sim';
import { recordedLadderStep } from '../world/ladder';
import { moveCircle } from '../world/collision';
import type { Rect } from '../world/map';
import { findPath, pathLength } from '../world/nav';
import { isSpawnPointOpen } from '../world/spawn-points';
import { simPerf } from '../perf';
import { buildSchedule, poseAt, type Schedule } from './schedule';

export type EchoMode =
  /** Not spawned yet. */
  | 'pending'
  /** Snapped to its schedule (kinematic). */
  | 'following'
  /** Pathfinding back toward its schedule (pushable). */
  | 'offSchedule'
  /** Reached the end of its recording alive: an O. */
  | 'static'
  /** Couldn't follow its schedule; frozen for the rest of the attempt. */
  | 'interrupted'
  | 'dead'
  /** Its spawn point wasn't ours at its spawn tick. */
  | 'neverSpawned'
  /** Not driven: the player controls this soldier now (after a resume lead-in). */
  | 'external';

export type InterruptReason = 'late' | 'noPath';

export interface EchoState {
  id: SoldierId;
  mode: EchoMode;
  /** Off schedule: the rest of the planned path (next point first). */
  path: { x: number; y: number }[] | null;
  /** Tick the path's end is scheduled for. */
  pathGoalTick: Tick;
  /** Tick the path was planned. */
  planTick: Tick;
  /** First tick of the current run of "too late" ticks. */
  lateSince: Tick | null;
  /** static: last recorded tick; interrupted: freeze tick; dead: death tick. */
  fateTick: Tick | null;
  /** interrupted: InterruptReason; neverSpawned: why. */
  reason: string | null;
}

export interface EchoControllerState {
  /** Id-sorted. */
  echoes: EchoState[];
}

/** An echo still to arrive, for drawing its run-in or ride. */
export interface PendingEchoArrival {
  id: SoldierId;
  spawnPointId: string;
  spawnTick: Tick;
  roleId?: RoleId;
  arrival?: ArrivalTicket;
  /** Where its recording starts (its arrival spot), with `arrival`. */
  position?: { x: number; y: number };
}

/** A lane transition the attempt runner turns into a timeline marker. */
export interface EchoTransition {
  id: SoldierId;
  tick: Tick;
  kind: 'static' | 'interrupted' | 'neverSpawned';
  reason?: string;
}

const freshState = (id: SoldierId, mode: EchoMode): EchoState => ({
  id,
  mode,
  path: null,
  pathGoalTick: 0,
  planTick: 0,
  lateSince: null,
  fateTick: null,
  reason: null,
});

export class EchoController {
  readonly schedules: ReadonlyMap<SoldierId, Schedule>;
  state: EchoControllerState;
  /** Transitions since the last `drainTransitions` (not part of the state). */
  private transitions: EchoTransition[] = [];
  private readonly tuning: Tuning;
  private readonly byId = new Map<SoldierId, EchoState>();
  readonly hooks: StepHooks;

  /**
   * @param restored Controller state from a snapshot taken at the world's current tick. Records
   *   without restored state are derived from the world: present soldiers follow their schedule
   *   (e.g. the snapshot's live soldier), absent ones are pending or never spawned.
   */
  constructor(world: World, records: readonly SoldierRecord[], restored?: EchoControllerState) {
    this.tuning = world.tuning;
    const schedules = new Map<SoldierId, Schedule>();
    for (const r of [...records].sort((a, b) => compareIds(a.id, b.id))) {
      schedules.set(r.id, buildSchedule(r));
    }
    this.schedules = schedules;
    const restoredById = new Map((restored?.echoes ?? []).map((e) => [e.id, e]));
    const tick = world.state.tick;
    const echoes: EchoState[] = [];
    for (const [id, sched] of schedules) {
      const soldier = getSoldier(world, id);
      const prev = restoredById.get(id);
      let st: EchoState;
      if (prev && prev.mode !== 'external' && prev.mode !== 'pending') {
        st = structuredClone(prev);
      } else if (soldier) {
        st = freshState(id, soldier.alive ? 'following' : 'dead');
        if (!soldier.alive) st.fateTick = soldier.deathTick;
      } else if (sched.spawnTick >= tick) {
        st = freshState(id, 'pending');
      } else {
        st = freshState(id, 'neverSpawned');
        st.reason = 'notSpawned';
      }
      echoes.push(st);
      if (soldier) applyFlags(soldier, st.mode);
    }
    this.state = { echoes };
    for (const e of echoes) this.byId.set(e.id, e);
    this.hooks = {
      moveUncontrolled: (w, solids) => this.move(w, solids),
      actUncontrolled: (w, s) => this.act(w, s),
    };
  }

  echo(id: SoldierId): EchoState | undefined {
    return this.byId.get(id);
  }

  schedule(id: SoldierId): Schedule | undefined {
    return this.schedules.get(id);
  }

  drainTransitions(): EchoTransition[] {
    const out = this.transitions;
    this.transitions = [];
    return out;
  }

  /** Deep copy of the controller state, for snapshots. */
  snapshot(): EchoControllerState {
    return structuredClone(this.state);
  }

  /** Stops driving a soldier (a resumed soldier's lead-in ends and the player takes over). */
  release(id: SoldierId): void {
    const e = this.byId.get(id);
    if (!e) return;
    e.mode = 'external';
    e.path = null;
    e.lateSince = null;
  }

  /**
   * Between steps: spawns every pending echo whose spawn tick is now, at its recorded pose, if
   * its spawn point is open; otherwise it never spawns. Returns the spawned ids.
   */
  spawnDue(world: World): SoldierId[] {
    const tick = world.state.tick;
    const out: SoldierId[] = [];
    for (const e of this.state.echoes) {
      if (e.mode !== 'pending') continue;
      const sched = this.schedules.get(e.id)!;
      if (sched.spawnTick > tick) continue;
      if (sched.spawnTick < tick || !isSpawnPointOpen(world, sched.spawnPointId, tick)) {
        e.mode = 'neverSpawned';
        e.reason = sched.spawnTick < tick ? 'notSpawned' : 'spawnPointLost';
        this.transitions.push({ id: e.id, tick, kind: 'neverSpawned', reason: e.reason });
        continue;
      }
      const pose = sched.waypoints[0]!;
      spawnSoldier(world, sched.spawnPointId, {
        id: e.id,
        ordinal: sched.ordinal,
        ...(sched.roleId ? { roleId: sched.roleId } : {}),
        position: { x: pose.x, y: pose.y },
        facing: pose.facing,
        controllable: false,
        kinematic: true,
      });
      e.mode = 'following';
      out.push(e.id);
    }
    return out;
  }

  /**
   * Echoes not spawned yet: where and when they will. Read-only, for the renderer's
   * run-ins.
   */
  pendingArrivals(): PendingEchoArrival[] {
    const out: PendingEchoArrival[] = [];
    for (const e of this.state.echoes) {
      if (e.mode !== 'pending') continue;
      const s = this.schedules.get(e.id)!;
      const w = s.waypoints[0]!;
      out.push({
        id: e.id,
        spawnPointId: s.spawnPointId,
        spawnTick: s.spawnTick,
        ...(s.roleId ? { roleId: s.roleId } : {}),
        ...(s.arrival ? { arrival: s.arrival, position: { x: w.x, y: w.y } } : {}),
      });
    }
    return out;
  }

  /**
   * Every truck and boat ride the recorded soldiers came on (and vehicles
   * that drove in on a ride of their own), whether or not they've arrived yet: a ride waits
   * after its last passenger and then leaves.
   */
  rides(): { spawnPointId: string; ride: number; rideTick: Tick; vehicleRoleId?: RoleId }[] {
    const seen = new Map<
      string,
      { spawnPointId: string; ride: number; rideTick: Tick; vehicleRoleId?: RoleId }
    >();
    for (const s of this.schedules.values()) {
      const t = s.arrival;
      if (t?.ride === undefined) continue;
      const key = `${s.spawnPointId}:${t.ride}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        spawnPointId: s.spawnPointId,
        ride: t.ride,
        rideTick: t.rideTick ?? s.spawnTick,
        ...(t.seat === undefined && s.roleId ? { vehicleRoleId: s.roleId } : {}),
      });
    }
    return [...seen.values()];
  }

  /** After a step: echoes the world killed become dead. */
  syncDeaths(world: World): void {
    const find = soldierLookup(world);
    for (const e of this.state.echoes) {
      if (e.mode === 'pending' || e.mode === 'neverSpawned' || e.mode === 'dead') continue;
      const s = find(e.id);
      if (s && !s.alive) {
        e.mode = 'dead';
        e.fateTick = s.deathTick;
        e.path = null;
      }
    }
  }

  /**
   * Between steps: an echo that has played its last recorded tick alive turns static now, so it's
   * out of play from the next tick on. Its fate tick is that last recorded tick.
   */
  finishEnded(world: World): void {
    const t = world.state.tick;
    let find: ((id: SoldierId) => SoldierState | undefined) | null = null;
    for (const e of this.state.echoes) {
      if (e.mode !== 'following' && e.mode !== 'offSchedule') continue;
      const sched = this.schedules.get(e.id)!;
      if (t < sched.endTick) continue;
      find ??= soldierLookup(world);
      const s = find(e.id);
      if (s?.alive) this.becomeStatic(e, s, sched.endTick);
    }
  }

  // ---------- movement ----------

  private move(world: World, infantrySolids: readonly Rect[]): void {
    const vehicleSolids = vehicleSolidsOf(world.map, infantrySolids);
    const t = world.state.tick;
    const find = soldierLookup(world);
    for (const e of this.state.echoes) {
      if (e.mode !== 'following' && e.mode !== 'offSchedule') continue;
      const s = find(e.id);
      if (!s || !s.alive) continue;
      const sched = this.schedules.get(e.id)!;
      if (t > sched.endTick) {
        this.becomeStatic(e, s, sched.endTick);
        continue;
      }
      const solids = s.drive ? vehicleSolids : infantrySolids;
      const target = poseAt(sched, t);
      const previous = world.map.ladders?.length && !s.drive ? poseAt(sched, t - 1) : undefined;
      const ladderStep =
        previous &&
        world.map.ladders &&
        recordedLadderStep(
          world.map.ladders,
          previous,
          target,
          s,
          soldierSpeed(this.tuning, s.roleId) * DT,
          wallRadiusOf(this.tuning, s),
          solids,
          this.tuning,
        );
      const previousClimb = s.ladderClimb;
      delete s.ladderClimb;
      if (ladderStep) {
        if (ladderStep.climb) {
          s.ladderClimb =
            previous && previous.x === target.x && previous.y === target.y
              ? (previousClimb ?? ladderStep.climb)
              : ladderStep.climb;
        }
        s.x = target.x;
        s.y = target.y;
        s.facing = target.facing;
      }
      // Over cover, or round a gun to its crew's place, as recorded: it isn't in his way.
      const climb = sched.actionsByTick.get(t)?.find((a) => a.kind === 'climb');
      const last = poseAt(sched, t - 1);
      if (climb && !goingOver(s) && distance(s, last) <= this.tuning.echo.snapDistance) {
        const { x, y, toX, toY, id } = climb;
        s.coverClimb = { id, from: { x, y }, to: { x: toX, y: toY }, pushed: 0, over: 0 };
      }
      const over = goingOver(s);
      if (over) replayClimb(s, this.tuning);
      if (ladderStep || this.trySnap(s, target, over || s.mount ? [] : solids)) {
        if (e.mode !== 'following') {
          e.mode = 'following';
          e.path = null;
        }
        e.lateSince = null;
        s.kinematic = true;
        continue;
      }
      if (e.mode === 'following') {
        e.mode = 'offSchedule';
        e.path = null;
        s.kinematic = false;
      }
      this.followPath(world, e, s, sched, target, solids);
    }
  }

  /** Moves the echo exactly onto its scheduled pose if that's a short, unobstructed move. */
  private trySnap(s: SoldierState, target: Waypoint, solids: readonly Rect[]): boolean {
    const et = this.tuning.echo;
    const dx = target.x - s.x;
    const dy = target.y - s.y;
    if (dx !== 0 || dy !== 0) {
      const d = Math.hypot(dx, dy);
      if (d > this.snapLimit(s)) return false;
      const res = moveCircle(s, { x: dx, y: dy }, wallRadiusOf(this.tuning, s), solids);
      if (Math.hypot(res.x - target.x, res.y - target.y) > et.blockEpsilon) return false;
    }
    s.x = target.x;
    s.y = target.y;
    s.facing = target.facing;
    return true;
  }

  /**
   * How far one recorded tick can move a soldier: its fastest step (sprint, or a
   * vehicle's top speed) plus the most a crowd can shove it. A recording that moved that far in
   * a tick is still on schedule; a smaller limit knocked sprinting or jostled echoes off their
   * recording, so their shots were skipped and replays disagreed with what played.
   */
  private snapLimit(s: SoldierState): number {
    const t = this.tuning;
    const step =
      Math.max(t.soldier.speed * t.soldier.sprintMultiplier, driveOf(t, s.roleId)?.maxSpeed ?? 0) *
      DT;
    return Math.max(t.echo.snapDistance, step + t.separation.maxPushPerTick + 0.5);
  }

  private followPath(
    world: World,
    e: EchoState,
    s: SoldierState,
    sched: Schedule,
    target: Waypoint,
    solids: readonly Rect[],
  ): void {
    const t = world.state.tick;
    const et = this.tuning.echo;
    // Recordings may sprint: catch up at up to sprint speed.
    // A vehicle's top speed may be higher still.
    const maxStep =
      Math.max(
        this.tuning.soldier.speed * this.tuning.soldier.sprintMultiplier,
        driveOf(this.tuning, s.roleId)?.maxSpeed ?? 0,
      ) *
      DT *
      et.catchUpFactor;
    const lateTolerance = secondsToTicks(et.lateToleranceSeconds);
    s.facing = target.facing;

    if (
      !e.path ||
      t >= e.pathGoalTick ||
      t - e.planTick >= Math.max(1, secondsToTicks(et.replanSeconds))
    ) {
      const goalTick = Math.min(
        t + Math.max(1, secondsToTicks(et.lookaheadSeconds)),
        sched.endTick,
      );
      const goal = poseAt(sched, goalTick);
      // Bounded search: a path we couldn't walk in time (plus tolerance) is as good as none.
      const budget = (goalTick - t + 1 + lateTolerance) * maxStep;
      const path = findPath(world, s, goal, { maxLength: budget, vehicle: !!s.drive });
      e.path = path ? path.slice(1).map((p) => ({ x: p.x, y: p.y })) : null;
      e.pathGoalTick = goalTick;
      e.planTick = t;
    }

    if (!e.path) {
      this.markLate(e, s, t, 'noPath');
      return;
    }

    const ticksLeft = Math.max(1, e.pathGoalTick - t + 1);
    const remaining = e.path.length > 0 ? distance(s, e.path[0]!) + pathLength(e.path) : 0;
    const lagTicks = Math.ceil(remaining / maxStep) - ticksLeft;
    if (lagTicks > lateTolerance) {
      if (this.markLate(e, s, t, 'late')) return;
    } else {
      e.lateSince = null;
    }

    // Arrive on time, never early.
    let left = Math.min(remaining / ticksLeft, maxStep);
    let pos: Vec2 = { x: s.x, y: s.y };
    while (left > 0 && e.path.length > 0) {
      const next = e.path[0]!;
      const d = distance(pos, next);
      if (d <= left) {
        pos = next;
        left -= d;
        e.path.shift();
      } else {
        pos = {
          x: pos.x + ((next.x - pos.x) / d) * left,
          y: pos.y + ((next.y - pos.y) / d) * left,
        };
        left = 0;
      }
    }
    const res = moveCircle(
      s,
      { x: pos.x - s.x, y: pos.y - s.y },
      wallRadiusOf(this.tuning, s),
      solids,
    );
    s.x = res.x;
    s.y = res.y;
  }

  /** Counts a late tick; interrupts once the grace runs out. Returns true if interrupted. */
  private markLate(e: EchoState, s: SoldierState, t: Tick, reason: InterruptReason): boolean {
    e.lateSince ??= t;
    if (t - e.lateSince < secondsToTicks(this.tuning.echo.lateGraceSeconds)) return false;
    e.mode = 'interrupted';
    e.fateTick = t;
    e.reason = reason;
    e.path = null;
    applyFlags(s, 'interrupted');
    this.transitions.push({ id: e.id, tick: t, kind: 'interrupted', reason });
    return true;
  }

  private becomeStatic(e: EchoState, s: SoldierState, endTick: Tick): void {
    e.mode = 'static';
    e.fateTick = endTick;
    e.path = null;
    e.lateSince = null;
    applyFlags(s, 'static');
    this.transitions.push({ id: e.id, tick: endTick, kind: 'static' });
  }

  // ---------- actions ----------

  private act(world: World, s: SoldierState): void {
    const e = this.byId.get(s.id);
    if (!e || (e.mode !== 'following' && e.mode !== 'offSchedule')) return;
    const t = world.state.tick;
    const actions = this.schedules.get(s.id)!.actionsByTick.get(t);
    if (!actions) return;
    const tol = this.tuning.echo.actionTolerance;
    let pellet = 0;
    for (const a of actions) {
      // A stance isn't placed: the echo just takes it up or stands.
      if (a.kind === 'stance') {
        if (a.stance) {
          s.stance = a.stance;
          s.settled = a.stance;
        } else {
          delete s.stance;
          delete s.settled;
        }
        continue;
      }
      if (a.kind === 'climb') continue; // it moved him already
      if (a.kind === 'emote') {
        emit(world, { kind: 'emote', tick: t, by: s.id, emote: a.emote });
        continue;
      }
      // Letting go of a gun, if he ever got hold of it.
      if (a.kind === 'interact' && a.on === false && placedGun(world, a.targetId)) {
        if (s.mount !== undefined) getOff(world, s);
        continue;
      }
      const shooting = a.kind === 'shot' || a.kind === 'throw';
      const mount = shooting ? a.mount : undefined;
      // A gun's shots start at the gun, not at him.
      const from = mount === undefined ? a : (placedGun(world, mount)?.def.position ?? a);
      const d = Math.hypot(s.x - from.x, s.y - from.y);
      if (shooting && mount !== s.mount) {
        // Somebody else has the gun, or it's a wreck: he stands there with nothing to fire.
        emit(world, { kind: 'echoDivergence', tick: t, id: s.id, action: a.kind, distance: d });
        continue;
      }
      if (shooting && mount !== undefined) {
        const far = a.kind === 'throw' ? a.distance : 0;
        fireMounted(world, s, mountOf(world, s)!, a.angle, far);
        continue;
      }
      if (d > tol) {
        emit(world, { kind: 'echoDivergence', tick: t, id: s.id, action: a.kind, distance: d });
        continue;
      }
      // A vehicle's turret points where it fired.
      if (a.kind === 'shot' && s.drive) s.drive.turret = a.angle;
      if (a.kind === 'shot' && (a.gun === 'rocket' || a.gun === 'shell')) {
        // The same rocket launch; or tank shell.
        const own = hasLightCannon(s.roleId) ? 'light' : undefined;
        launchRocket(world, s.id, s, a.angle, 'player', a.gun, own);
        const cd = launcherStats(this.tuning, a.gun, s.roleId);
        s.nextFireTick =
          t + Math.max(1, secondsToTicks(cd.cooldownSeconds * reloadScale(this.tuning, s.roleId)));
      } else if (a.kind === 'shot' && a.gun === 'flame') {
        // The same burst of flame from where the echo is now.
        sprayFlame(world, s, a.angle);
        s.nextFireTick = t + Math.max(1, secondsToTicks(this.tuning.flame.cooldownSeconds));
      } else if (a.kind === 'shot') {
        // The echo's own gun (rifle or MG), at the recorded (already spread) angle.
        // Or the recorded weapon: a Sniper's pistol or rifle, a shotgun pellet.
        const gun: GunKind =
          (a.gun !== 'rocket' && a.gun !== 'shell' && a.gun !== 'flame' ? a.gun : undefined) ??
          gunOf(s, this.tuning) ??
          'rifle';
        fireGun(
          world,
          s.id,
          s,
          a.angle,
          gun,
          'player',
          gun === 'shotgun' ? pellet++ : undefined,
          s,
        );
        countEchoRound(world, s, gun);
        s.nextFireTick = t + gunCooldownTicks(this.tuning, gun, s.roleId);
      } else if (a.kind === 'build') {
        // The same wall from where the echo is now; blocked = diverged.
        if (!buildSandbags(world, s, a.angle))
          emit(world, { kind: 'echoDivergence', tick: t, id: s.id, action: a.kind, distance: d });
      } else if (a.kind === 'throw') {
        // Same throw from where the echo is now.
        const kind = a.mortar ? 'mortar' : a.molotov ? 'molotov' : 'grenade';
        throwGrenade(world, s.id, s, a.angle, a.distance, kind);
        if (!a.mortar && roleDef(s.roleId).weapon !== kind) {
          // Thrown gear has its own cooldown; the gun stays ready.
          startGearCooldown(world, s, kind === 'molotov' ? 'molotov' : 'frag');
        } else {
          const cd = this.tuning[kind];
          s.nextFireTick =
            t +
            Math.max(1, secondsToTicks(cd.cooldownSeconds * reloadScale(this.tuning, s.roleId)));
        }
      } else if (
        this.tuning.echo.replayInteract === 'restoreState' &&
        a.on !== undefined &&
        leverIsOn(world, a.targetId) === a.on
      ) {
        // Already in the state the original press produced: nothing to do.
      } else if (interact(world, s, a.targetId) === null) {
        emit(world, { kind: 'echoDivergence', tick: t, id: s.id, action: a.kind, distance: d });
      }
    }
  }
}

/**
 * Id → soldier lookup for a loop over many echoes: a map built once (O(n)) instead of a
 * linear `getSoldier` per echo (O(n²)). Same answers either way.
 */
function soldierLookup(world: World): (id: SoldierId) => SoldierState | undefined {
  if (!simPerf.soldierIndex) return (id) => world.state.soldiers.find((s) => s.id === id);
  const byId = soldierIndex(world.state.soldiers);
  return (id) => byId.get(id);
}

/** Sets a soldier's sim flags for an echo mode. */
export function applyFlags(s: SoldierState, mode: EchoMode): void {
  s.controllable = false;
  s.minHp = 0;
  delete s.viewRole;
  switch (mode) {
    case 'following':
      s.interactive = true;
      s.kinematic = true;
      break;
    case 'offSchedule':
      s.interactive = true;
      s.kinematic = false;
      break;
    case 'static':
      s.interactive = false;
      s.kinematic = true;
      break;
    case 'interrupted':
      // Frozen in place but still in the world: killable, collides, targeted.
      s.interactive = true;
      s.kinematic = true;
      s.viewRole = 'interrupted';
      break;
    default:
      break;
  }
}

function leverIsOn(world: World, leverId: string): boolean | undefined {
  const def = world.map.levers?.find((l) => l.id === leverId);
  return def ? isLeverOn(world, def) : undefined;
}

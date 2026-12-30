/**
 * (07-d) Enemy soldier AI ([D44]–[D47]). An AI soldier is an ordinary soldier on the enemy team
 * whose `SoldierInput` comes from this brain instead of a player: it moves, aims, recoils, mounts
 * and throws through exactly the same code as ours. Pure and deterministic (it runs inside the
 * sim: same history, same behaviour), and never recorded: it's re-simulated every attempt.
 *
 * Per soldier, three layers:
 * 1. Perception (each decision): our soldiers it can see (sight range, cover cuts sight [D33],
 *    walls block), the last place it saw a target (shared with its squad), its danger (visible
 *    threat vs its side's nearby threat), whether it was just hurt, grenades nearby.
 * 2. Decision (every `ai.thinkSeconds`, staggered): utility scores for evade / retreat / cover /
 *    engage / approach / hold, weighted by the role's `AiProfile`; the current behaviour gets a
 *    bonus while committed.
 * 3. Execution (every tick): the behaviour becomes an input (path following, aim with a small
 *    error, fire in bursts while its spread at the target is tight enough, Grenadier wind-up).
 *
 * Dormancy: a soldier sleeps until one of ours comes within `ai.wakeRadius` and sleeps again (at
 * its post) once none is within `ai.sleepRadius`. A stand-in for "off camera" that is part of
 * the sim, so background resolves (which have no camera) agree with what you saw.
 *
 * (PHASE13) Rally points ([Q54]): a squad with `rally` points roams between them when idle, even
 * asleep (cheaply, without looking for targets), so a base is alive before you get there. Each
 * role loiters, then scores every point (distance, our soldiers near it, its side under attack
 * there, crowding, cover, rear, a little randomness) and walks to the best; to help, it sprints.
 * On arrival it takes a spot near the point: spaced from others, behind cover from the front.
 * Retreats go to the best point too, and depend on position as well as health.
 */
import { hasTerrain, heightShare, withHeight } from '../world/elevation';
import { wayOut } from '../world/retreat';
import { vehicleOf } from '../../content/loadouts';
import { gunStats, isGun, launcherStats, shellStats } from '../../content/gun-stats';
import { CAMPAIGN_AUTOPILOT, type AiTactics, type Tuning } from '../../content/tuning';
import { roofAt, weatherSight } from '../world/atmosphere';
import { baseRole, hasGear, roleDef, type AiProfile, type RoamProfile } from '../../content/roles';
import type { RoleId } from '../../contracts/mission';
import { hash01 } from '../core/hash';
import { compareIds } from '../core/ids';
import { DT, secondsToTicks, type Tick } from '../core/time';
import { bodyOf, headOf } from '../entities/head';
import { distance, distanceSq, leadPoint, wrapAngle, type Vec2 } from '../core/vec';
import { hasLineOfSight } from '../combat/shots';
import { attackKind, currentSpread, gunOf, mortarBand } from '../combat/guns';
import type { ThrownGear } from '../combat/weapons';
import { damageShare, WORTH_SHOOTING } from '../combat/armor';
import {
  aimWithinVehicleArc,
  IDLE_INPUT,
  driveOf,
  isEligible,
  isOurEligible,
  fullHp,
  teamOf,
  type SoldierInput,
  type SoldierState,
  sightShare,
} from '../entities/soldier';
import type { World } from '../state';
import { coverCrossings, coverGrid, seesThroughCover, standingCover } from '../world/cover';
import { wallGrid } from '../world/rect-grid';
import { fireNear, heatAt } from '../world/fire';
import { concealmentAimError, perceivedVisibility, trenchAt } from '../world/concealment';
import { rectContains, type SquadDef } from '../world/map';
import { lookAngle, sightZone } from '../world/vision';
import { footingOf, groundCost } from '../world/ground';
import { findPath, isWalkable } from '../world/nav';
import type { SimEvent } from '../events';
import { soldierIndex } from '../soldier-index';
import { stepFlareGun, type FlareGun } from './flare-gun';
import { heatNow, carrySounds, listen, noteSeen, type HeatState } from './senses';
import {
  bestSpot,
  cellIndex,
  courageOf,
  dangerAt as fieldDanger,
  dangerNear,
  fieldOf,
  enablePilotField,
  idleSpot,
  investigateSpot,
  noteFoe,
  sideTuningFor,
  stepField,
  teamThreat,
} from './field';
import type { GrenadeEntity } from '../entities/grenade';
import {
  coverHop,
  fanOut,
  flankPoint,
  lobClear,
  mineDanger,
  ownThreatNear,
  retreatAway,
  shieldLee,
  spacingPush,
  tendSpot,
  threatNear,
} from './tactics';
import { gearFor, worthThrowing } from './gear';
import { meters } from '../../content/units';

export type Behavior =
  | 'protect'
  | 'hold'
  | 'patrol'
  | 'roam'
  | 'approach'
  | 'engage'
  | 'cover'
  | 'retreat'
  | 'evade'
  /** (PHASE17) A Shield getting in front of its friends. */
  | 'screen'
  /** (Prototype tactics) A Medic staying just behind its hurt squadmates. */
  | 'tend';

/** Plain-data AI state, kept on the soldier (so snapshots carry it). */
export interface AiState {
  /** ([D296]) Leaving the map: which point of its way out it's heading for. */
  leavingBy?: number;
  squad: string;
  /** Its post: guard point, or where its patrol starts. */
  home: Vec2;
  homeFacing: number;
  awake: boolean;
  nextThink: Tick;
  behavior: Behavior;
  behaviorSince: Tick;
  targetId: string | null;
  /** Last place a target was seen (by it or its squad), and who it was, if known. */
  lastSeen: { x: number; y: number; tick: Tick; id?: string } | null;
  /** ([D303]) The last foe it knew of, seen dead: where, and until when it takes a breather. */
  felled?: { id: string; x: number; y: number; tick: Tick; until: Tick; cover: Vec2 | null };
  /** (The autopilot's private memory only) The foes in sight at its last decision. */
  sees?: readonly SoldierState[];
  /** (Prototype tactics) Who last hit it, and when: squadmates fire back at them. */
  hurtBy?: { id: string; tick: Tick };
  /**
   * (Prototype tactics) A pot shot in progress: out to `spot`, fire, back to `back`. `shot`: the
   * tick it first fired from there. `next`: no new peek before this tick.
   */
  peek?: { spot: Vec2; back: Vec2; start: Tick; shot?: Tick; returning?: boolean } | null;
  peekNext?: Tick;
  /** (Prototype tactics) Its target's last position and velocity per tick, to lead a shot. */
  track?: { id: string; x: number; y: number; tick: Tick; vx: number; vy: number } | null;
  /** (2026-12, [D202]) The spot it picked from the field, and when. */
  spot?: { x: number; y: number; tick: Tick; mode: 'fight' | 'safe' };
  /** (2026-12, [D203]) Its courage at its last decision (danger ÷ unit). */
  courage?: number;
  /** (2026-12, [D203]) Afraid with nowhere safer: hunkered down, shooting from where it is. */
  hunkered?: boolean;
  /** (2026-12, [D203]) Afraid, and the way to its safe spot is safe enough to sprint. */
  sprintSafe?: boolean;
  /** (2026-12, [D203]) Looking into danger it sensed (no target): where. */
  looking?: Vec2 | null;
  /** (2026-12, [D195]) Rattled (less accurate) until this tick: new targets, near misses, hits. */
  rattledUntil?: Tick;
  /** Earliest tick it may fire at its current target (reaction time). */
  reactAt: Tick;
  /** Where it's going, and the path there. */
  dest: Vec2 | null;
  path: Vec2[] | null;
  pathIdx: number;
  planTick: Tick;
  patrolIdx: number;
  /** Aim error for this decision, radians. */
  aimErr: number;
  /** HP at the last decision, and when it last took damage. */
  lastHp: number;
  hurtTick: Tick;
  /** Overwhelmed until this tick: keeps falling back to regroup instead of re-engaging. */
  shakenUntil?: Tick;
  /** (PHASE13) Rally point it's heading to or at (index into the squad's `rally`). */
  roamIdx?: number;
  /** Where exactly it's going near that point (null: there, loitering). */
  roamSpot?: Vec2 | null;
  /** (PHASE17) Where this retreat is headed: away from the threat. */
  retreatTo?: Vec2 | null;
  /** (PHASE17) A Shield's spot in front of its friends. */
  screenSpot?: Vec2 | null;
  /** Loitering until this tick (unset while moving). */
  loiterUntil?: Tick;
  /** Going to help: sprints. */
  reinforce?: boolean;
  /** (PHASE13) Badly hurt once: never advances again; falls back once, then fights from there. */
  wounded?: boolean;
  /** (2026-12) Wounded, following a healthy group from a few metres behind: where it goes. */
  rank?: Vec2;
  /** (2026-12) Out of combat: the spot near its waypoint it picked from the heat map, and when. */
  idle?: Vec2;
  idleTick?: number;
  /** The waypoint spot it last refined (so it's refined once per waypoint on the way there). */
  idleRoam?: Vec2;
  /** (PHASE17) Outnumbering its target's side: rushing in ([D137]). */
  rushing?: boolean;
  /**
   * (2026-12, [D199]) Far from its own posts after a chase or a retreat: it takes up a nearby
   * friendly squad's rally points for a while (`squad`) before heading home. `home`: set once
   * that time is up, until it is back within its own leash.
   */
  borrow?: { squad: string; until: Tick } | { home: true };
  /** Wounded and already at its fallback spot. */
  fellBack?: boolean;
  /** Closing in on a shooter who outranges it: sprints. */
  charging?: boolean;
  /** Shot at but can't see the shooter: steps toward it to get a line of sight. */
  seekSight?: boolean;
  /** A squadmate it may protect, and when that one was hit. */
  protectAlly?: string;
  protectTick?: Tick;
  /** The squad it started in (it may join another when its own routs). */
  origSquad?: string;
  /**
   * (PHASE21) A hit or a whizzing bullet it will react to at tick `at`, not before (people don't
   * dodge before anyone could have noticed). `x`/`y`: where it thinks the shot came from.
   */
  heard?: {
    at: Tick;
    by: string;
    x: number;
    y: number;
    guessed: boolean;
    /** When it last counted a shot, and how many seconds the ones since the first rattle it. */
    counted: Tick;
    more: number;
  };
  /** (PHASE21) Suspicion from what it heard and saw; fades. See `senses.ts`. */
  heat?: HeatState;
  /** ([D294]) It still has its alarm flare. */
  flareGun?: FlareGun;
  /** ([D220]) It lost sight of its target: it only knows where it last saw it. */
  lost?: true;
  /**
   * ([D221]) Where it's turning to look: `look` without its aim's wobble, `faced` as it ended up
   * facing. Only while it's on foot and not behind a mounted gun.
   */
  turn?: { look: number; faced: number };
}

const BEHAVIOR_ARRIVE = 10;

/**
 * (PHASE12-d) How close counts as "there": vehicles can't stop on a point (a truck can't even
 * turn on the spot), so they arrive within a few body radii.
 */
function arriveRadius(s: SoldierState, soldier: number): number {
  return s.drive ? Math.max(soldier, 70) : soldier;
}
/** (perf) A destination has to move this far to be worth a new path. */
const REPLAN_MOVE = 64;
/** A smaller move of the destination than this (world units) keeps the old plan as it is. */
const NUDGE_MIN = 16;
/** (perf) Paths longer than this aren't searched (the chase leash is shorter anyway). */
const PATH_MAX_LENGTH = 1100;
/** After being overwhelmed, keeps regrouping this long before re-engaging. */
const SHAKEN_SECONDS = 4;

/**
 * Spawns every squad's members as enemy soldiers ("E1", "E2", … in map order), except reserves;
 * with `only`, that reserve squad's. Reserves' ids are set aside from the start, so everyone's id
 * is the same whether and whenever they come ([D272]).
 */
export function spawnSquads(
  world: World,
  create: (opts: {
    id: string;
    squad: SquadDef;
    role: RoleId;
    position: Vec2;
    facing: number;
  }) => SoldierState,
  only?: string,
): void {
  if (!world.tuning.ai.enabled) return;
  let n = 0;
  for (const sq of world.map.squads ?? []) {
    for (const m of sq.members) {
      n += 1;
      if (only === undefined ? sq.reserve : sq.id !== only) continue;
      const facing = m.facing ?? Math.PI / 2;
      const s = create({
        id: `E${n}`,
        squad: sq,
        role: m.role ?? 'rifleman',
        position: m.position,
        facing,
      });
      s.ai = {
        squad: sq.id,
        origSquad: sq.id,
        home: { x: m.position.x, y: m.position.y },
        homeFacing: facing,
        awake: false,
        nextThink: 0,
        behavior: sq.rally?.length ? 'roam' : sq.order.kind !== 'guard' ? 'patrol' : 'hold',
        behaviorSince: 0,
        targetId: null,
        lastSeen: null,
        reactAt: 0,
        dest: null,
        path: null,
        pathIdx: 0,
        planTick: -9999,
        patrolIdx: 0,
        aimErr: 0,
        lastHp: s.hp,
        hurtTick: -9999,
        ...(m.flare ? { flareGun: {} } : {}),
        // (PHASE13) Everyone starts loitering where they spawned, for a staggered while.
        ...(sq.rally?.length
          ? { loiterUntil: loiterTicks(`E${n}`, 0, roleDef(m.role).ai.roam), roamSpot: null }
          : {}),
      };
    }
  }
  world.state.ids['E'] = Math.max(n, world.state.ids['E'] ?? 0);
}

/** Stable per-soldier offset in [0, n). */
function stagger(id: string, n: number): number {
  return Math.floor(hash01(`${id}:stagger`) * n);
}

interface Perception {
  visible: readonly SoldierState[];
  target: SoldierState | null;
  targetVisible: boolean;
  /** Where to aim/approach (the target, or its last seen position). */
  targetPos: Vec2 | null;
  danger: number;
  hurt: boolean;
  grenade: Vec2 | null;
}

/**
 * One tick of AI for every enemy soldier, in id order. Returns their inputs (dormant ones stand
 * still at their post).
 */
export function stepAi(
  world: World,
  lastEvents: readonly SimEvent[] = [],
): Map<string, SoldierInput> {
  const out = new Map<string, SoldierInput>();
  const st = world.state;
  // (PHASE17) Each side's AI fights the other ([D142]: arena squads can be ours).
  const ours = st.soldiers.filter(isOurEligible);
  const theirs = st.soldiers.filter((o) => o.team === 'enemy' && isEligible(o));
  // (PHASE13) A hit tells the soldier (and its squad) where the shot came from.
  for (const e of lastEvents) {
    if (e.kind === 'damaged' && e.by) queueHear(world, e.target, e.by);
    // (PHASE17) A bullet whizzing past: it knows roughly where it came from ([D146]).
    else if (e.kind === 'nearMiss') queueHear(world, e.target, e.by, { x: e.fromX, y: e.fromY });
  }
  // (PHASE21) Gunfire, blasts and cries raise heat on whoever is in earshot.
  // (Prototype) With tactics, impacts and cries point back at whoever caused them.
  carrySounds(world, lastEvents);
  listen(world, (s) => !!tacticsOf(world, s));
  // (2026-12, [D202]) The battle writes itself into each team's heat map.
  if (fieldOn(world)) stepField(world);
  if (st.tick % 60 === 0) {
    checkRouts(world);
    checkRegroups(world); // (PHASE17) [D138]
  }
  for (const s of st.soldiers) {
    const ai = s.ai;
    if (!ai || !s.alive) continue;
    if (st.retreatSince !== undefined && s.team === 'enemy' && !s.deck) {
      out.set(s.id, fallBack(world, s, ai));
      continue;
    }
    const foes = s.team === 'enemy' ? ours : theirs;
    // (PHASE21) The reaction to a hit or whizz lands after its delay.
    if (ai.heard && st.tick >= ai.heard.at) {
      const h = ai.heard;
      ai.heard = undefined;
      hearHit(world, s.id, h.by, { x: h.x, y: h.y }, h.guessed, h.more);
    }
    if (ai.heat?.reactAt !== undefined && st.tick >= ai.heat.reactAt) respondToHeat(world, s, ai);
    updateDormancy(world, s, ai, foes);
    if (!ai.awake) {
      // (PHASE13) Asleep but on rally points: keep wandering, cheaply (no perception).
      const squad = squadOf(world, ai);
      if (!squad?.rally?.length) {
        // It stands at its post, looking the way it was put.
        out.set(s.id, { ...IDLE_INPUT, aim: lookAngle(s) });
        continue;
      }
      const every = Math.max(1, world.tuning.ai.sleepRoamTicks);
      if ((st.tick + stagger(salt(world) + s.id, every)) % every === 0) {
        ai.behavior = 'roam';
        // (2026-12, [D199]) Far from its own points: a nearby squad's, for a while.
        const chase = tacticsOf(world, s)?.chase;
        const lent = chase
          ? borrowedRally(world, s, ai, squad.rally, profileOf(s.roleId).leash, false, chase)
          : null;
        setDest(
          world,
          s,
          ai,
          lent ? lentDest(world, s, ai, lent) : roamDest(world, s, ai, squad, foes),
        );
      }
      out.set(s.id, stroll(world, s, ai));
      continue;
    }
    if (st.tick >= ai.nextThink) {
      think(world, s, ai, foes);
      ai.nextThink = st.tick + Math.max(1, secondsToTicks(world.tuning.ai.thinkSeconds));
    }
    out.set(s.id, stepFlareGun(world, s, ai) ?? execute(world, s, ai));
  }
  return out;
}

function routeOf(squad: SquadDef | undefined): readonly Vec2[] {
  return squad && squad.order.kind !== 'guard' ? squad.order.route : [];
}

function updateDormancy(
  world: World,
  s: SoldierState,
  ai: AiState,
  ours: readonly SoldierState[],
): void {
  const t = world.tuning.ai;
  const every = 30;
  if ((world.state.tick + stagger(salt(world) + s.id, every)) % every !== 0) return;
  const r = ai.awake ? t.sleepRadius : t.wakeRadius;
  const r2 = r * r;
  const zone = squadById(world, ai.origSquad ?? ai.squad)?.fireZone;
  const near =
    squadOf(world, ai)?.order.kind === 'advance' ||
    ours.some((o) => distanceSq(o, s) <= r2 || (zone && rectContains(zone, o))) ||
    (baseRole(s.roleId) === 'mortar' && !!spottedFor(world, s));
  // (PHASE21) Heard something and still worked up: it doesn't go back to sleep yet.
  const worked =
    ai.awake && heatNow(world, ai.heat, world.state.tick) > world.tuning.senses.heat.sleepBelow;
  if (near && !ai.awake) {
    ai.awake = true;
    ai.nextThink = world.state.tick + stagger(salt(world) + s.id, secondsToTicks(t.thinkSeconds));
  } else if (
    !near &&
    !worked &&
    ai.awake &&
    (!!squadOf(world, ai)?.rally?.length || distance(s, ai.home) < 24)
  ) {
    ai.awake = false;
    ai.targetId = null;
    ai.path = null;
  }
}

// ---------- perception ----------

function sightRangeOf(world: World, s: SoldierState): number {
  const { elevation } = world.tuning;
  const heightBonus = withHeight(heightShare(world.map, elevation, s), elevation.sight);
  const own = skillOf(world, s).sightRange * sightShare(world.tuning, s.roleId) * heightBonus;
  // ([D300]) A heavy machine gun's crew watches as far as it shoots.
  return s.heavyGuns && roleDef(s.roleId).weapon === 'mg'
    ? Math.max(own, world.tuning.heavyGuns.mg.sight)
    : own;
}

/** How far past its sight range a soldier still notices things ([D219]). */
function edgeReach(world: World): number {
  const v = world.tuning.vision;
  return v.enabled ? Math.max(1, v.edgeReach) : 1;
}

/** ([D300]) Right behind something, seen from here: a gun crew far off loses them. */
function tuckedAway(world: World, from: Vec2, to: Vec2): boolean {
  const d = distance(from, to);
  const { hideDistance, nearSight } = world.tuning.heavyGuns.mg;
  if (d <= nearSight) return false;
  const dir = { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  return coverCrossings(standingCover(world), from, dir, d, world.tuning, 'bullet').some(
    (c) => d - c.distance <= hideDistance,
  );
}

function perceive(
  world: World,
  s: SoldierState,
  ai: AiState,
  ours: readonly SoldierState[],
  reportSighting = true,
  pilot = !reportSighting,
): Perception {
  const t = skillOf(world, s);
  const limits = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  const tick = world.state.tick;
  const sightRange = sightRangeOf(world, s);
  const { sprintBonus, firingBonus } = world.tuning.concealment;
  const flareBonus = world.state.flares ? world.tuning.flare.visibilityBonus : 0;
  const vv = world.tuning.concealment.vehicleVisibility;
  const maxVisibility =
    (world.map.raisedGround?.length ? Math.max(1, world.tuning.ladder.visibility) : 1) *
    (hasTerrain(world.map) ? Math.max(1, world.tuning.elevation.visibility) : 1) *
    (ours.some((o) => o.drive) ? Math.max(1, vv.tank, vv.truck) : 1);
  const maxSight2 =
    (sightRange *
      (maxVisibility + sprintBonus + firingBonus + flareBonus) *
      weatherSight(world.map.weather, tick) *
      edgeReach(world)) **
    2;
  const look = lookAngle(s);
  // Concealed targets out of sight range don't use up a candidate slot.
  const cands = ours
    .map((o) => ({ o, d2: distanceSq(o, s) }))
    .filter(({ d2 }) => d2 <= maxSight2)
    .map(({ o, d2 }) => ({ o, d2, reach: sightRange * perceivedVisibility(world, s, o) }))
    .map((c) => ({ ...c, zone: sightZone(world.tuning.vision, s, look, c.o, c.reach) }))
    .filter(({ zone }) => zone !== null)
    .sort((a, b) => a.d2 - b.d2 || compareIds(a.o.id, b.o.id))
    .slice(0, Math.max(1, t.maxCandidates));
  const visible: SoldierState[] = [];
  const noting = fieldOn(world);
  for (const { o, reach, zone } of cands) {
    const far = zone === 'edge' ? reach * edgeReach(world) : reach;
    if (!seesThroughCover(standingCover(world), s, o, far, world.tuning, world.map)) continue;
    if (!hasLineOfSight(world, s, o, 'enemy', s.id)) continue;
    if (s.heavyGuns && tuckedAway(world, s, o)) continue;
    visible.push(o);
    if (noting) noteFoe(world, s, o);
  }
  // Target: keep the current one while visible and not much farther than the nearest.
  // (PHASE12-b) Prefer targets its weapon can hurt: a rifle doesn't waste itself on a tank
  // while a soldier is in view ([D70]).
  const kind = attackKind(s, world.tuning);
  const worth = (o: SoldierState) => damageShare(world.tuning, kind, o.roleId) >= WORTH_SHOOTING;
  const worthy = visible.filter(worth);
  // (2026-12, [D197]) Rockets, grenades and shells are for vehicles: any in view comes first.
  const heavy = kind === 'rocket' || kind === 'grenade' || kind === 'shell';
  const vehicles = heavy && tacticsOf(world, s) ? worthy.filter((o) => o.drive) : [];
  const pool = vehicles.length > 0 ? vehicles : worthy.length > 0 ? worthy : visible;
  let target: SoldierState | null;
  const cur = ai.targetId ? pool.find((o) => o.id === ai.targetId) : undefined;
  const nearest = pool[0] ?? null;
  if (cur && nearest && distance(cur, s) <= distance(nearest, s) * 1.3) target = cur;
  else target = nearest;
  // (2026-12, [D202]) Focus fire: onto what squadmates are already shooting, and the weakest,
  // among those not much farther than the nearest.
  const focus = tacticsOf(world, s)?.field;
  if (focus?.enabled && focus.focus > 0 && nearest && pool.length > 1) {
    const side = teamOf(s);
    const cost = (o: SoldierState) => {
      let on = 0;
      for (const a of world.state.soldiers) {
        if (a !== s && a.alive && a.ai?.targetId === o.id && teamOf(a) === side) on++;
      }
      const hp = o.hp / Math.max(1, fullHp(world.tuning, o));
      return (
        distance(o, s) *
        (1 - 0.35 * focus.focus * Math.min(2, on)) *
        (1 - (pilot ? limits.woundedFocus : 0.3 * focus.focus) * (1 - hp)) *
        (o === cur ? 0.77 : 1)
      );
    };
    const nearestDistance = distance(nearest, s);
    const reach = pilot ? Math.max(nearestDistance, weaponRange(world, s)) : Infinity;
    const reachable = pool.filter((o) => distance(o, s) <= Math.min(nearestDistance * 1.6, reach));
    let bestCost = Infinity;
    for (const o of reachable) {
      const c = cost(o);
      if (c < bestCost) {
        bestCost = c;
        target = o;
      }
    }
  }
  if (target) {
    if (ai.targetId !== target.id) {
      // (2026-12, [D195]) First contact: a beat to recognise the threat. In a fight already: it
      // swings onto the new one at once, but shaken.
      const inFight = !!ai.lastSeen && tick - ai.lastSeen.tick <= secondsToTicks(t.contactSeconds);
      if (inFight) shake(ai, tick, t.shake.switchSeconds, t);
      else {
        // ([D220]) Only out of the corner of its eye, or far off: it takes longer to register.
        const edge = cands.find((c) => c.o === target)?.zone === 'edge';
        const slow = edge ? world.tuning.vision.edgeReactScale : 1;
        ai.reactAt = tick + secondsToTicks(t.reactionSeconds * slow);
      }
    }
    ai.targetId = target.id;
    ai.lastSeen = { x: target.x, y: target.y, tick, id: target.id };
    if (reportSighting) shareWithSquad(world, s, ai);
  }
  if (target || !world.tuning.vision.enabled) delete ai.lost;
  else ai.lost = true;
  // ([D303]) It can see that the foe it was after is dead: nothing to chase any more.
  if (!target) forgetDead(world, s, ai, sightRange, look);
  // (PHASE21) Seeing opposition raises heat as well.
  noteSeen(world, ai, visible.length);
  // (2026-12, [D199]) Stronger (rushing) with tactics: it follows the trail longer.
  const chase = tacticsOf(world, s)?.chase;
  const memory = secondsToTicks(
    chase && ai.rushing
      ? Math.max(t.memorySeconds, chase.trailSeconds)
      : s.heavyGuns
        ? world.tuning.heavyGuns.mg.searchSeconds
        : t.memorySeconds,
  );
  let remembered = ai.lastSeen && tick - ai.lastSeen.tick <= memory ? ai.lastSeen : null;
  // (2026-12, [D197]) A heavy weapon that hears an engine, and isn't being shot at, goes after it.
  const engine = ai.heat?.engine;
  if (
    heavy &&
    tacticsOf(world, s) &&
    !target &&
    !remembered &&
    engine &&
    tick - engine.tick <= secondsToTicks(t.huntEngineSeconds) &&
    tick - ai.hurtTick > secondsToTicks(t.huntEngineSeconds)
  ) {
    remembered = { x: engine.x, y: engine.y, tick: engine.tick };
  }
  // (2026-12, [D203]) Nothing known, but the team's map shows danger it senses: it goes to look
  // (if it's brave enough for how hot it is).
  ai.looking = null;
  if (!target && !remembered && !ai.wounded && fieldOn(world) && tacticsOf(world, s) && !s.drive) {
    const ft = sideTuningFor(world, s);
    if (ft.investigate) {
      const spot = investigateSpot(world, s);
      const courage = courageOf(world, s) * (pilot ? limits.tactics.courageScale : 1);
      // ([D303]) The heat a foe it saw die left behind is no reason to go and look.
      const ghost =
        !!spot &&
        !!ai.felled &&
        tick - ai.felled.tick <= secondsToTicks(t.breather.ghostSeconds) &&
        distance(spot.at, ai.felled) <= t.breather.ghostRadius;
      if (spot && !ghost && spot.peak <= courage * ft.investigateCourage) {
        remembered = { x: spot.at.x, y: spot.at.y, tick };
        ai.looking = spot.at;
      }
    }
  }
  if (!target && !remembered) ai.targetId = null;

  // Danger: visible threat vs. our side's threat nearby (allies + self).
  // Strength: role threat (with tactics, × health: a wounded foe is less scary, and so is being
  // wounded).
  const byHp = !!tacticsOf(world, s);
  const foe = threatNear(world, s, t.dangerRadius, visible, byHp);
  const mine = ownThreatNear(world, s, t.allyRadius, byHp);
  const danger = foe / Math.max(0.5, mine);

  const hurt = s.hp < ai.lastHp;
  if (hurt) ai.hurtTick = tick;
  ai.lastHp = s.hp;

  let grenade: Vec2 | null = null;
  let gBest = t.evadeRadius * t.evadeRadius;
  for (const g of world.state.grenades ?? []) {
    if (!pilot && !noticed(world, s, ai, g)) continue;
    const d2 = distanceSq(g, s);
    if (d2 <= gBest) {
      gBest = d2;
      grenade = { x: g.x, y: g.y };
    }
  }

  return {
    visible,
    target,
    targetVisible: !!target,
    targetPos: target ? { x: target.x, y: target.y } : remembered,
    danger,
    hurt,
    grenade,
  };
}

/** ([D302]) It has noticed this grenade: a moment after it lands, later the more fire it's under. */
function noticed(world: World, s: SoldierState, ai: AiState, g: GrenadeEntity): boolean {
  // What goes off as it lands is heard coming.
  if (g.mortar || g.molotov) return true;
  if (g.landedTick === undefined) return false;
  const react = skillOf(world, s).grenadeReactSeconds;
  const wait = react.calm + react.overwhelmed * overwhelmed(world, s, ai);
  return world.state.tick - g.landedTick >= secondsToTicks(wait);
}

/** ([D302]) How overwhelmed it is by the fire around it, 0 (calm) to 1. */
export function overwhelmed(world: World, s: SoldierState, ai = s.ai): number {
  if (!ai) return 0;
  const t = skillOf(world, s);
  const rattled =
    ((ai.rattledUntil ?? 0) - world.state.tick) / Math.max(1, secondsToTicks(t.shake.maxSeconds));
  const f = fieldOf(world, teamOf(s));
  const i = f ? cellIndex(f, s) : -1;
  const heat = f && i >= 0 ? fieldDanger(f, i) / f.peak / t.grenadeReactSeconds.danger : 0;
  return Math.max(0, Math.min(1, Math.max(rattled, heat)));
}

/**
 * ([D303]) The foe it remembers is dead and it can see the body: forget them. If that was the last
 * one it knew of, it takes a breather (`tuning.ai.breather`): back to cover, reload, heal a bit.
 * A foe that died out of its sight is still looked for, until it sees the body.
 */
function forgetDead(
  world: World,
  s: SoldierState,
  ai: AiState,
  sightRange: number,
  look: number,
): void {
  const id = ai.lastSeen?.id;
  const foe = id ? soldierIndex(world.state.soldiers).get(id) : undefined;
  if (!foe || foe.alive) return;
  if (sightZone(world.tuning.vision, s, look, foe, sightRange) === null) return;
  if (!hasLineOfSight(world, s, foe, 'enemy', s.id)) return;
  ai.lastSeen = null;
  ai.targetId = null;
  if (ai.felled?.id === foe.id) return;
  const b = world.tuning.ai.breather;
  const tick = world.state.tick;
  const hurt = s.hp / Math.max(1, fullHp(world.tuning, s)) < b.hurtHp;
  ai.felled = {
    id: foe.id,
    x: foe.x,
    y: foe.y,
    tick,
    until: tick + secondsToTicks(hurt ? b.hurtSeconds : b.seconds),
    cover: s.drive ? null : findCoverSpot(world, s, foe, b.coverRadius),
  };
}

/** ([D303]) Taking a breather after the last foe it knew of went down. */
function resting(ai: AiState, tick: Tick): boolean {
  return !!ai.felled && tick < ai.felled.until;
}

/**
 * ([D300]) Where a Mortar's next shell should go: someone its side has just seen, whichever soldier
 * saw them, neither too close nor too far. Several: one of them, another every shot.
 */
function spottedFor(world: World, s: SoldierState): Vec2 | null {
  const tick = world.state.tick;
  const { min, max } = mortarBand(world.tuning, s);
  const memory = secondsToTicks(world.tuning.ai.spotterSeconds);
  const search = secondsToTicks(world.tuning.heavyGuns.mg.searchSeconds);
  const spots = new Map<string, { x: number; y: number; tick: Tick }>();
  for (const a of world.state.soldiers) {
    const aa = a.ai;
    if (!aa?.targetId || !aa.lastSeen || !a.alive || teamOf(a) !== teamOf(s)) continue;
    if (tick - aa.lastSeen.tick > (a.heavyGuns ? search : memory)) continue;
    const foe = soldierIndex(world.state.soldiers).get(aa.targetId);
    if (!foe || !isEligible(foe)) continue;
    const known = spots.get(aa.targetId);
    if (!known || known.tick < aa.lastSeen.tick) spots.set(aa.targetId, aa.lastSeen);
  }
  const good = [...spots.values()].filter((p) => {
    const d = distance(s, p);
    return d >= min && d <= max && !friendInBlast(world, s, p);
  });
  const shot = Math.floor(tick / secondsToTicks(world.tuning.mortar.cooldownSeconds));
  return good[Math.floor(hash01(`${salt(world)}${s.id}:spot${shot}`) * good.length)] ?? null;
}

/** Squadmates who know less learn where the target was seen. */
function shareWithSquad(world: World, s: SoldierState, ai: AiState): void {
  if (!ai.lastSeen) return;
  for (const o of world.state.soldiers) {
    const oa = o.ai;
    if (!oa || o === s || !o.alive || oa.squad !== ai.squad) continue;
    if (!oa.lastSeen || oa.lastSeen.tick < ai.lastSeen.tick) {
      oa.lastSeen = { ...ai.lastSeen };
      if (!oa.awake) {
        oa.awake = true;
        oa.nextThink = world.state.tick + 1 + stagger(salt(world) + o.id, 10);
      }
    }
  }
}

export function profileOf(role: RoleId | undefined): AiProfile {
  return roleDef(role).ai;
}

function weaponRange(world: World, s: SoldierState): number {
  const w = roleDef(s.roleId).weapon;
  const t = world.tuning;
  // (Prototype tactics) A Mortar fights at its tube's reach, not its pistol's.
  if (baseRole(s.roleId) === 'mortar' && tacticsOf(world, s)) {
    return mortarBand(t, s).max;
  }
  if (isGun(w)) {
    const up = withHeight(heightShare(world.map, t.elevation, s), t.elevation.range);
    return (
      up * gunStats(t, w, s.roleId).range * (w === 'mg' && s.heavyGuns ? t.heavyGuns.mg.range : 1)
    );
  }
  switch (w) {
    case 'grenade':
      return t.grenade.maxRange;
    case 'molotov':
      return t.molotov.maxRange;
    case 'flame':
      return t.flame.range;
    case 'rocket':
      return t.rocket.range;
    default:
      return t.rifle.range;
  }
}

// ---------- decision ----------

function think(
  world: World,
  s: SoldierState,
  ai: AiState,
  ours: readonly SoldierState[],
  waypoint?: Vec2,
): void {
  const t = skillOf(world, s);
  const tick = world.state.tick;
  const prof = profileOf(s.roleId);
  const pilotEnabled =
    waypoint !== undefined || !!world.map.squads?.find((q) => q.id === ai.origSquad)?.autopilot;
  const p = perceive(world, s, ai, ours, waypoint === undefined, pilotEnabled);
  if (waypoint) ai.sees = p.visible;
  const range = weaponRange(world, s);
  const squad = squadOf(world, ai);
  // (PHASE12-d) A patrol's "post" is its whole route, not where it started; (PHASE13) a roaming
  // squad's, all its rally points.
  const posts: readonly Vec2[] = squad?.rally?.length
    ? squad.rally
    : routeOf(squad).length > 0
      ? routeOf(squad)
      : [ai.home];
  const tacC = tacticsOf(world, s)?.chase;
  const lent = tacC ? borrowedRally(world, s, ai, posts, prof.leash, !!p.targetPos, tacC) : null;
  // ([D272]) An advance is on its way somewhere: no post to stay near, and it never turns back.
  const marching = squad?.order.kind === 'advance';
  const leashOk = (pt: Vec2) =>
    (marching && !p.targetPos) ||
    posts.some((h) => distance(pt, h) <= prof.leash + 1) ||
    !!lent?.some((h) => distance(pt, h) <= prof.leash + 1);
  // (2026-12, [D199]) A chase goes this far from home at most.
  const chaseLeash = tacC ? Math.max(prof.leash * 2, meters(tacC.leashMeters)) : prof.leash * 2;
  const underFire = p.hurt || tick - ai.hurtTick < secondsToTicks(1.5);
  const hpFrac = s.hp / Math.max(1, fullHp(world.tuning, s));
  const threatD = p.targetPos ? distance(s, p.targetPos) : Infinity;
  // (Prototype) Squad tactics, when on for its side.
  const tac = tacticsOf(world, s);
  const pilot = pilotEnabled ? (world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT).tactics : undefined;
  const hunker = !!tac?.hunker;
  // Indoors there are no long sight lines to hold: anchors move like everyone else.
  const anchor = hunker && !!prof.anchor && !roofAt(world.map, s);
  // A medic doesn't lead the charge; one with a shield does ([D303]).
  const carriesShield = baseRole(s.roleId) === 'shield';
  const assault = pilot && !anchor && (carriesShield || !hasGear(s.roleId, 'medkit'));
  const shield = assault && carriesShield;
  const preferredRange = shield
    ? pilot.shieldPreferredRange
    : prof.preferredRange * (assault ? pilot.preferredRangeScale : 1);

  const scores: Record<Behavior, number> = {
    evade: 0,
    retreat: 0,
    cover: 0,
    engage: 0,
    approach: 0,
    hold: 0.1,
    patrol: 0,
    roam: 0,
    protect: 0,
    screen: 0,
    tend: 0,
  };
  let coverSpot: Vec2 | null = null;
  if (p.grenade) scores.evade = 2;
  // (PHASE13) Position matters as much as health: dug in with friends around, it holds on until
  // nearly dead; caught in the open by someone behind cover, it pulls back early ([Q54]).
  let retreatHp = prof.retreatHp;
  let bravery = prof.bravery;
  let covered = false;
  // (2026-12, [D194]) Corners are for those who fight at range: a Shotgunner or an SMG closes in.
  const shortGun = roleDef(s.roleId).weapon === 'shotgun' || roleDef(s.roleId).weapon === 'smg';
  const corners = !!tac?.corners && !shortGun;
  if (p.targetPos) {
    covered = coveredFrom(world, s, p.targetPos) || (corners && wallCovered(world, s, p.targetPos));
    const theyCovered = p.target ? coveredFrom(world, p.target, s) : false;
    const friends = alliesNear(world, s, t.allyRadius);
    if (covered) {
      retreatHp *= 0.5;
      bravery *= 1.6;
    } else if (theyCovered) {
      retreatHp = Math.min(0.9, retreatHp * 1.5);
      bravery *= 0.7;
    }
    if (friends >= 2) retreatHp *= 0.8;
  }
  // (Prototype) Anchors stay at their post until nearly dead.
  if (anchor && tac) retreatHp = Math.min(retreatHp, tac.anchorRetreatHp);
  // (2026-12, [D202]) With the field: only nearly dead falls back; half health still fights.
  const fieldCourage = !!tac?.field.enabled;
  if (fieldCourage) retreatHp = Math.min(retreatHp, tac!.field.retreatHp);
  if (pilot) {
    retreatHp *= pilot.retreatHpScale;
    bravery *= pilot.braveryScale;
  }
  if (p.danger > bravery && !marching) ai.shakenUntil = tick + secondsToTicks(SHAKEN_SECONDS);
  const shaken = (ai.shakenUntil ?? -1) > tick;
  // (PHASE13) No yo-yo: after being shaken it stays cautious a while (no advancing), and once
  // badly hurt it's wounded for good: it falls back once, then fights from there.
  const cautious =
    ai.shakenUntil !== undefined && tick < ai.shakenUntil + secondsToTicks(t.cautiousSeconds);
  if (hpFrac < retreatHp && !marching) {
    ai.wounded = true;
    if (waypoint && !p.targetPos && !underFire) ai.fellBack = true;
  }
  // (PHASE24) Healed up again (regen, a Medic): back to roaming and fighting.
  else if (
    ai.wounded &&
    hpFrac >=
      (fieldCourage
        ? tac!.field.returnHp
        : Math.min(1, Math.max(retreatHp, prof.retreatHp) + t.woundedRecoverMargin))
  ) {
    ai.wounded = false;
    ai.fellBack = false;
  }
  if (ai.wounded && ai.fellBack && underFire && !covered) ai.fellBack = false;
  // (Prototype) Hunkering: a scare doesn't move it off cover (it just won't advance), and an
  // anchor doesn't scare. Off cover, the scare sends it to cover (below) rather than away.
  let scared = 0;
  // (2026-12) Second rank: wounded, but with a healthy group near, it tags along behind them
  // (still shooting) instead of falling back alone.
  const rank =
    tac?.secondRank && ai.wounded && !s.drive && hpFrac >= tac.secondRankMinHp
      ? rankSpot(world, s, p.targetPos ?? ai.lastSeen ?? null, tac)
      : null;
  if (!rank && ai.rank && ai.wounded) {
    // The group is gone: where it got to is its post now, it fights from there.
    ai.fellBack = true;
    ai.home = { x: s.x, y: s.y };
  }
  if (rank) ai.rank = rank;
  else delete ai.rank;
  if (rank) {
    scores.hold = Math.max(scores.hold, 1.3);
  } else if (ai.wounded) {
    if (!ai.fellBack) scores.retreat = 1.2;
  } else if (shaken) {
    scared = 0.9 + Math.min(0.3, Math.max(0, p.danger - bravery) * 0.1);
    if (!hunker) scores.retreat = scared;
    else if (anchor || covered) scared = 0;
  }
  if (p.targetPos && (p.targetVisible || underFire)) {
    coverSpot = findCoverSpot(world, s, p.targetPos);
    if (coverSpot) {
      const d = distance(s, coverSpot);
      const near = 1 - Math.min(1, d / t.coverSearchRadius);
      scores.cover = prof.coverPreference * (0.4 + 0.6 * near) * (underFire ? 1.1 : 0.85);
    }
  }
  // (PHASE17) Machine Gunners dig in: cover facing the threat (searched further afield), as
  // soon as a threat is known; standing there mounts the gun.
  if (prof.digIn && p.targetPos && !ai.wounded && !(anchor && covered)) {
    const spot = findCoverSpot(world, s, p.targetPos, t.digInRadius);
    if (spot) {
      coverSpot = spot;
      scores.cover = Math.max(scores.cover, 0.7 + 0.4 * prof.digIn);
    }
  }
  // (Prototype) A wall's or rock's corner counts as cover too: hidden behind it, a step from a
  // view past the edge (it fires from there with pot shots).
  if (corners && p.targetPos && (p.targetVisible || underFire) && !s.drive) {
    const corner = cornerSpot(world, s, p.targetPos, t.coverSearchRadius);
    if (corner && (!coverSpot || distance(s, corner) < distance(s, coverSpot))) {
      coverSpot = corner;
      const near = 1 - Math.min(1, distance(s, corner) / t.coverSearchRadius);
      scores.cover = Math.max(
        scores.cover,
        prof.coverPreference * (0.4 + 0.6 * near) * (underFire ? 1.1 : 0.85),
      );
    }
  }
  // (Prototype) First contact in the open with cover a few steps away: into it, firing on the
  // way (it walks while it can see its target, so it keeps shooting).
  if (
    tac &&
    p.targetVisible &&
    !covered &&
    coverSpot &&
    !ai.wounded &&
    distance(s, coverSpot) <= t.coverSprintRadius * 1.5 &&
    // Not a spot a squadmate already holds (they'd only crowd each other off it).
    !world.state.soldiers.some(
      (o) => o !== s && o.ai && o.team === s.team && isEligible(o) && distance(o, coverSpot!) < 60,
    )
  ) {
    scores.cover = Math.max(scores.cover, 0.95);
  }
  // (Prototype) Scared in the open: into cover if there's some near, else back.
  if (scared > 0) {
    if (coverSpot) scores.cover = Math.max(scores.cover, scared + 0.05);
    else scores.retreat = Math.max(scores.retreat, scared);
  }
  // (PHASE17) Shields screen: in front of nearby friends, between them and the threat.
  ai.screenSpot = null;
  if (prof.screen && p.targetPos && !ai.wounded) {
    const spot = screenSpot(world, s, p.targetPos);
    if (spot) {
      ai.screenSpot = spot;
      scores.screen = 0.7 + 0.45 * prof.screen;
    }
  }
  // (Prototype) Close-range roles don't stop to plink at the edge of their reach: they close in.
  const closeIn = !!tac && (prof.flank ?? 0) >= 0.7;
  const engageRange = closeIn ? range * Math.max(0.75, prof.preferredRange) : range * 0.95;
  if (p.target && p.targetVisible) {
    const d = distance(s, p.target);
    if (d <= engageRange) scores.engage = 0.6 + prof.aggression * 0.2;
    // (PHASE17) Behind cover it stays and shoots, out to its bullets' reach ([D146]).
    else if (covered && d <= range * t.suppressReach) scores.engage = 0.75;
  }
  // (PHASE17) Covered, the target in sight and within reach: hold the cover rather than chase.
  // (Can't see past it: stepping up to the cover is still allowed.)
  if (
    covered &&
    p.targetVisible &&
    p.targetPos &&
    distance(s, p.targetPos) <= range * t.suppressReach
  ) {
    if (!ai.rushing) scores.approach *= 0.2;
    scores.hold = Math.max(scores.hold, 0.55);
  }
  if (p.targetPos) {
    const d = distance(s, p.targetPos);
    if (d > range * preferredRange) scores.approach = 0.35 + prof.aggression * 0.35;
  }
  // (PHASE13) Reacting to being shot: get in range, or get a line of sight, or (badly outranged)
  // charge in or fall back to friends, by type and health.
  ai.charging = false;
  ai.seekSight = false;
  if (underFire && p.targetPos) {
    if (threatD > range * 1.25) {
      if (prof.outranged === 'charge' && hpFrac > 0.5 && !ai.wounded) {
        scores.approach = Math.max(scores.approach, 0.95);
        ai.charging = true;
      } else if (hunker && (covered || anchor)) {
        // (Prototype) Outranged but dug in: stay down and fire back.
        scores.hold = Math.max(scores.hold, 0.7);
      } else if (hunker && coverSpot) {
        scores.cover = Math.max(scores.cover, 1.05);
      } else {
        scores.retreat = Math.max(scores.retreat, 1.0);
      }
    } else if (!p.targetVisible && !coverSpot) {
      scores.approach = Math.max(scores.approach, 0.75);
      ai.seekSight = true;
    }
  }
  // (PHASE13) A squadmate was just hit nearby: step between it and the shooter.
  const ally =
    ai.protectAlly && tick - (ai.protectTick ?? -9999) < secondsToTicks(3)
      ? soldierIndex(world.state.soldiers).get(ai.protectAlly)
      : undefined;
  if (ally?.alive && ally.ai?.lastSeen && prof.protect > 0 && !ai.wounded) {
    scores.protect = 0.4 + prof.protect * 0.6;
  }
  // (PHASE17) Numbers ([D137]): outnumbering the soldiers around their target, they rush in
  // (and stop to shoot once close); outnumbered, they flee. Not when wounded.
  ai.rushing = false;
  if (p.targetPos && !ai.wounded && t.rushRatio > 0) {
    // (Prototype) With tactics, by strength, not heads: role threat × health, its own and its
    // squadmates' near it against the other side's near its target. A Tank alone isn't
    // outnumbered by a few riflemen (a nearly dead one is).
    let mine = 1 + alliesNear(world, s, t.numbersRadius);
    let theirs = 0;
    const r2 = t.numbersRadius * t.numbersRadius;
    for (const o of ours) if (distanceSq(o, p.targetPos) <= r2) theirs++;
    if (tac) {
      mine = ownThreatNear(world, s, t.numbersRadius);
      theirs = threatNear(world, p.targetPos, t.numbersRadius, ours);
    }
    const ratio = mine / Math.max(tac ? 0.5 : 1, theirs);
    if (ratio >= t.rushRatio * (pilot?.rushRatioScale ?? 1)) {
      ai.rushing = true;
      if (threatD > range * 0.6 || !p.targetVisible) {
        scores.approach = Math.max(scores.approach, 1.05);
        ai.charging = threatD > range;
        // Can't see it (behind cover): keep pushing in until they can, don't stop at range.
        if (!p.targetVisible) ai.seekSight = true;
      } else {
        scores.engage = Math.max(scores.engage, 1.1);
      }
      scores.cover *= 0.5;
      if (!ai.wounded) scores.retreat = Math.min(scores.retreat, 0.5);
      // Covering a hurt squadmate comes before joining the rush ([D99]).
      if (scores.protect > 0) scores.protect = Math.max(scores.protect, 1.15);
    } else if (ratio <= 1 / (t.fleeRatio * (pilot?.fleeRatioScale ?? 1)) && !covered) {
      // (Prototype) Outnumbered in the open: to cover if there's some near; an anchor with a
      // target keeps firing.
      if (anchor && p.targetVisible) scores.engage = Math.max(scores.engage, 1.05);
      else if (hunker && coverSpot) scores.cover = Math.max(scores.cover, 1.05);
      else scores.retreat = Math.max(scores.retreat, 1.0);
    }
  }
  // (Prototype) Anchors (Sniper, MG, Mortar) keep firing at what they can hit, and otherwise
  // hold their spot on overwatch while squadmates are in the fight.
  if (anchor && tac && !ai.wounded) {
    // In cover, or with none close by: fire from here (an MG still digs in first, to mount).
    const nearCover =
      coverSpot &&
      distance(s, coverSpot) <=
        (baseRole(s.roleId) === 'gunner' ? meters(tac.nestReach) : t.coverSprintRadius);
    // A Machine Gunner set up reaches further (across cover, [D158]).
    const reach =
      baseRole(s.roleId) === 'gunner' ? range * world.tuning.mg.coverRangeMultiplier : range;
    if (p.targetVisible && threatD <= reach * 0.95 && (covered || !nearCover)) {
      scores.engage = Math.max(scores.engage, 1.15);
      scores.retreat = Math.min(scores.retreat, 0.5);
    } else if (
      tac.coordinate &&
      p.targetPos &&
      // ([D220]) A target it only sees dimly, past its clear sight: it creeps closer instead.
      threatD <= Math.min(range * 1.1, p.targetVisible ? sightRangeOf(world, s) : Infinity)
    ) {
      scores.approach = 0;
      scores.protect = 0;
      scores.hold = Math.max(scores.hold, 0.6);
    }
  }
  // (Prototype) Medics stay just behind the hurt (inside the aura), on the far side from the
  // threat.
  let tend: Vec2 | null = null;
  if (tac?.coordinate && hasGear(s.roleId, 'medkit') && p.targetPos && !ai.wounded) {
    tend = tendSpot(world, s, p.targetPos, salt(world));
    if (tend) scores.tend = 1.1;
  }
  if ((ai.wounded || (cautious && !pilot)) && !ai.rushing) scores.approach = 0;
  // (2026-12, [D200]) Attention: a slow gun (a vehicle's turret, a dug-in MG) can only point one
  // way. Whoever it isn't pointed at uses that to close in; the one it watches dodges (execute).
  if (tac && tac.attentionArc > 0 && p.target && !s.drive && !ai.wounded) {
    const aimAt = slowGunAim(p.target);
    if (aimAt !== null) {
      const to = Math.atan2(s.y - p.target.y, s.x - p.target.x);
      const off = Math.abs(Math.atan2(Math.sin(to - aimAt), Math.cos(to - aimAt)));
      if (off > tac.attentionArc) {
        if (threatD > range * prof.preferredRange) {
          scores.approach = Math.max(scores.approach, tac.attentionApproach);
        }
        scores.retreat *= 0.5;
      }
    }
  }
  // (Prototype) Don't walk into range ahead of the squad: wait (in cover if there's some) until
  // enough squadmates are about as close, so they open fire together.
  // (Prototype) Shot at in the open by something it can't see: never stand and take it. Into
  // cover if there's some, else go and find a line of sight.
  const pinned =
    !!tac?.seekSight && underFire && !covered && !p.targetVisible && !!p.targetPos && !ai.wounded;
  // (Prototype) Likewise a known foe within reach but out of sight, out in the open: standing
  // still waits for it to strike first. Step round for a line of sight.
  if (
    tac?.seekSight &&
    !covered &&
    !p.targetVisible &&
    p.targetPos &&
    threatD <= range &&
    !ai.wounded
  ) {
    scores.approach = Math.max(scores.approach, 0.5);
    ai.seekSight = true;
  }
  if (pinned) {
    if (coverSpot) scores.cover = Math.max(scores.cover, 0.9);
    else {
      scores.approach = Math.max(scores.approach, 0.8);
      ai.seekSight = true;
    }
  }
  if (
    tac?.cohesion &&
    !pinned &&
    scores.approach > 0 &&
    p.targetPos &&
    !ai.rushing &&
    !p.targetVisible
  ) {
    if (aheadOfSquad(world, s, p.targetPos, range)) {
      scores.approach = 0;
      if (coverSpot) scores.cover = Math.max(scores.cover, 0.5);
      scores.hold = Math.max(scores.hold, 0.45);
    }
  }
  if (squad && squad.order.kind !== 'guard' && !p.targetPos) scores.patrol = 0.2;
  if ((squad?.rally?.length || lent) && !p.targetPos) scores.roam = 0.25;
  // Campaign lives can lead the next reinforcement into the fight, especially with a shield.
  if (assault && !ai.wounded && p.targetPos && threatD > range * preferredRange) {
    scores.approach = Math.max(
      scores.approach,
      shield ? pilot.shieldAdvanceScore : pilot.advanceScore,
    );
    ai.rushing = true;
    if (!p.targetVisible) ai.seekSight = true;
  }
  // Too far from its post: drop the chase (a rush goes further, [D137]).
  if (!leashOk(s) && !(ai.rushing && posts.some((h) => distance(s, h) <= chaseLeash))) {
    scores.approach = 0;
    scores.hold = Math.max(scores.hold, 0.5);
  }
  // Commitment: the current behaviour gets a bonus for a while (only while it still applies).
  // (Prototype) Anchors change their minds (and positions) less often.
  // (Prototype) A vehicle doesn't park behind sandbags: it's its own cover.
  if (tac && s.drive) scores.cover = 0;
  if (pilot && !ai.wounded) scores.retreat *= pilot.healthyRetreatScoreScale;
  const commit = t.commitSeconds * (anchor && tac?.coordinate ? 3 : 1);
  if (tick - ai.behaviorSince < secondsToTicks(commit) && scores[ai.behavior] > 0) {
    scores[ai.behavior] += 0.15;
  }

  let best: Behavior = 'hold';
  for (const b of [
    'evade',
    'retreat',
    'cover',
    'engage',
    'protect',
    'screen',
    'tend',
    'approach',
    'roam',
    'patrol',
    'hold',
  ] as const) {
    if (scores[b] > scores[best]) best = b;
  }
  // (PHASE24) Setting up to fire (prone, deployed): see it through to one shot before anything but
  // a grenade changes its mind. Otherwise a Sniper stands up again before its rifle is out.
  if (
    ai.behavior === 'engage' &&
    best !== 'evade' &&
    s.stance !== undefined &&
    s.stance !== 'braced' &&
    (s.lastFiredTick ?? -1) < ai.behaviorSince &&
    tick - ai.behaviorSince < secondsToTicks(t.setupShotSeconds)
  ) {
    best = 'engage';
  }
  // ([D303]) The last foe it knew of is down: a breather in cover before moving on.
  const rest =
    resting(ai, tick) &&
    !p.targetPos &&
    !underFire &&
    !marching &&
    !s.drive &&
    !holdsPost(world, ai, s);
  if (rest && best !== 'evade' && best !== 'retreat') best = 'hold';
  if (best !== ai.behavior) {
    ai.behavior = best;
    ai.behaviorSince = tick;
    if (best !== 'retreat') ai.retreatTo = null;
  }
  ai.aimErr = (hash01(`${salt(world)}${s.id}@${tick}:aimErr`) * 2 - 1) * t.aimError;

  // Where to go for the chosen behaviour.
  let dest: Vec2 | null = null;
  switch (best) {
    case 'evade': {
      const g = p.grenade!;
      const dx = s.x - g.x;
      const dy = s.y - g.y;
      const len = Math.hypot(dx, dy) || 1;
      // Run away, angled a little sideways so a squad scatters instead of bunching.
      const side = hash01(`${s.id}:evadeSide`) < 0.5 ? -1 : 1;
      const ax = dx / len - (dy / len) * 0.5 * side;
      const ay = dy / len + (dx / len) * 0.5 * side;
      const al = Math.hypot(ax, ay) || 1;
      dest = { x: s.x + (ax / al) * t.evadeRadius, y: s.y + (ay / al) * t.evadeRadius };
      ai.path = null; // straight line, now
      break;
    }
    case 'retreat':
      // (PHASE17) With a known threat: away from it ([D137]), picked once per retreat.
      if (p.targetPos || ai.lastSeen) {
        const threat = threatCentre(world, s, ours) ?? p.targetPos ?? ai.lastSeen!;
        // (Prototype) With tactics: away from every foe it knows of, just out of reach, to cover
        // and friends if it can; re-picked as the fight moves (not to a far rally point).
        const repick = tac && tick - ai.behaviorSince > 0 && (tick - ai.behaviorSince) % 120 < 15;
        if (!ai.retreatTo || ai.behaviorSince === tick || repick) {
          // Cover close by that guards it comes first (it keeps it in the fight).
          const near = tac && !s.drive ? findCoverSpot(world, s, threat) : null;
          const away =
            tac && !s.drive && !near
              ? retreatAway(
                  world,
                  s,
                  knownFoes(world, s, ai, ours),
                  threat,
                  range,
                  t.retreatDistance,
                  (spot, from) => coveredFrom(world, spot, from),
                )
              : null;
          ai.retreatTo = near ?? away ?? retreatSpot(world, s, ai, squad, ours, threat);
        }
        dest = ai.retreatTo;
      } else if (squad?.rally?.length) {
        // (PHASE13) Fall back to the best rally point (friends, away from us), spread out there.
        if (!ai.roamSpot || ai.behaviorSince === tick) {
          const i = bestRallyPoint(world, s, ai, squad, ours, 'flee');
          ai.roamIdx = i;
          ai.roamSpot = pickSpot(world, s, squad.rally[i]!);
          ai.loiterUntil = undefined;
        }
        dest = ai.roamSpot ?? squad.rally[ai.roamIdx ?? 0]!;
      } else dest = squad?.fallback ?? ai.home;
      if (ai.wounded && distance(s, dest) <= arriveRadius(s, 40)) {
        // Fallen back: this is its post now (holding never walks it back into the fight).
        ai.fellBack = true;
        ai.home = { x: s.x, y: s.y };
      }
      break;
    case 'protect': {
      const threat = ally!.ai!.lastSeen!;
      const dx = threat.x - ally!.x;
      const dy = threat.y - ally!.y;
      const len = Math.hypot(dx, dy) || 1;
      dest = { x: ally!.x + (dx / len) * 55, y: ally!.y + (dy / len) * 55 };
      // (Prototype) Side by side in a line facing the threat, not on top of each other.
      if (tac?.spacing) dest = fanOut(world, s, ally!, dest, meters(tac.spacing) * 2, salt(world));
      break;
    }
    case 'tend':
      dest = tend;
      break;
    case 'roam':
      dest = lent ? lentDest(world, s, ai, lent) : roamDest(world, s, ai, squad!, ours);
      break;
    case 'cover':
      dest = coverSpot;
      break;
    case 'screen':
      dest = ai.screenSpot ?? null;
      break;
    case 'approach': {
      const tp = p.targetPos!;
      const d = distance(s, tp);
      // Seeking a line of sight: a step toward the shooter, not all the way.
      const keep = ai.seekSight ? Math.max(0, d - 150) : range * preferredRange * 0.8;
      const k = d > 0 ? Math.max(0, (d - keep) / d) : 0;
      let goal = { x: s.x + (tp.x - s.x) * k, y: s.y + (tp.y - s.y) * k };
      if (tac && !shield) goal = tacticalApproach(world, s, ai, tp, goal, keep, tac, covered);
      dest = clampToLeash(
        goal,
        ai.home,
        // (PHASE17) A rush goes further from home ([D137]), as the leash check allows.
        ai.rushing ? chaseLeash : prof.leash,
      );
      break;
    }
    case 'patrol': {
      const route = routeOf(squad);
      const once = squad?.order.kind === 'advance';
      if (route.length > 0) {
        let pt = route[ai.patrolIdx % route.length]!;
        if (distance(s, pt) < arriveRadius(s, once ? 60 : 24)) {
          // It fights from as far as it got, not from where it set out.
          if (once) ai.home = { ...pt };
          ai.patrolIdx = once
            ? Math.min(ai.patrolIdx + 1, route.length - 1)
            : (ai.patrolIdx + 1) % route.length;
          pt = route[ai.patrolIdx]!;
        }
        dest = pt;
      }
      break;
    }
    case 'engage':
      dest = null;
      break;
    case 'hold':
      // (PHASE13) Shaken lately: hold where it is rather than walk back to its post.
      dest = !cautious && distance(s, ai.home) > arriveRadius(s, 24) ? ai.home : null;
      if (ai.rank) dest = distance(s, ai.rank) > arriveRadius(s, 40) ? ai.rank : null;
      if (waypoint && !p.targetPos && !ai.rank && !underFire) dest = waypoint;
      if (rest) {
        const spot = ai.felled!.cover;
        dest = spot && distance(s, spot) > arriveRadius(s, 16) ? spot : null;
      }
      break;
  }
  // (2026-12) Out of combat, roaming: hug cover facing the threat and spread out near its waypoint, by
  // the heat map, looked at every `field.idleEverySeconds` (and once per waypoint on the way).
  const ti = tac?.field;
  const idleOk =
    !!ti?.enabled &&
    ti.idleSpots &&
    fieldOn(world) &&
    !s.drive &&
    !p.targetPos &&
    !ai.rank &&
    !holdsPost(world, ai, s) &&
    // Waypoints only: a guard post is where its level's designer put it (an ambush in a bush).
    best === 'roam' &&
    !!squad?.rally?.length;
  if (!idleOk) {
    delete ai.idle;
  } else {
    const anchor = lent ? null : squad!.rally![ai.roamIdx ?? 0]!;
    const toward = idleToward(world, s, ai);
    if (dest && ai.roamSpot && anchor) {
      // On the way to a waypoint: the spot there, picked once.
      delete ai.idle;
      const done = ai.idleRoam && distance(ai.idleRoam, ai.roamSpot) < 1;
      if (!done && anchor) {
        const at = idleSpot(world, s, anchor, toward, false);
        if (at) ai.roamSpot = { x: at.x, y: at.y };
        ai.idleRoam = { ...ai.roamSpot };
        ai.idleTick = tick;
        dest = ai.roamSpot;
      }
    } else if (anchor && !dest) {
      // Waiting there: now and then, a better spot near.
      if (tick - (ai.idleTick ?? -1e9) >= secondsToTicks(ti!.idleEverySeconds)) {
        ai.idleTick = tick;
        const at = idleSpot(world, s, anchor, toward, true);
        if (at) ai.idle = { x: at.x, y: at.y };
      }
      if (ai.idle) dest = distance(s, ai.idle) > arriveRadius(s, 12) ? ai.idle : null;
    }
  }
  // (2026-12, [D202]) The field says where: the best spot to fight from in reach, or (falling
  // back, hurt or outnumbered) the safest one near, not a far rally point.
  const tf = tac?.field;
  // (2026-12, [D203]) Courage: where it stands is hotter than it can take, it gets out.
  const brave = !!tf?.enabled && fieldOn(world) && !s.drive;
  const courage = brave
    ? courageOf(world, s) * (pilot?.courageScale ?? 1) * (shield ? pilot.shieldCourageScale : 1)
    : Infinity;
  ai.courage = brave ? courage : undefined;
  const hotHere = brave ? dangerNear(world, teamOf(s), s) : 0;
  const afraid = brave && !marching && hotHere > courage && best !== 'evade';
  ai.hunkered = false;
  ai.sprintSafe = false;
  // Short guns (a Shotgunner, an SMG) close in and fall back the old way: spots cost them fights.
  // Braced on cover counts as free to move (it may have braced on the wrong side, or the end).
  const setUp = s.settled !== undefined && s.settled !== 'braced';
  if (
    tf?.enabled &&
    !s.drive &&
    !setUp &&
    (p.targetPos || afraid) &&
    !ai.peek &&
    (!shortGun || afraid)
  ) {
    // Rushing in ([D137]): closing in is the job, not picking a spot.
    const closing = !!ai.rushing && !afraid;
    // Second rank, there: the safest spot a step away (still behind the group).
    const ranked = !!ai.rank && distance(s, ai.rank) <= meters(tac!.secondRankMeters);
    const fighting =
      !closing &&
      !afraid &&
      !ai.rank &&
      (best === 'engage' || best === 'cover' || best === 'approach' || best === 'hold');
    const safe = best === 'retreat' || afraid || ranked;
    if (fighting || safe) {
      // Only the badly hurt (or the afraid) hide; outnumbered, it fights from a safer spot.
      const mode = safe && (ai.wounded || afraid) ? 'safe' : 'fight';
      // Shooting already, from somewhere not too hot: it keeps shooting rather than walk.
      const f = fieldOf(world, teamOf(s));
      const hi = f ? cellIndex(f, s) : -1;
      const hot = f && hi >= 0 ? fieldDanger(f, hi) / f.peak : 0;
      // Dug in behind cover from it: it stays (and peeks), the way it would without the field.
      // (Not while falling back: outnumbered, it gets out rather than trade shots.)
      const shooting =
        mode === 'fight' &&
        !safe &&
        ((p.targetVisible && tick >= ai.reactAt) || (covered && tf.stayCovered)) &&
        hot < tf.stayShootingDanger;
      const sp = ai.spot;
      const fresh =
        !!sp &&
        sp.mode === mode &&
        tick - sp.tick < secondsToTicks(tf.repickSeconds) &&
        !(shooting && distance(s, sp) > meters(tf.shortStepMeters));
      let at: Vec2 | null = fresh ? { x: sp.x, y: sp.y } : null;
      if (!fresh) {
        const keen = 0.6 + 0.8 * prof.aggression;
        const caution = (1 + 2 * (1 - hpFrac)) * (safe ? tf.fleeCaution : 1);
        // Shooting already: only a step (behind the cover beside it, say), not a walk.
        let pick = bestSpot(
          world,
          s,
          mode,
          keen,
          caution,
          shooting || ranked ? tf.shortStepMeters : undefined,
          courage,
          safe && mode === 'fight',
        );
        if (pick && mode === 'fight' && pick.opp <= 0) {
          pick = safe ? bestSpot(world, s, 'safe', keen, caution, undefined, courage) : null;
        }
        // Afraid: safer means clearly cooler than here, and within what it can take.
        if (pick && afraid && !ai.wounded) {
          if (pick.danger > Math.min(courage, hotHere * 0.6)) pick = null;
        } else if (pick && mode === 'safe' && pick.danger > tf.safeMaxDanger) {
          // Nowhere near is really safe: it falls back the old way, out of the fight.
          pick = null;
        }
        if (pick) {
          ai.spot = { x: pick.at.x, y: pick.at.y, tick, mode };
          at = pick.at;
        } else delete ai.spot;
      }
      // Afraid with nowhere safer: hunker down where it is and keep shooting.
      if (afraid && !ai.wounded && !at) {
        ai.hunkered = true;
        dest = null;
        const hunk: Behavior = p.targetVisible ? 'engage' : 'hold';
        if (ai.behavior !== hunk) {
          ai.behavior = hunk;
          ai.behaviorSince = tick;
        }
        if (tac?.potShots) dest = potShot(world, s, ai, p, hunk, dest, covered, range, tac);
        setDest(world, s, ai, dest);
        return;
      }
      // Afraid, somewhere safer to go: backing off (sprinting if the way there is safe).
      if (afraid && at) {
        if (ai.behavior !== 'retreat') {
          ai.behavior = 'retreat';
          ai.behaviorSince = tick;
        }
        let worst = 0;
        for (const k of [0.25, 0.5, 0.75, 1]) {
          const q = { x: s.x + (at.x - s.x) * k, y: s.y + (at.y - s.y) * k };
          worst = Math.max(worst, dangerNear(world, teamOf(s), q));
        }
        ai.sprintSafe = worst < courage * tf.sprintSafeShare;
      }
      // It only changes where it goes, not whether: one the old logic keeps still stays still.
      const moving = dest !== null || mode === 'safe' || !tf.onlyWhenMoving;
      if (shooting) dest = at && distance(s, at) > arriveRadius(s, 6) ? at : null;
      else if (at && moving) dest = distance(s, at) <= arriveRadius(s, 16) ? null : at;
      // At its safe spot: fallen back, it fights from there (as at a rally point).
      if (mode === 'safe' && at && dest === null) {
        ai.fellBack = true;
        ai.home = { x: s.x, y: s.y };
      }
    } else delete ai.spot;
  } else if (ai.spot) delete ai.spot;
  if (tac?.potShots) dest = potShot(world, s, ai, p, best, dest, covered, range, tac);
  setDest(
    world,
    s,
    ai,
    dest,
    (waypoint !== undefined && dest === waypoint) || (marching && best === 'patrol'),
  );
}

/** Drive the normal live-input stream with the combat brain and private, unrecorded AI memory. */
export function createWaypointDriver() {
  let ai: AiState | undefined;
  let goal: Vec2 | undefined;
  let wasFallingBack = false;
  const drive = (
    world: World,
    s: SoldierState,
    waypoint: Vec2,
    {
      face,
      fallBack = false,
      pace = 1,
      press,
    }: {
      face?: Vec2;
      fallBack?: boolean;
      pace?: number;
      /** A better place to fight from: it goes there, shooting on the way. */
      press?: Vec2;
    } = {},
  ): SoldierInput => {
    const tick = world.state.tick;
    if (fieldOn(world)) enablePilotField(world);
    ai ??= {
      squad: '',
      home: { x: s.x, y: s.y },
      homeFacing: s.facing,
      awake: true,
      nextThink: tick,
      behavior: 'hold',
      behaviorSince: tick,
      targetId: null,
      lastSeen: null,
      reactAt: tick,
      dest: null,
      path: null,
      pathIdx: 0,
      planTick: -Infinity,
      patrolIdx: 0,
      aimErr: 0,
      lastHp: s.hp,
      hurtTick: -Infinity,
    };
    for (const event of world.state.events) {
      if (event.kind === 'damaged' && event.target === s.id && event.by) {
        queueHear(world, s.id, event.by, undefined, ai);
      } else if (event.kind === 'nearMiss' && event.target === s.id) {
        queueHear(world, s.id, event.by, { x: event.fromX, y: event.fromY }, ai);
      }
    }
    if (ai.heard && tick >= ai.heard.at) {
      const heard = ai.heard;
      ai.heard = undefined;
      hearHit(world, s.id, heard.by, { x: heard.x, y: heard.y }, heard.guessed, heard.more, ai);
    }
    if (tick >= ai.nextThink || goal !== waypoint || fallBack !== wasFallingBack) {
      goal = waypoint;
      wasFallingBack = fallBack;
      ai.home = { x: s.x, y: s.y };
      const foes = world.state.soldiers.filter((o) => o.team === 'enemy' && isEligible(o));
      think(world, s, ai, foes, waypoint);
      if (fallBack && ai.behavior !== 'evade') {
        ai.behavior = 'retreat';
        setDest(world, s, ai, waypoint, true);
      } else if (press && ai.behavior !== 'evade' && !ai.wounded) {
        ai.behavior = 'approach';
        setDest(world, s, ai, press);
      }
      ai.nextThink = tick + Math.max(1, secondsToTicks(world.tuning.ai.thinkSeconds));
    }
    const input = execute(world, s, ai, true);
    // ([D303]) Resting: it watches the way it's headed, not the body.
    if (resting(ai, tick) && !ai.lastSeen && !input.fire && !input.move.x && !input.move.y) {
      const at = face ?? waypoint;
      return { ...input, aim: Math.atan2(at.y - s.y, at.x - s.x) };
    }
    if (face && ai.behavior !== 'evade') {
      const idleAim = !ai.targetId && !input.fire;
      const gunner = baseRole(s.roleId) === 'gunner';
      return {
        ...input,
        ...(idleAim ? { aim: Math.atan2(face.y - s.y, face.x - s.x) } : {}),
        move: { x: 0, y: 0 },
        sprint: false,
        ...(gunner ? { autoStance: false, stance: !s.stance } : {}),
      };
    }
    if (pace < 1 && !s.drive && !fallBack && ai.behavior !== 'evade' && ai.behavior !== 'retreat') {
      return { ...input, sprint: false, move: { x: input.move.x * pace, y: input.move.y * pace } };
    }
    return input;
  };
  return Object.assign(drive, {
    /** The foes in sight at its last decision. */
    sees: (): readonly SoldierState[] => (ai?.sees ?? []).filter(isEligible),
  });
}

/**
 * (Prototype) Pot shots: dug in with its target ducked out of sight, step out to where it can see
 * it, fire (one rocket, or a short burst), and step back into cover. Slow-firing weapons get the
 * most from it: they're only exposed for the shot.
 */
function potShot(
  world: World,
  s: SoldierState,
  ai: AiState,
  p: Perception,
  best: Behavior,
  dest: Vec2 | null,
  covered: boolean,
  range: number,
  tac: AiTactics,
): Vec2 | null {
  const tick = world.state.tick;
  if (best === 'evade' || best === 'retreat' || s.drive || s.stance) {
    ai.peek = null;
    return dest;
  }
  const pk = ai.peek;
  if (pk) {
    if (s.lastFiredTick !== undefined && s.lastFiredTick >= pk.start && pk.shot === undefined)
      pk.shot = s.lastFiredTick;
    const single = ['rocket', 'shell', 'grenade', 'molotov', 'sniper'].includes(
      roleDef(s.roleId).weapon,
    );
    const done =
      pk.shot !== undefined && (single || tick - pk.shot >= secondsToTicks(tac.peekBurstSeconds));
    if (done || tick - pk.start >= secondsToTicks(tac.peekMaxSeconds)) pk.returning = true;
    if (pk.returning) {
      if (
        distance(s, pk.back) <= arriveRadius(s, 12) ||
        tick - pk.start > secondsToTicks(tac.peekMaxSeconds * 2)
      ) {
        ai.peek = null;
        ai.peekNext = tick + secondsToTicks(tac.peekRestSeconds);
        return dest;
      }
      return pk.back;
    }
    return pk.spot;
  }
  const seen = ai.lastSeen;
  const weapon = roleDef(s.roleId).weapon;
  const heavy = weapon === 'rocket' || weapon === 'shell';
  // A rocket can't go over a barrier in the way: that's as good as hidden.
  const blocked = heavy && !!seen && !clearLane(world, s, seen, weapon);
  if (
    !(covered || blocked) ||
    (p.targetVisible && !blocked) ||
    !seen ||
    tick - seen.tick > secondsToTicks(skillOf(world, s).memorySeconds) ||
    tick < (ai.peekNext ?? 0) ||
    s.nextFireTick > tick + secondsToTicks(0.5) ||
    (s.reload?.until ?? 0) > tick + secondsToTicks(0.5) ||
    distance(s, seen) > range ||
    !(best === 'hold' || best === 'cover' || best === 'engage')
  )
    return dest;
  // Out to one side or the other, sideways to the threat, only as far as it takes to see past
  // the edge: the rest of it stays behind the cover.
  const dx = seen.x - s.x;
  const dy = seen.y - s.y;
  const l = Math.hypot(dx, dy) || 1;
  const fx = dx / l;
  const fy = dy / l;
  const first = hash01(`${salt(world)}${s.id}@${tick}:peekSide`) < 0.5 ? 1 : -1;
  const reach = meters(tac.peekMeters);
  const step = meters(0.15);
  const blockedSide = [false, false];
  for (let r = step * 2; r <= reach + 1e-6; r += step) {
    for (const [i, side] of [first, -first].entries()) {
      if (blockedSide[i]) continue;
      const spot = { x: s.x - fy * side * r, y: s.y + fx * side * r };
      // A wall that side: no peeking through it.
      if (!isWalkable(world, spot) || !hasLineOfSight(world, s, spot, s.team ?? 'player', s.id)) {
        blockedSide[i] = true;
        continue;
      }
      if (!hasLineOfSight(world, spot, seen, 'enemy', s.id)) continue;
      if (heavy && !clearLane(world, spot, seen, weapon)) continue;
      ai.peek = { spot, back: { x: s.x, y: s.y }, start: tick };
      return spot;
    }
  }
  ai.peekNext = tick + secondsToTicks(tac.peekRestSeconds / 2);
  return dest;
}

/**
 * (Prototype) A slow gun aimed near it: a foe vehicle it knows of, within the gun's reach, its
 * turret within `tac.dodgeArc` of it, and nothing hiding it. `side`: the unit step across the line
 * of fire, away from where the turret points (it has to turn further to follow).
 */
function gunOnMe(
  world: World,
  s: SoldierState,
  ai: AiState,
  tac: AiTactics,
): { foe: SoldierState; side: Vec2 } | null {
  const tick = world.state.tick;
  let best: { foe: SoldierState; side: Vec2 } | null = null;
  let bestD = Infinity;
  for (const o of world.state.soldiers) {
    if (!o.alive || !o.drive || o.team === s.team || !isEligible(o)) continue;
    const reach = shellStats(world.tuning, o.roleId).range;
    const d = distance(s, o);
    if (d > reach || d >= bestD) continue;
    // Known: in sight now, or it's what it's been fighting.
    const known =
      (ai.targetId === o.id && !!ai.lastSeen && tick - ai.lastSeen.tick < secondsToTicks(2)) ||
      hasLineOfSight(world, o, s, 'enemy', o.id);
    if (!known) continue;
    // Sandbags don't stop a shell (it bursts on them): only a wall or rock hides it.
    if (wallCovered(world, s, o)) continue;
    const to = Math.atan2(s.y - o.y, s.x - o.x);
    const off = Math.atan2(Math.sin(to - o.drive.turret), Math.cos(to - o.drive.turret));
    if (Math.abs(off) > tac.dodgeArc) continue;
    const sign = off >= 0 ? 1 : -1;
    // Perpendicular to the line from it, turning the way that grows the angle.
    best = { foe: o, side: { x: -Math.sin(to) * sign, y: Math.cos(to) * sign } };
    bestD = d;
  }
  return best;
}

/** (2026-12, [D200]) Where a slow gun points (a vehicle's turret, a set-up MG); null: not one. */
function slowGunAim(o: SoldierState): number | null {
  if (o.drive) return o.drive.turret;
  if (o.settled === 'deployed' && roleDef(o.roleId).weapon === 'mg') return o.arcCenter ?? o.facing;
  return null;
}

/** (Prototype) A wall or rock close by in the line from `p` to `threat` hides it. */
function wallCovered(world: World, p: Vec2, threat: Vec2): boolean {
  const dx = threat.x - p.x;
  const dy = threat.y - p.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return false;
  const reach = Math.min(70, len);
  const ex = p.x + (dx / len) * reach;
  const ey = p.y + (dy / len) * reach;
  return wallGrid(world.map.walls)
    .near(p, reach)
    .some((w) => segmentHitsRect(p.x, p.y, ex, ey, w));
}

/**
 * (Prototype) The nearest spot by a wall's or rock's corner (within `radius`) to fight round it
 * ([D194]: it sees and shoots past the corner, which covers it), not nearer the threat than it is
 * now, and not one a squadmate holds.
 */
function cornerSpot(world: World, s: SoldierState, threat: Vec2, radius: number): Vec2 | null {
  const off = world.tuning.soldier.wallRadius + 6;
  const advance = world.tuning.ai.coverAdvance;
  const fromThreat = distance(s, threat);
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const w of wallGrid(world.map.walls).near(s, radius)) {
    if (
      w.x > s.x + radius ||
      w.x + w.w < s.x - radius ||
      w.y > s.y + radius ||
      w.y + w.h < s.y - radius
    )
      continue;
    for (const [cx, sx] of [
      [w.x, -1],
      [w.x + w.w, 1],
    ] as const) {
      for (const [cy, sy] of [
        [w.y, -1],
        [w.y + w.h, 1],
      ] as const) {
        // Beside the corner on each of its two faces.
        for (const spot of [
          { x: cx + sx * off, y: cy - sy * off },
          { x: cx - sx * off, y: cy + sy * off },
        ]) {
          const d = distance(s, spot);
          if (d > radius || d >= bestD) continue;
          if (distance(spot, threat) < fromThreat - advance) continue;
          // (2026-12, [D194]) At the corner, seeing and shooting round it while it covers 80 %.
          if (!wallCovered(world, spot, threat)) continue;
          if (!hasLineOfSight(world, spot, threat, 'enemy', s.id)) continue;
          if (!isWalkable(world, spot)) continue;
          if (
            world.state.soldiers.some(
              (o) =>
                o !== s && o.ai && o.team === s.team && isEligible(o) && distance(o, spot) < 40,
            )
          )
            continue;
          best = spot;
          bestD = d;
        }
      }
    }
  }
  return best;
}

/** (2026-12) How fast its shot flies, units per second (0: not a straight shot). */
function projectileSpeed(world: World, s: SoldierState): number {
  const w = roleDef(s.roleId).weapon;
  if (w === 'rocket' || w === 'shell') return launcherStats(world.tuning, w, s.roleId).speed;
  const gun = gunOf(s, world.tuning);
  return gun ? world.tuning.bullets.speed[gun] : 0;
}

/**
 * (Prototype) A rocket or shell from `from` reaches `to` without a cover piece in the way (one it
 * can't fire over from there; pieces by the target, inside the blast, don't count).
 */
/**
 * Whether a squadmate is too close to where this soldier's blast would land. (2026-12, [D197])
 * With tactics: only inside `friendlyBlastShare` of the blast (blasts fall off, [D193]); the
 * shot flies past friends on the way.
 */
function friendInBlast(world: World, s: SoldierState, at: Vec2): boolean {
  const tac = tacticsOf(world, s);
  const t = world.tuning;
  const w = roleDef(s.roleId).weapon;
  const blast =
    baseRole(s.roleId) === 'mortar'
      ? t.mortar.blastRadius
      : w === 'rocket' || w === 'shell'
        ? launcherStats(t, w, s.roleId).blastRadius
        : w === 'molotov'
          ? t.molotov.globTo
          : t.grenade.blastRadius;
  const r = tac ? blast * tac.friendlyBlastShare : 110;
  return world.state.soldiers.some(
    (a) => a.ai && a !== s && a.team === s.team && isEligible(a) && distanceSq(a, at) <= r * r,
  );
}

/** (PHASE26) A squadmate stands in the jet this side of the target (or just past it). */
function friendInFlame(world: World, s: SoldierState, aim: number, d: number): boolean {
  const { range, halfAngle } = world.tuning.flame;
  const r = world.tuning.soldier.hitboxRadius;
  return world.state.soldiers.some((a) => {
    if (a === s || a.team !== s.team || !isEligible(a)) return false;
    const away = distance(a, s);
    if (away > Math.min(range, d + 40) + r || away < 1) return false;
    const off = Math.abs(wrapAngle(Math.atan2(a.y - s.y, a.x - s.x) - aim));
    return off < halfAngle + Math.asin(Math.min(1, r / away));
  });
}

/** (PHASE26) Where to go instead when there's fire underfoot (run) or in the way; else null. */
function steerClearOfFire(
  world: World,
  s: SoldierState,
  move: Vec2,
): { move: Vec2; run: boolean } | null {
  const reach = world.tuning.fire.cell * 1.5;
  const near = fireNear(world, s, reach);
  if (!near) return null;
  if (near.inIt) {
    const lost = near.away.x === 0 && near.away.y === 0;
    const side = hash01(`${s.id}:fireSide`) * 2 * Math.PI;
    return { move: lost ? { x: Math.cos(side), y: Math.sin(side) } : near.away, run: true };
  }
  const pace = Math.hypot(move.x, move.y);
  if (pace === 0) return null;
  const heading = Math.atan2(move.y, move.x);
  const hot = (a: number) =>
    [reach / 2, reach].some(
      (d) =>
        heatAt(world, { x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d }) >=
        world.tuning.fire.aiAvoidHeat,
    );
  if (!hot(heading)) return null;
  const first = hash01(`${s.id}:fireSide`) < 0.5 ? 1 : -1;
  for (const turn of [0.8, -0.8, 1.6, -1.6]) {
    const a = heading + turn * first;
    if (!hot(a)) return { move: { x: Math.cos(a) * pace, y: Math.sin(a) * pace }, run: false };
  }
  return { move: { x: 0, y: 0 }, run: false };
}

export function clearLane(world: World, from: Vec2, to: Vec2, weapon: 'rocket' | 'shell'): boolean {
  const d = distance(from, to);
  if (d === 0) return true;
  const dir = { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  const reach = d - world.tuning[weapon].blastRadius * 0.8;
  if (reach <= 0) return true;
  const cover = standingCover(world);
  if (coverCrossings(cover, from, dir, reach, world.tuning, 'bullet').length > 0) return false;
  // Room either side of the line too (aim error, leading a moving target): no rock or wall grazed
  // close by.
  const near = Math.min(reach, 200);
  for (const a of [-0.07, 0.07]) {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const r = { x: dir.x * c - dir.y * sn, y: dir.x * sn + dir.y * c };
    const q = { x: from.x + r.x * near, y: from.y + r.y * near };
    const walls = wallGrid(world.map.walls).along(from, r, near);
    if (walls.some((w) => segmentHitsRect(from.x, from.y, q.x, q.y, w))) return false;
    if (coverCrossings(cover, from, r, near, world.tuning, 'bullet').length > 0) return false;
  }
  return true;
}

/**
 * (Prototype) Where an advance really goes: in a Shield's lee if one is screening near; else
 * round the side (flankers), fanned out, hopping cover to cover.
 */
function tacticalApproach(
  world: World,
  s: SoldierState,
  ai: AiState,
  tp: Vec2,
  straight: Vec2,
  keep: number,
  tac: AiTactics,
  covered: boolean,
): Vec2 {
  if (s.drive) return straight;
  const salted = salt(world);
  if (tac.coordinate && (profileOf(s.roleId).flank ?? 0) < 0.7) {
    const spot = shieldLee(world, s, tp, salted);
    if (spot) return spot;
  }
  let goal = straight;
  const foe = ai.targetId ? soldierIndex(world.state.soldiers).get(ai.targetId) : undefined;
  const flank = ai.seekSight ? null : flankPoint(world, s, tp, keep, tac, salted, foe);
  if (flank && distance(s, flank) > 80) goal = flank;
  else if (tac.spacing > 0) goal = fanOut(world, s, s, goal, meters(tac.spacing) * 1.5, salted);
  const keen = tac.flank * (profileOf(s.roleId).flank ?? 0);
  if (tac.coverHops && (keen > 0 || !covered)) {
    const hop = coverHop(world, s, goal, tp, tac);
    if (hop) return hop;
  }
  return goal;
}

/** (2026-12, [D202]) Whether sides keep battlefield knowledge (tactics and the field on). */
function fieldOn(world: World): boolean {
  const t = world.tuning.ai.tactics;
  return (
    t.field.enabled &&
    (t.enabled || (world.map.squads ?? []).some((q) => q.skill?.tactics?.enabled))
  );
}

/** (Prototype) Its side's squad tactics, when switched on (`tuning.ai.tactics.enabled`). */
export function tacticsOf(world: World, s: SoldierState): AiTactics | null {
  const tac = skillOf(world, s).tactics;
  return tac?.enabled ? tac : null;
}

/** Chase only within the leash: a point beyond it is pulled back onto the leash circle. */
function clampToLeash(p: Vec2, home: Vec2, leash: number): Vec2 {
  const d = distance(p, home);
  if (d <= leash) return p;
  const k = leash / d;
  return { x: home.x + (p.x - home.x) * k, y: home.y + (p.y - home.y) * k };
}

function setDest(
  world: World,
  s: SoldierState,
  ai: AiState,
  dest: Vec2 | null,
  strategic = false,
): void {
  const tick = world.state.tick;
  if (!dest) {
    ai.dest = null;
    ai.path = null;
    return;
  }
  const prev = ai.dest;
  ai.dest = { x: dest.x, y: dest.y };
  if (ai.behavior === 'evade') {
    ai.path = [{ x: s.x, y: s.y }, ai.dest];
    ai.pathIdx = 1;
    return;
  }
  // (perf) Re-plan only when the destination really moved or the plan is stale; a failed search
  // (unreachable) also waits out the re-plan interval before trying again.
  const since = tick - ai.planTick;
  const minGap = secondsToTicks(world.tuning.ai.replanSeconds);
  const moved = !prev || distance(prev, dest) > REPLAN_MOVE;
  // A nudge (a step round a sandbag): the same plan, ending at the new spot, walked again.
  // (Only a real step: tiny shifts would make the plan follow every jitter of the soldier.)
  const nudge = () => {
    if (!ai.path || !prev || distance(prev, dest) < NUDGE_MIN) return;
    // A copy: plans can be shared (the path cache, snapshots), never edited in place.
    ai.path = [...ai.path.slice(0, -1), ai.dest!];
    ai.pathIdx = Math.min(ai.pathIdx, ai.path.length - 1);
  };
  if (since < minGap && (!moved || since < minGap / 4)) {
    nudge();
    return;
  }
  if (!moved && since < minGap * 3 && ai.path) {
    nudge();
    return;
  }
  ai.path =
    findPath(world, s, ai.dest, {
      ...(strategic ? {} : { maxLength: PATH_MAX_LENGTH }),
      vehicle: !!s.drive,
      ...pathCost(world, s, ai),
    }) ?? null;
  ai.pathIdx = 1;
  ai.planTick = tick;
}

/**
 * (2026-12, [D203]) The least exposed way: with the field on, a step costs more by the danger the
 * team senses there (`field.pathDanger`), and danger above its courage costs the most.
 */
function pathCost(
  world: World,
  s: SoldierState,
  ai: AiState,
): { extra?: (p: Vec2) => number; extraCap?: number; extraFixed?: boolean } {
  // (Issue #67) A vehicle takes the quickest way, not the shortest: roads, and round rocks.
  if (s.drive) return groundCost(world.map, footingOf(s.roleId)) ?? {};
  if (!fieldOn(world) || !tacticsOf(world, s)) return {};
  const ft = sideTuningFor(world, s);
  const w = ft.pathDanger;
  if (!(w > 0) || !world.state.heat?.teams[teamOf(s)]) return {};
  const cap = ft.pathDangerCap;
  const side = teamOf(s);
  const courage = ai.courage ?? Infinity;
  return {
    extra: (p) => {
      const d = dangerNear(world, side, p);
      return Math.min(cap, w * d + (d > courage ? cap : 0));
    },
    extraCap: cap,
  };
}

/**
 * A spot behind a cover piece (relative to `threat`) within `ai.coverSearchRadius`: the side of
 * the piece facing away from the threat, at the point nearest the soldier. Nearest spot wins.
 */
export function findCoverSpot(
  world: World,
  s: SoldierState,
  threat: Vec2,
  radius?: number,
): Vec2 | null {
  const t = world.tuning;
  const R = radius ?? t.ai.coverSearchRadius;
  const off = t.soldier.wallRadius + 6;
  let best: Vec2 | null = null;
  let bestD = Infinity;
  if (!s.drive) {
    for (const { kind, rect } of world.map.concealment ?? []) {
      if (kind !== 'trench') continue;
      const spot = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
      const d = distance(s, spot);
      if (d > R || d >= bestD || !isWalkable(world, spot, !!s.drive)) continue;
      if (distance(spot, threat) < distance(s, threat) - t.ai.coverAdvance) continue;
      best = spot;
      bestD = d;
    }
  }
  for (const c of standingCover(world)) {
    const r = c.rect;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (Math.abs(cx - s.x) > R + r.w / 2 || Math.abs(cy - s.y) > R + r.h / 2) continue;
    const dx = threat.x - cx;
    const dy = threat.y - cy;
    let spot: Vec2;
    if (Math.abs(dy) * r.w >= Math.abs(dx) * r.h) {
      // Threat above/below: stand on the far side along y.
      const x = Math.max(r.x + 6, Math.min(r.x + r.w - 6, s.x));
      spot = { x, y: dy < 0 ? r.y + r.h + off : r.y - off };
    } else {
      const y = Math.max(r.y + 6, Math.min(r.y + r.h - 6, s.y));
      spot = { x: dx < 0 ? r.x + r.w + off : r.x - off, y };
    }
    const d = distance(s, spot);
    if (d > R || d >= bestD || !isWalkable(world, spot, !!s.drive)) continue;
    // (PHASE17) Cover that guards you: not a dash toward the shooter to reach it, and the
    // cover really is between the spot and the shooter.
    if (distance(spot, threat) < distance(s, threat) - t.ai.coverAdvance) continue;
    if (!coveredFrom(world, spot, threat)) continue;
    best = spot;
    bestD = d;
  }
  return best;
}

/**
 * (PHASE17) A Shield's spot: just in front of the nearest friends (not other shields), on the
 * line to the threat, spread sideways per shield. Null with no friends near or no room.
 */
function screenSpot(world: World, s: SoldierState, threat: Vec2): Vec2 | null {
  const t = world.tuning.ai;
  const r2 = t.screenRadius ** 2;
  const friends = world.state.soldiers.filter(
    (a) =>
      a !== s &&
      a.alive &&
      a.ai &&
      a.team === s.team &&
      baseRole(a.roleId) !== 'shield' &&
      distanceSq(a, s) <= r2,
  );
  if (friends.length === 0) return null;
  const c = centroid(friends);
  const dx = threat.x - c.x;
  const dy = threat.y - c.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;
  const ux = dx / len;
  const uy = dy / len;
  let front = 0;
  for (const a of friends) front = Math.max(front, (a.x - c.x) * ux + (a.y - c.y) * uy);
  const ahead = Math.min(front + t.screenAhead, len - t.screenAhead);
  if (ahead <= 0) return null;
  const side = (hash01(`${salt(world)}${s.id}:screen`) - 0.5) * 140;
  const spot = { x: c.x + ux * ahead - uy * side, y: c.y + uy * ahead + ux * side };
  return isWalkable(world, spot, !!s.drive) ? spot : null;
}

/** (PHASE17) Where the danger is: the middle of the foes it can see nearby (null: none). */
function threatCentre(world: World, s: SoldierState, foes: readonly SoldierState[]): Vec2 | null {
  const r2 = world.tuning.ai.dangerRadius ** 2;
  let x = 0;
  let y = 0;
  let n = 0;
  for (const o of foes) {
    if (distanceSq(o, s) > r2) continue;
    x += o.x;
    y += o.y;
    n++;
  }
  return n ? { x: x / n, y: y / n } : null;
}

/**
 * (PHASE17) Where to fall back to, away from `threat`: the nearest cover that guards it (not
 * toward the shooter), else a rally point further from the threat than it is now, else behind
 * the nearest friends who are further back, else straight away. Never toward the threat.
 */
export function retreatSpot(
  world: World,
  s: SoldierState,
  ai: AiState,
  squad: SquadDef | undefined,
  foes: readonly SoldierState[],
  threat: Vec2,
): Vec2 {
  const t = world.tuning.ai;
  const here = distance(s, threat);
  const cover = findCoverSpot(world, s, threat);
  if (cover) return cover;
  if (squad?.rally?.length) {
    const away = squad.rally
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => distance(p, threat) > here + t.retreatMargin);
    if (away.length) {
      const i = bestRallyPoint(world, s, ai, squad, foes, 'flee', new Set(away.map((a) => a.i)));
      return pickSpot(world, s, squad.rally[i]!);
    }
  }
  const ux = (s.x - threat.x) / (here || 1);
  const uy = (s.y - threat.y) / (here || 1);
  // Friends further back (same side, within reach): get behind them.
  let fx = 0;
  let fy = 0;
  let n = 0;
  for (const a of world.state.soldiers) {
    if (a === s || !a.ai || !a.alive || a.team !== s.team) continue;
    if (distance(a, s) > t.retreatDistance * 2 || distance(a, threat) <= here) continue;
    fx += a.x;
    fy += a.y;
    n++;
  }
  const behind = n > 0 ? { x: fx / n + ux * 60, y: fy / n + uy * 60 } : null;
  if (behind && isWalkable(world, behind, !!s.drive)) return behind;
  for (let k = 1; k >= 0.25; k -= 0.25) {
    const p = { x: s.x + ux * t.retreatDistance * k, y: s.y + uy * t.retreatDistance * k };
    if (isWalkable(world, p, !!s.drive)) return p;
  }
  return { x: s.x, y: s.y };
}

// ---------- hits and routs (PHASE13) ----------

/**
 * (PHASE21) Something hit, or whizzed past, an AI soldier: it will react after a short delay
 * (`tuning.ai.hurtReactSeconds` / `nearMissReactSeconds`), not on the same tick. A whizz gives a
 * direction rather than a position: the guessed spot is off by up to `nearMissBearingError`
 * radians as seen from the soldier. Overwritten only by something sooner.
 */
function queueHear(
  world: World,
  targetId: string,
  byId: string,
  from?: Vec2,
  privateAi?: AiState,
): void {
  const idx = soldierIndex(world.state.soldiers);
  const victim = idx.get(targetId);
  const by = idx.get(byId);
  const ai = privateAi ?? victim?.ai;
  if (!victim || !ai || !victim.alive || !by || by.team === victim.team) return;
  const t = world.tuning.ai;
  const tick = world.state.tick;
  const at = tick + Math.max(1, secondsToTicks(from ? t.nearMissReactSeconds : t.hurtReactSeconds));
  const pending = ai.heard;
  if (pending && pending.at <= at) {
    // It's still taking in the last one: this one rattles it all the same (covering fire).
    const { everySeconds, nearMissSeconds, hitSeconds } = skillOf(world, victim).shake;
    if (tick - pending.counted >= secondsToTicks(everySeconds)) {
      pending.counted = tick;
      pending.more += from ? nearMissSeconds : hitSeconds;
    }
    return;
  }
  const more = pending?.more ?? 0;
  if (!from) {
    ai.heard = { at, by: byId, x: by.x, y: by.y, guessed: false, counted: tick, more };
    return;
  }
  const d = distance(victim, from);
  const err = (hash01(`${salt(world)}${victim.id}@${tick}:whizz`) * 2 - 1) * t.nearMissBearingError;
  const bearing = Math.atan2(from.y - victim.y, from.x - victim.x) + err;
  ai.heard = {
    at,
    by: byId,
    x: victim.x + Math.cos(bearing) * d,
    y: victim.y + Math.sin(bearing) * d,
    guessed: true,
    counted: tick,
    more,
  };
}

/** (2026-12, [D195]) Rattled for `seconds` more (stacking up to `shake.maxSeconds`). */
function shake(ai: AiState, tick: Tick, seconds: number, t: Tuning['ai']): void {
  const from = Math.max(tick, ai.rattledUntil ?? 0);
  ai.rattledUntil = Math.min(
    tick + secondsToTicks(t.shake.maxSeconds),
    from + secondsToTicks(seconds),
  );
}

/** (2026-12, [D195]) How shaken, 0..1 (a second or more left is fully). */
function shakenLevel(ai: AiState, tick: Tick): number {
  const left = (ai.rattledUntil ?? 0) - tick;
  return left <= 0 ? 0 : Math.min(1, left / secondsToTicks(1));
}

/**
 * The reaction itself (see `queueHear`): it now knows where the shot came from (and wakes), its
 * squad hears about it, and squadmates nearby may come to protect it.
 */
function hearHit(
  world: World,
  targetId: string,
  byId: string,
  from: Vec2,
  guessed: boolean,
  more: number,
  privateAi?: AiState,
): void {
  const idx = soldierIndex(world.state.soldiers);
  const victim = idx.get(targetId);
  const by = idx.get(byId);
  const ai = privateAi ?? victim?.ai;
  // (PHASE17) Any shooter of the other side (AI ones too: the arena), not friendly fire.
  if (!victim || !ai || !victim.alive || !by || by.team === victim.team) return;
  const tick = world.state.tick;
  ai.hurtTick = tick;
  if (!guessed) ai.hurtBy = { id: byId, tick };
  // (2026-12, [D195]) Rattled: a hit longer than a near miss.
  const sk = skillOf(world, victim);
  shake(ai, tick, (guessed ? sk.shake.nearMissSeconds : sk.shake.hitSeconds) + more, sk);
  // A guess never replaces a fresh sighting of the real thing.
  const sighted =
    ai.lastSeen && tick - ai.lastSeen.tick <= secondsToTicks(world.tuning.ai.thinkSeconds * 2);
  if (!(guessed && sighted)) ai.lastSeen = { x: from.x, y: from.y, tick, id: byId };
  if (!ai.awake) ai.awake = true;
  ai.nextThink = Math.min(ai.nextThink, tick + 1);
  if (privateAi) return;
  shareWithSquad(world, victim, ai);
  const r2 = world.tuning.ai.protectRadius ** 2;
  for (const o of world.state.soldiers) {
    const oa = o.ai;
    if (!oa || o === victim || !o.alive || oa.squad !== ai.squad) continue;
    if (distanceSq(o, victim) > r2) continue;
    oa.protectAlly = victim.id;
    oa.protectTick = tick;
  }
}

/**
 * (PHASE21) It reacts to what it heard, a beat after hearing it: enough heat wakes a dormant
 * soldier; more sends an idle one to where the sound seemed to come from; a lot raises its squad.
 * What it heard is only a guess, so none of this is a sighting (no target, no shot at it).
 */
function respondToHeat(world: World, s: SoldierState, ai: AiState): void {
  const heat = ai.heat;
  if (!heat) return;
  heat.reactAt = undefined;
  const t = world.tuning.senses;
  const tick = world.state.tick;
  const h = heatNow(world, heat, tick);
  if (h >= t.heat.wake && !ai.awake) {
    ai.awake = true;
    ai.nextThink = tick + 1 + stagger(salt(world) + s.id, 10);
  }
  if (!ai.awake) return;
  const spot = heat.spot;
  if (h >= t.heat.investigate && spot && !spot.used && !ai.targetId) {
    spot.used = true;
    ai.lastSeen = { x: spot.x, y: spot.y, tick };
    ai.nextThink = Math.min(ai.nextThink, tick + 1);
  }
  if (h >= t.heat.alarm) shareWithSquad(world, s, ai);
}

/** Share of a squad's starting strength still standing (HP of everyone it started with). */
function squadStrength(world: World, sq: SquadDef): { strength: number; alive: SoldierState[] } {
  const members = world.state.soldiers.filter((o) => o.ai?.origSquad === sq.id);
  if (members.length === 0) return { strength: 0, alive: [] };
  const alive = members.filter((o) => o.alive);
  const sum = alive.reduce((n, o) => n + o.hp / Math.max(1, fullHp(world.tuning, o)), 0);
  return { strength: sum / members.length, alive };
}

/**
 * A squad torn up below `ai.routStrength` falls back to the nearest squad still above
 * `ai.healthyStrength` and joins it: its soldiers defend (and roam) that squad's ground from
 * then on. Checked once a second, squads in map order.
 */
function checkRouts(world: World): void {
  const t = world.tuning.ai;
  const squads = world.map.squads ?? [];
  if (squads.length < 2) return;
  const strength = squads.map((sq) => ({ sq, ...squadStrength(world, sq) }));
  for (const r of strength) {
    const stay = r.alive.filter((o) => o.ai!.squad === r.sq.id);
    if (r.sq.order.kind === 'advance') continue; // ([D272]) it comes on, down to the last
    if (stay.length === 0 || r.strength >= t.routStrength) continue;
    const at = centroid(stay);
    let best: { sq: SquadDef; where: Vec2 } | null = null;
    let bestD = Infinity;
    for (const h of strength) {
      if (h === r || h.strength < t.healthyStrength) continue;
      const theirs = h.alive.filter((o) => o.ai!.squad === h.sq.id);
      if (theirs.length === 0) continue;
      const where = centroid(theirs);
      const d = distance(at, where);
      if (d < bestD) {
        bestD = d;
        best = { sq: h.sq, where };
      }
    }
    if (!best) continue;
    for (const o of stay) {
      const oa = o.ai!;
      oa.squad = best.sq.id;
      const a = hash01(`${o.id}:rout`) * Math.PI * 2;
      oa.home = { x: best.where.x + Math.cos(a) * 60, y: best.where.y + Math.sin(a) * 60 };
      oa.roamSpot = null;
      oa.roamIdx = undefined;
      oa.loiterUntil = undefined;
      oa.behavior = 'retreat';
      oa.behaviorSince = world.state.tick;
      oa.awake = true;
      oa.nextThink = world.state.tick + 1;
    }
  }
}

/**
 * (PHASE17) A wounded soldier that got away and healed back to `ai.regroupHp` ([D138]) joins the
 * best squad within `ai.regroupRadius`: more living soldiers, and one holding a capture point
 * counts extra (it reinforces what you still have to take). It patrols that squad's ground.
 */
function checkRegroups(world: World): void {
  const t = world.tuning.ai;
  const squads = world.map.squads ?? [];
  if (squads.length === 0) return;
  const living = new Map<string, SoldierState[]>();
  for (const o of world.state.soldiers) {
    if (!o.ai || !o.alive || o.ai.wounded) continue;
    const list = living.get(o.ai.squad) ?? [];
    list.push(o);
    living.set(o.ai.squad, list);
  }
  for (const s of world.state.soldiers) {
    const ai = s.ai;
    if (!ai || !s.alive || !ai.wounded) continue;
    if (s.hp < fullHp(world.tuning, s) * t.regroupHp) continue;
    let best: { sq: SquadDef; where: Vec2; score: number } | null = null;
    for (const sq of squads) {
      const them = living.get(sq.id);
      if (!them || them.length === 0) continue;
      const where = centroid(them);
      const d = distance(s, where);
      if (d > t.regroupRadius) continue;
      const score = them.length + (sq.capturePointId ? 3 : 0) - d / 1000;
      if (!best || score > best.score) best = { sq, where, score };
    }
    ai.wounded = false;
    ai.fellBack = false;
    ai.shakenUntil = undefined;
    if (!best) continue;
    ai.squad = best.sq.id;
    const a = hash01(`${s.id}:regroup@${world.state.tick}`) * Math.PI * 2;
    ai.home = { x: best.where.x + Math.cos(a) * 60, y: best.where.y + Math.sin(a) * 60 };
    ai.roamSpot = null;
    ai.roamIdx = undefined;
    ai.loiterUntil = undefined;
    ai.behaviorSince = world.state.tick;
    ai.nextThink = world.state.tick + 1;
  }
}

/**
 * (PHASE17) A soldier's AI skill ([D142]): the tuning's, with its squad's `skill` on top (the
 * arena's HUMAN / CPU presets).
 */
/** (PHASE17) The arena's per-fight hash salt ([D142]): '' everywhere else (no change). */
function salt(world: World): string {
  return world.map.aiSeed !== undefined ? `${world.map.aiSeed}/` : '';
}

export function skillOf(world: World, s: SoldierState): Tuning['ai'] {
  const id = s.ai?.origSquad;
  const sq = id ? (world.map.squads ?? []).find((q) => q.id === id) : undefined;
  return sq?.skill ? { ...world.tuning.ai, ...sq.skill } : world.tuning.ai;
}

/**
 * (PHASE18) Its original squad holds its post (`SquadDef.hold`). ([D272]) One that has to `advance`
 * there first holds it from the moment it arrives.
 */
function holdsPost(world: World, ai: AiState, s: Vec2): boolean {
  const id = ai.origSquad ?? ai.squad;
  const sq = (world.map.squads ?? []).find((q) => q.id === id);
  if (!sq?.hold) return false;
  const end = sq.order.kind === 'advance' ? sq.order.route.at(-1) : undefined;
  return !end || distance(s, end) < 10; // right at it: a nest is small
}

function centroid(ss: readonly SoldierState[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const o of ss) {
    x += o.x;
    y += o.y;
  }
  return { x: x / ss.length, y: y / ss.length };
}

// ---------- rally points (PHASE13, [Q54]) ----------

/**
 * (2026-12, [D199]) The rally points it has borrowed, if any. Out of its own leash with no foe in
 * mind: it joins the nearest friendly squad's points closer than its own, for
 * `chase.borrowSeconds`; then it heads home (and won't borrow again until it is back).
 */
function borrowedRally(
  world: World,
  s: SoldierState,
  ai: AiState,
  posts: readonly Vec2[],
  leash: number,
  busy: boolean,
  chase: AiTactics['chase'],
): readonly Vec2[] | null {
  const tick = world.state.tick;
  const near = (pts: readonly Vec2[]) => Math.min(...pts.map((h) => distance(s, h)));
  const home = near(posts);
  if (home <= leash) {
    delete ai.borrow;
    return null;
  }
  const b = ai.borrow;
  if (b && 'squad' in b) {
    if (tick < b.until) return squadById(world, b.squad)?.rally ?? null;
    ai.borrow = { home: true };
    return null;
  }
  if (b || busy || !s.ai) return null;
  let best: SquadDef | null = null;
  let bestD = home;
  for (const q of world.map.squads ?? []) {
    if (q.id === ai.squad || !q.rally?.length || q.team !== squadOf(world, ai)?.team) continue;
    const d = near(q.rally);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  if (!best) return null;
  ai.borrow = { squad: best.id, until: tick + secondsToTicks(chase.borrowSeconds) };
  return best.rally!;
}

/** (2026-12, [D199]) On borrowed rally points: go to the nearest and wait there. */
function lentDest(world: World, s: SoldierState, ai: AiState, pts: readonly Vec2[]): Vec2 | null {
  let best = pts[0]!;
  for (const p of pts) if (distance(s, p) < distance(s, best)) best = p;
  if (distance(s, best) <= arriveRadius(s, 60)) return null;
  ai.roamSpot ??= pickSpot(world, s, best);
  if (distance(ai.roamSpot, best) > 200) ai.roamSpot = pickSpot(world, s, best);
  return ai.roamSpot;
}

function squadById(world: World, id: string): SquadDef | undefined {
  return (world.map.squads ?? []).find((q) => q.id === id);
}

function squadOf(world: World, ai: AiState): SquadDef | undefined {
  return (world.map.squads ?? []).find((q) => q.id === ai.squad);
}

function loiterTicks(id: string, tick: Tick, rp: RoamProfile): Tick {
  const [lo, hi] = rp.loiter;
  return tick + secondsToTicks(lo + (hi - lo) * hash01(`${id}@${tick}:loiter`));
}

/**
 * The roaming state machine: loiter, pick the best rally point, walk to a spot near it, loiter.
 * Returns where to go (null = stay). A squad under attack interrupts loitering for those who help.
 */
function roamDest(
  world: World,
  s: SoldierState,
  ai: AiState,
  squad: SquadDef,
  ours: readonly SoldierState[],
): Vec2 | null {
  const tick = world.state.tick;
  const rp = profileOf(s.roleId).roam;
  const pts = squad.rally!;
  if (ai.loiterUntil === undefined) {
    // Moving: arrived, or no way there?
    const spot = ai.roamSpot ?? pts[ai.roamIdx ?? 0]!;
    // A path search that failed leaves no path: settle here instead of standing in limbo.
    const stuck = ai.dest !== null && ai.path === null;
    if (distance(s, spot) <= arriveRadius(s, 28) || stuck) {
      ai.loiterUntil = loiterTicks(s.id, tick, rp);
      ai.reinforce = false;
      ai.roamSpot = null;
      return null;
    }
    return spot;
  }
  const helpNeeded =
    !ai.wounded &&
    rp.assist > 0 &&
    !ai.reinforce &&
    pts.some((p, i) => i !== ai.roamIdx && pointAttacked(world, p));
  if (tick < ai.loiterUntil && !helpNeeded) return null;
  // (Prototype) A squad with tactics moves as one: its leader picks the point (once most of the
  // squad has caught up), the rest follow it there, so they meet the enemy together.
  const tac = tacticsOf(world, s);
  if (tac?.cohesion && !ai.wounded) {
    const team = world.state.soldiers.filter(
      (o) => o.ai && o.ai.squad === ai.squad && isEligible(o) && !o.drive,
    );
    const leader = team[0];
    if (leader && leader !== s && leader.ai!.roamIdx !== undefined) {
      const li = leader.ai!.roamIdx;
      ai.roamIdx = li;
      ai.roamSpot = pickSpot(world, s, pts[li]!);
      ai.loiterUntil = undefined;
      return ai.roamSpot;
    }
    if (leader === s && team.length > 1) {
      const near = team.filter((o) => distance(o, s) <= meters(tac.cohesionMeters)).length;
      if (near < Math.ceil(team.length * 0.6)) {
        ai.loiterUntil = tick + secondsToTicks(1);
        return null;
      }
    }
  }
  // (PHASE13) The wounded pick points like they flee: friends, away from the fight.
  const i = bestRallyPoint(world, s, ai, squad, ours, ai.wounded ? 'flee' : 'roam');
  const here = ai.roamIdx === i && distance(s, pts[i]!) < 150;
  ai.roamIdx = i;
  if (here) {
    ai.loiterUntil = loiterTicks(s.id, tick, rp);
    return null;
  }
  ai.reinforce = !ai.wounded && rp.assist > 0 && pointAttacked(world, pts[i]!);
  ai.roamSpot = pickSpot(world, s, pts[i]!);
  ai.loiterUntil = undefined;
  return ai.roamSpot;
}

/** Scores every rally point for this soldier; `flee` is the retreat version. */
export function bestRallyPoint(
  world: World,
  s: SoldierState,
  ai: AiState,
  squad: SquadDef,
  ours: readonly SoldierState[],
  mode: 'roam' | 'flee',
  /** (PHASE17) Only these rally points (default: all). */
  allowed?: ReadonlySet<number>,
): number {
  const tick = world.state.tick;
  const rp = profileOf(s.roleId).roam;
  const pts = squad.rally!;
  const ys = pts.map((p) => p.y);
  const minY = Math.min(...ys);
  const spanY = Math.max(...ys) - minY;
  let best = allowed ? Math.min(...allowed) : 0;
  let bestScore = -Infinity;
  pts.forEach((p, i) => {
    if (allowed && !allowed.has(i)) return;
    const d = distance(s, p);
    const danger = dangerAt(world, p, ours);
    const attacked = pointAttacked(world, p) ? 1 : 0;
    const crowd = crowdAt(world, s, ai, p, i);
    const cover = coverAt(world, p);
    // The front is where we attack from: down the map (higher y).
    const rear = spanY > 1 ? (spanY - (p.y - minY)) / spanY : 0;
    const jitter = hash01(`${s.id}@${tick}:rally${i}`) - 0.5;
    let score: number;
    if (mode === 'flee') {
      score = -2 * danger - attacked - 0.4 * crowd + 0.5 * rear + 0.4 * cover + 0.3 * jitter;
      score -= Math.min(1, d / 1200) * 0.3;
    } else {
      score =
        rp.travel * Math.min(1, d / 1000) +
        (i === ai.roamIdx && d < 150 ? rp.stay : 0) +
        rp.danger * danger +
        rp.assist * attacked -
        rp.crowd * crowd +
        rp.cover * cover +
        rp.rear * rear +
        rp.jitter * jitter;
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** Our soldiers' threat near a point, 0..1 (distance-weighted, capped). */
function dangerAt(world: World, p: Vec2, ours: readonly SoldierState[]): number {
  const R = world.tuning.ai.dangerRadius;
  let sum = 0;
  for (const o of ours) {
    const d = distance(o, p);
    if (d < R) sum += profileOf(o.roleId).threat * (1 - d / R);
  }
  return Math.min(1, sum / 3);
}

/** Its side is fighting there: an enemy soldier near the point was hurt recently. */
function pointAttacked(world: World, p: Vec2): boolean {
  const t = world.tuning.ai;
  const since = world.state.tick - secondsToTicks(t.attackedSeconds);
  const r2 = t.allyRadius * t.allyRadius;
  return world.state.soldiers.some(
    (a) => a.ai && a.alive && a.ai.hurtTick >= since && distanceSq(a, p) <= r2,
  );
}

/** How many others of its side are at (or heading to) the point, 0..1+. */
function crowdAt(world: World, s: SoldierState, ai: AiState, p: Vec2, i: number): number {
  let n = 0;
  for (const a of world.state.soldiers) {
    if (a === s || !a.ai || !a.alive || a.team !== s.team) continue;
    const going = a.ai.squad === ai.squad && a.ai.roamIdx === i;
    if (going || distanceSq(a, p) <= 120 * 120) n++;
  }
  return n / 2;
}

/** Standing cover around a point, 0..1. */
function coverAt(world: World, p: Vec2): number {
  let n = 0;
  for (const c of coverGrid(standingCover(world)).near(p, 160)) {
    const r = c.rect;
    const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
    const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
    if (dx * dx + dy * dy <= 160 * 160) n++;
  }
  return Math.min(1, n / 2);
}

/**
 * A spot near a rally point, not the point itself: walkable, spaced from others of its side
 * (where they are and where they're going), behind cover from the front if it can, clear of
 * vehicles. Vehicles just take the point.
 */
export function pickSpot(world: World, s: SoldierState, p: Vec2): Vec2 {
  if (s.drive) return p;
  const t = world.tuning.ai;
  const space = t.roamSpacing;
  const rp = profileOf(s.roleId).roam;
  const turn = hash01(`${s.id}@${world.state.tick}:spot`) * Math.PI * 2;
  const cands: Vec2[] = [p];
  for (const [r, n] of [
    [48, 8],
    [96, 8],
  ] as const) {
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * Math.PI * 2;
      cands.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
    }
  }
  const others: Vec2[] = [];
  for (const a of world.state.soldiers) {
    if (a === s || !a.ai || !a.alive || a.team !== s.team) continue;
    others.push(a);
    if (a.ai.roamSpot) others.push(a.ai.roamSpot);
  }
  const vehicles = world.state.soldiers.filter((a) => a.ai && a.alive && a.drive);
  let best = p;
  let bestScore = -Infinity;
  for (const c of cands) {
    if (!isWalkable(world, c, !!s.drive)) continue;
    let score = -distance(c, p) / 200;
    for (const o of others) {
      const d = distance(c, o);
      if (d < space) score -= ((space - d) / space) * 1.5;
    }
    for (const v of vehicles) if (distance(c, v) < 110) score -= 1;
    if (coveredFrom(world, c, { x: c.x, y: c.y + 400 })) score += 0.4 + 0.6 * Math.max(0, rp.cover);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Is there standing cover close in front of `p` toward `threat` (within ~70 units)? */
export function coveredFrom(
  world: World,
  p: Vec2 & { drive?: SoldierState['drive'] },
  threat: Vec2,
): boolean {
  if (!p.drive && trenchAt(world.map.concealment, p)) return true;
  const dx = threat.x - p.x;
  const dy = threat.y - p.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return false;
  const reach = Math.min(70, len);
  const ex = p.x + (dx / len) * reach;
  const ey = p.y + (dy / len) * reach;
  return coverGrid(standingCover(world))
    .near(p, reach)
    .some((c) => segmentHitsRect(p.x, p.y, ex, ey, c.rect));
}

function segmentHitsRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: { x: number; y: number; w: number; h: number },
): boolean {
  // Liang–Barsky clip.
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const edges: [number, number][] = [
    [-dx, x0 - r.x],
    [dx, r.x + r.w - x0],
    [-dy, y0 - r.y],
    [dy, r.y + r.h - y0],
  ];
  for (const [pp, q] of edges) {
    if (pp === 0) {
      if (q < 0) return false;
    } else {
      const u = q / pp;
      if (pp < 0) t0 = Math.max(t0, u);
      else t1 = Math.min(t1, u);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** Others of its side within `r`. */
/**
 * (2026-12) Second rank: with enough healthy squadmates near, a spot a few metres behind them
 * (away from the threat, or on its own side of them with none known); null without the group.
 */
function rankSpot(world: World, s: SoldierState, threat: Vec2 | null, tac: AiTactics): Vec2 | null {
  const r2 = meters(tac.secondRankJoinMeters) ** 2;
  const near: SoldierState[] = [];
  for (const a of world.state.soldiers) {
    if (a === s || !a.ai || a.team !== s.team || !isEligible(a) || a.drive) continue;
    if (a.ai.wounded || distanceSq(a, s) > r2) continue;
    near.push(a);
  }
  if (near.length < tac.secondRankHealthy) return null;
  // The nearest few: the group it tags along with (not the squad spread over the streets).
  near.sort((a, b) => distanceSq(a, s) - distanceSq(b, s) || a.id.localeCompare(b.id));
  const group = near.slice(0, tac.secondRankHealthy + 1);
  let cx = 0;
  let cy = 0;
  for (const a of group) {
    cx += a.x;
    cy += a.y;
  }
  cx /= group.length;
  cy /= group.length;
  const back = meters(tac.secondRankMeters);
  let dx: number;
  let dy: number;
  if (threat) {
    dx = cx - threat.x;
    dy = cy - threat.y;
  } else {
    dx = s.x - cx;
    dy = s.y - cy;
    if (Math.hypot(dx, dy) <= back) return { x: s.x, y: s.y };
  }
  const len = Math.hypot(dx, dy) || 1;
  return { x: cx + (dx / len) * back, y: cy + (dy / len) * back };
}

/**
 * (2026-12) Out of combat, which way cover should face: where it last saw a foe, else where its
 * team spotted foes lately, else ahead (the way it faces).
 */
function idleToward(world: World, s: SoldierState, ai: AiState): Vec2 {
  if (ai.lastSeen) return ai.lastSeen;
  const t = teamThreat(world, teamOf(s));
  if (t) return t;
  return { x: s.x + Math.cos(s.facing) * meters(10), y: s.y + Math.sin(s.facing) * meters(10) };
}

/**
 * (2026-12) Slower squads: a wounded squadmate within reach is behind it (further from the
 * threat, or with none known, further from where it's going).
 */
function hurtMateBehind(world: World, s: SoldierState, ai: AiState, tac: AiTactics): boolean {
  const r2 = meters(tac.squadPaceMeters) ** 2;
  const ref = ai.lastSeen ?? ai.dest;
  for (const a of world.state.soldiers) {
    if (a === s || !a.ai?.wounded || a.team !== s.team || !isEligible(a) || a.drive) continue;
    if (distanceSq(a, s) > r2) continue;
    if (!ref || distanceSq(a, ref) > distanceSq(s, ref)) return true;
  }
  return false;
}

function alliesNear(world: World, s: SoldierState, r: number): number {
  const r2 = r * r;
  let n = 0;
  for (const a of world.state.soldiers) {
    if (a !== s && a.ai && a.team === s.team && isEligible(a) && distanceSq(a, s) <= r2) n++;
  }
  return n;
}

// ---------- execution ----------

/** Facing within this of where it means to look counts as being round (radians). */
const ROUND = 0.02;

/**
 * ([D221]) One tick of an AI soldier on foot turning to look along `want`: at most
 * `ai.turnDegreesPerSecond`. `wobble` (its aim's error) comes on top. Vehicles and mounted guns
 * have turn speeds of their own.
 */
function turnBody(
  world: World,
  s: SoldierState,
  ai: AiState,
  want: number,
  wobble: number,
): { aim: number; round: boolean } {
  const rate = (world.tuning.ai.turnDegreesPerSecond * Math.PI) / 180;
  if (rate <= 0 || s.drive || s.arcCenter !== undefined) {
    delete ai.turn;
    return { aim: want + wobble, round: true };
  }
  // Something else turned it (a mount it just left): go on from there.
  const last = ai.turn;
  const from = last && Math.abs(wrapAngle(s.facing - last.faced)) < ROUND ? last.look : s.facing;
  const off = wrapAngle(want - from);
  const step = rate * DT;
  const round = Math.abs(off) <= step + ROUND;
  const look = round ? want : wrapAngle(from + Math.sign(off) * step);
  const aim = look + wobble;
  ai.turn = { look, faced: aim };
  return { aim, round };
}

/** ([D296]) Beaten: it runs for the way out and leaves the map (`world/retreat.ts`). */
function fallBack(world: World, s: SoldierState, ai: AiState): SoldierInput {
  const way = wayOut(world, s);
  if (!way) return { ...IDLE_INPUT, aim: s.facing };
  if (ai.leavingBy === undefined) {
    const near = way.map((p) => distance(s, p));
    ai.leavingBy = near.indexOf(Math.min(...near));
    ai.behavior = 'retreat';
    ai.awake = true;
    ai.targetId = null;
    ai.path = null;
    ai.dest = null;
    ai.planTick = -9999;
  }
  while (ai.leavingBy < way.length - 1 && distance(s, way[ai.leavingBy]!) < meters(3)) {
    ai.leavingBy++;
  }
  if ((world.state.tick + stagger(s.id, 15)) % 15 === 0 || !ai.path) {
    setDest(world, s, ai, way[ai.leavingBy]!, true);
  }
  let move = followPath(s, ai);
  const walking = move.x !== 0 || move.y !== 0;
  if (s.drive) {
    if (walking) move = giveWay(world, s, move);
  } else move = steerClearOfFire(world, s, move)?.move ?? move;
  const want = walking ? Math.atan2(move.y, move.x) : s.facing;
  return {
    ...IDLE_INPUT,
    move,
    aim: s.drive ? want : turnBody(world, s, ai, want, 0).aim,
    ...(walking && !s.drive && world.tuning.ai.sprints ? { sprint: true } : {}),
  };
}

/**
 * ([D254]) Asleep, with none of the other side anywhere near: it walks its rounds and looks where
 * it's going. No looking for targets, no covering fire: nobody is there to see the difference.
 */
function stroll(world: World, s: SoldierState, ai: AiState): SoldierInput {
  if (s.drive) return execute(world, s, ai); // giving way to other vehicles is in there
  const pace = ai.reinforce ? 1 : profileOf(s.roleId).roam.walk;
  let move: Vec2 = { x: 0, y: 0 };
  let sprint = false;
  if (!holdsPost(world, ai, s)) {
    const step = followPath(s, ai);
    move = { x: step.x * pace, y: step.y * pace };
    if (tacticsOf(world, s)?.avoidMines && world.map.mines?.length) {
      const round = roundMines(world, s, move);
      move = round.move;
      sprint = round.flee && world.tuning.ai.sprints;
    }
    const clear = steerClearOfFire(world, s, move);
    if (clear) {
      move = clear.move;
      sprint ||= clear.run && world.tuning.ai.sprints;
    }
  }
  const walking = move.x !== 0 || move.y !== 0;
  const want = walking ? Math.atan2(move.y, move.x) : ai.homeFacing;
  return {
    ...IDLE_INPUT,
    move,
    aim: turnBody(world, s, ai, want, 0).aim,
    ...(sprint ? { sprint } : {}),
  };
}

/** Round the mines it knows of; straight away from one that's about to go off (`flee`). */
function roundMines(world: World, s: SoldierState, move: Vec2): { move: Vec2; flee: boolean } {
  const { push, armed } = mineDanger(world, s);
  if (armed) {
    const dx = s.x - armed.x;
    const dy = s.y - armed.y;
    const l = Math.hypot(dx, dy) || 1;
    return { move: { x: dx / l, y: dy / l }, flee: true };
  }
  const ml = Math.hypot(move.x, move.y);
  if (ml === 0 || (push.x === 0 && push.y === 0)) return { move, flee: false };
  const mx = move.x / ml + push.x;
  const my = move.y / ml + push.y;
  const l = Math.hypot(mx, my) || 1;
  return { move: { x: (mx / l) * ml, y: (my / l) * ml }, flee: false };
}

/** The way to its next waypoint (unit length, shorter just before it), or none. */
function followPath(s: SoldierState, ai: AiState): Vec2 {
  if (!ai.path || ai.pathIdx >= ai.path.length) return { x: 0, y: 0 };
  const arrive = arriveRadius(s, BEHAVIOR_ARRIVE);
  while (ai.pathIdx < ai.path.length && distance(s, ai.path[ai.pathIdx]!) <= arrive) {
    ai.pathIdx++;
  }
  const wp = ai.path[ai.pathIdx];
  if (!wp) return { x: 0, y: 0 };
  const dx = wp.x - s.x;
  const dy = wp.y - s.y;
  const len = Math.hypot(dx, dy);
  const k = len > 0 ? Math.min(1, len / 2.5) / len : 0;
  return { x: dx * k, y: dy * k };
}

/**
 * ([D256]) Nobody in sight, but someone in its squad's `fireZone`: where a Machine Gunner's sweep
 * points now. (Mortars need someone to see for them, `spottedFor`.)
 */
function zoneFire(
  world: World,
  s: SoldierState,
  ai: AiState,
): { aim: number; distance: number; fire: boolean } | null {
  const zone = squadById(world, ai.origSquad ?? ai.squad)?.fireZone;
  if (!zone || gunOf(s, world.tuning) !== 'mg') return null;
  if (
    !world.state.soldiers.some((o) => o.team !== s.team && isEligible(o) && rectContains(zone, o))
  ) {
    return null;
  }
  const tick = world.state.tick;
  const t = world.tuning.ai.zone;
  const arc = (t.sweepDegrees * Math.PI) / 360;
  const at = (aim: number, d: number) => ({
    x: s.x + Math.cos(aim) * d,
    y: s.y + Math.sin(aim) * d,
  });
  const roll = (key: string) => hash01(`${salt(world)}${s.id}:${key}`);
  // Placed looking the wrong way, it covers its ground all the same.
  const mid = { x: zone.x + zone.w / 2, y: zone.y + zone.h / 2 };
  const toMid = Math.atan2(mid.y - s.y, mid.x - s.x);
  const away = !rectContains(zone, s) && Math.abs(wrapAngle(toMid - ai.homeFacing)) > Math.PI / 2;
  const facing = away ? toMid : ai.homeFacing;
  const bursting = () => {
    const cycle = secondsToTicks(t.burstSeconds + t.pauseSeconds);
    return (tick + Math.floor(roll('burst') * cycle)) % cycle < secondsToTicks(t.burstSeconds);
  };
  // ([D300]) It lost sight of someone: a heavy gun sprays round where they were, cover and all.
  const lost = ai.targetId ? soldierIndex(world.state.soldiers).get(ai.targetId) : undefined;
  const seen = lost && isEligible(lost) ? ai.lastSeen : null;
  const hmg = world.tuning.heavyGuns.mg;
  if (
    s.heavyGuns &&
    seen &&
    tick - seen.tick <= secondsToTicks(hmg.searchSeconds) &&
    rectContains(zone, seen)
  ) {
    const d = distance(s, seen);
    const wide = Math.atan2(hmg.searchRadius, d);
    const swing = Math.sin(
      (tick / secondsToTicks(hmg.sprayWaveSeconds) + roll('spray')) * Math.PI * 2,
    );
    return {
      aim: Math.atan2(seen.y - s.y, seen.x - s.x) + swing * wide,
      distance: d,
      fire: bursting(),
    };
  }
  const sweep = secondsToTicks(t.sweepSeconds);
  const phase = tick / sweep + roll('sweep');
  const aim = facing + Math.sin(phase * Math.PI * 2) * arc;
  const d = weaponRange(world, s);
  return { aim, distance: d, fire: bursting() && rectContains(zone, at(aim, d)) };
}

function execute(world: World, s: SoldierState, ai: AiState, pilot = false): SoldierInput {
  const tick = world.state.tick;
  const target = ai.targetId ? soldierIndex(world.state.soldiers).get(ai.targetId) : undefined;
  const candidate = target && isEligible(target) && target.team !== s.team ? target : undefined;
  const visibility = candidate ? perceivedVisibility(world, s, candidate) : 1;
  // A soldier settling in to shoot (a Sniper going prone) keeps the target it engaged until its
  // first shot, even if that target has since gone to ground: it gets a shot off.
  const setupShot =
    ai.behavior === 'engage' &&
    s.stance !== undefined &&
    s.stance !== 'braced' &&
    (s.lastFiredTick ?? -1) < ai.behaviorSince &&
    tick - ai.behaviorSince < secondsToTicks(world.tuning.ai.setupShotSeconds);
  // ([D220]) Out of its sight (behind a wall, behind its back) it doesn't follow the target.
  const reach = sightRangeOf(world, s) * edgeReach(world);
  const live =
    candidate &&
    (setupShot || !ai.lost) &&
    distance(s, candidate) <= reach * (setupShot ? 1 : visibility)
      ? candidate
      : undefined;
  const aimAt: Vec2 | null = live ? live : ai.lastSeen;
  let move = followPath(s, ai);
  let aim: number;
  /** Where it means to look: `aim` without its errors. */
  let clean: number;
  let aimDistance: number | undefined;
  // (Prototype) Its target's recent velocity, per tick (smoothed), for leading shots.
  if (live) {
    const tr = ai.track;
    if (tr && tr.id === live.id && tick - tr.tick === 1) {
      tr.vx = tr.vx * 0.6 + (live.x - tr.x) * 0.4;
      tr.vy = tr.vy * 0.6 + (live.y - tr.y) * 0.4;
      tr.x = live.x;
      tr.y = live.y;
      tr.tick = tick;
    } else ai.track = { id: live.id, x: live.x, y: live.y, tick, vx: 0, vy: 0 };
  }
  if (aimAt) {
    // (PHASE12-d) A rocket or shell leads a moving vehicle so it meets it.
    const proj = roleDef(s.roleId).weapon;
    let at: Vec2 = aimAt;
    if (live?.drive && (proj === 'rocket' || proj === 'shell')) {
      const v = live.drive.speed / 60;
      at = leadPoint(
        s,
        live,
        { x: Math.cos(live.facing) * v, y: Math.sin(live.facing) * v },
        world.tuning[proj].speed / 60,
      );
    }
    const tacAim = tacticsOf(world, s);
    // (2026-12, [D196]) Lead a soldier on the move, by a share of how it has been moving (and
    // by the shot's speed): the harder the AI, the more.
    const lead = skillOf(world, s).leadShare;
    const speed = projectileSpeed(world, s);
    if (lead > 0 && speed > 0 && live && !live.drive) {
      const tr = ai.track;
      if (tr && tr.id === live.id && tick - tr.tick <= 2 && (tr.vx !== 0 || tr.vy !== 0)) {
        at = leadPoint(s, live, { x: tr.vx * lead, y: tr.vy * lead }, speed / 60);
      }
    }
    // ([D313]) A sniper goes for the head; everyone else for the body.
    if (live) {
      const spot =
        (gunOf(s, world.tuning) === 'sniper' && headOf(world.tuning, live)) ||
        bodyOf(world.tuning, live);
      at = { x: at.x + spot.x - live.x, y: at.y + spot.y - live.y };
    }
    // (Prototype) On its tripod a Machine Gunner holds its aim steady.
    const steady = tacAim && s.stance === 'deployed' ? tacAim.mountedAimScale : 1;
    aim = Math.atan2(at.y - s.y, at.x - s.x);
    clean = aim;
    // The live pilot's tactical heading is clean; player auto-attack supplies the actual aim.
    if (!pilot) {
      aim += ai.aimErr * steady;
      // (2026-12, [D195]) Rattled: wilder for a while.
      const rattled = shakenLevel(ai, tick);
      if (rattled > 0) {
        aim +=
          (hash01(`${salt(world)}${s.id}@${tick}:shaken`) * 2 - 1) *
          skillOf(world, s).shake.aimError *
          rattled;
      }
      if (live)
        aim += concealmentAimError(
          world.tuning,
          visibility,
          `${salt(world)}${s.id}@${tick}:concealment`,
        );
      // (07-e) Moving targets are harder to hit ([D50]): jitter that grows with their speed.
      if (live && live.moveFrac > 0) {
        const jitter = hash01(`${salt(world)}${s.id}@${tick}:moving`) * 2 - 1;
        // (PHASE12-a) Much worse with a sniper rifle ([D59]).
        const extra =
          gunOf(s, world.tuning) === 'sniper' ? world.tuning.sniper.movingTargetAimError : 0;
        aim += jitter * (skillOf(world, s).movingTargetError + extra) * live.moveFrac;
      }
      // ([D300]) A heavy machine gun sprays: its fire swings to and fro across the target.
      if (live && s.heavyGuns && gunOf(s, world.tuning) === 'mg') {
        const { sprayDegrees, sprayWaveSeconds } = world.tuning.heavyGuns.mg;
        const wave =
          tick / secondsToTicks(sprayWaveSeconds) + hash01(`${salt(world)}${s.id}:spray`);
        aim += Math.sin(wave * Math.PI * 2) * ((sprayDegrees * Math.PI) / 180);
      }
      // (PHASE16) Worse at range than the player ([D132]).
      if (live && skillOf(world, s).distanceAimError > 0) {
        const jitter = hash01(`${salt(world)}${s.id}@${tick}:range`) * 2 - 1;
        aim += (jitter * skillOf(world, s).distanceAimError * distance(s, live) * steady) / 500;
      }
      // (PHASE12-a) Rockets are very inaccurate against people ([D62]); (PHASE12-b) shells a bit.
      const heavy = roleDef(s.roleId).weapon;
      const vehicleTarget = !!live?.drive;
      if (live && !vehicleTarget && (heavy === 'rocket' || heavy === 'shell')) {
        aim +=
          (hash01(`${salt(world)}${s.id}@${tick}:rocket`) * 2 - 1) *
          world.tuning[heavy].soldierAimError;
      }
    }
    aimDistance = distance(s, aimAt);
  } else if (move.x !== 0 || move.y !== 0) {
    aim = clean = Math.atan2(move.y, move.x);
  } else if (ai.behavior === 'hold' && resting(ai, tick)) {
    // Watching where that one came from.
    aim = clean = Math.atan2(ai.felled!.y - s.y, ai.felled!.x - s.x);
  } else if (ai.behavior === 'hold' || ai.behavior === 'roam') {
    aim = clean = ai.homeFacing;
  } else {
    aim = clean = ai.turn?.look ?? s.facing;
  }
  // (PHASE18) A squad that holds its post never moves (a gun nest in basic training).
  if (holdsPost(world, ai, s)) move = { x: 0, y: 0 };
  const tac = tacticsOf(world, s);
  // (PHASE13) Roaming is a walk, not a run (unless going to help).
  if (ai.behavior === 'roam' && !ai.reinforce) {
    const pace = profileOf(s.roleId).roam.walk;
    move = { x: move.x * pace, y: move.y * pace };
  }

  let fire = false;
  // (PHASE17) Covering fire ([D146]): shot at recently by someone it can't see (or no longer
  // sees), it fires at where the shots came from, if that's within its bullets' reach.
  const t17 = skillOf(world, s);
  // (2026-12) Off with tactics by default (`tactics.returnFire`): the heat map and supporting
  // fire do this, without the volleys at empty walls a wrong guess used to start.
  const suppressing =
    (!tac || tac.returnFire) &&
    !live &&
    !!ai.lastSeen &&
    tick - ai.hurtTick <= secondsToTicks(t17.suppressSeconds) &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat' &&
    !!gunOf(s, world.tuning) &&
    distance(s, ai.lastSeen) <= weaponRange(world, s) * t17.suppressReach;
  if (suppressing) {
    const jitter = hash01(`${salt(world)}${s.id}@${tick}:suppress`) * 2 - 1;
    aim += jitter * t17.suppressAimError;
    const on = secondsToTicks(t17.burstSeconds);
    const off = secondsToTicks(Math.max(t17.burstPauseSeconds, 0.6));
    const phase =
      (tick + Math.floor(hash01(`${salt(world)}${s.id}:burst`) * (on + off))) % (on + off);
    fire = phase < on;
  }
  // (Prototype) Covering fire: nothing of its own in view, it fires at what a squadmate nearby is
  // fighting (in reach, nothing in the way), so a foe pinning one of them takes fire from several.
  if (
    !fire &&
    !live &&
    tac?.supportFire &&
    !!gunOf(s, world.tuning) &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat'
  ) {
    const spot = mateTarget(world, s);
    if (
      spot &&
      distance(s, spot) <= weaponRange(world, s) * t17.suppressReach &&
      hasLineOfSight(world, s, spot, 'enemy', s.id)
    ) {
      const jitter = hash01(`${salt(world)}${s.id}@${tick}:support`) * 2 - 1;
      clean = Math.atan2(spot.y - s.y, spot.x - s.x);
      aim = clean + jitter * t17.suppressAimError;
      const on = secondsToTicks(t17.burstSeconds);
      const off = secondsToTicks(Math.max(t17.burstPauseSeconds, 0.6));
      const phase =
        (tick + Math.floor(hash01(`${salt(world)}${s.id}:burst`) * (on + off))) % (on + off);
      fire = phase < on;
    }
  }
  // (Prototype) Grenadiers and Mortars lob at where a foe was last seen, over cover.
  const thrown = roleDef(s.roleId).weapon === 'molotov' ? 'molotov' : 'grenade';
  const lobber =
    roleDef(s.roleId).weapon === thrown || (baseRole(s.roleId) === 'mortar' && !gunOf(s));
  // ([D300]) A Mortar shoots at what others see for it.
  const spot =
    baseRole(s.roleId) === 'mortar' &&
    !gunOf(s) &&
    !live &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat'
      ? spottedFor(world, s)
      : null;
  if (spot) {
    aim = clean = Math.atan2(spot.y - s.y, spot.x - s.x);
    aimDistance = distance(s, spot);
    fire = true;
  } else if (
    tac?.lobUnseen &&
    lobber &&
    !live &&
    ai.lastSeen &&
    tick - ai.lastSeen.tick <= secondsToTicks(tac.lobMemorySeconds) &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat'
  ) {
    const d = distance(s, ai.lastSeen);
    const mortar = baseRole(s.roleId) === 'mortar';
    const { min, max } = mortar
      ? mortarBand(world.tuning, s)
      : { min: 0, max: world.tuning[thrown].maxRange };
    const allyNear = friendInBlast(world, s, ai.lastSeen);
    // A grenade bounces off walls (a shell flies over them).
    const clear = mortar || lobClear(world, s, ai.lastSeen);
    if (!allyNear && clear && d <= max && d >= min) {
      fire = true;
      aimDistance = d;
    }
  }
  const raking =
    !fire && !live && !pilot && ai.behavior !== 'evade' && ai.behavior !== 'retreat'
      ? zoneFire(world, s, ai)
      : null;
  if (raking) {
    aim = clean = raking.aim;
    aimDistance = raking.distance;
    fire = raking.fire;
  }
  if (live && tick >= ai.reactAt && ai.behavior !== 'evade') {
    const d = distance(s, live);
    const gun = gunOf(s, world.tuning);
    const weapon = roleDef(s.roleId).weapon;
    if (gun) {
      // Bursts: fire while the cone at the target is tight enough, let recoil recover otherwise.
      const spreadAtTarget = d * Math.tan(currentSpread(world, s, aim));
      const tol = world.tuning.soldier.hitboxRadius * profileOf(s.roleId).burstTolerance;
      // (2026-12) On the move it settles for a looser cone: volume of fire beats waiting.
      // (A Shotgunner or an SMG doesn't: a shot ends its sprint in, and up close it hits anyway.)
      const close = weapon === 'shotgun' || weapon === 'smg';
      const loose = tac?.moveFire && !close && s.moveFrac > 0.05 ? tac.moveFireTolerance : 1;
      // ([D300]) A heavy machine gun doesn't wait for a neat aim: it sprays.
      const sprays = gun === 'mg' && s.heavyGuns;
      fire = sprays || spreadAtTarget <= Math.max(tol, world.tuning.soldier.hitboxRadius) * loose;
      // (PHASE16) Bursts then a pause ([D132]), each soldier on its own offset cycle.
      const on = secondsToTicks(skillOf(world, s).burstSeconds);
      const off = secondsToTicks(skillOf(world, s).burstPauseSeconds);
      if (on > 0 && off > 0) {
        const phase =
          (tick + Math.floor(hash01(`${salt(world)}${s.id}:burst`) * (on + off))) % (on + off);
        fire &&= phase < on;
      }
      // (PHASE12-a) Only within the gun in hand's reach (a Sniper still on its pistol waits).
      if (gun === 'pistol' || gun === 'shotgun') {
        fire &&= d <= gunStats(world.tuning, gun, s.roleId).range;
      }
    } else if (weapon === 'rocket' || weapon === 'shell') {
      // (PHASE12-a) Bazooka: hold to aim, unless our own squad is near the target ([D62]).
      // (PHASE12-b) A tank's cannon the same way.
      const allyNear = friendInBlast(world, s, live);
      fire = !allyNear && d <= world.tuning[weapon].range;
      // (Prototype) Not into a barrier in the way: it peeks for a clear lane instead.
      if (fire && tac?.potShots && !s.drive && !clearLane(world, s, live, weapon)) fire = false;
    } else if (weapon === 'flame') {
      // (PHASE26) Only when it reaches, and not over a squadmate.
      const ft = world.tuning.flame;
      fire = d <= ft.range * ft.aiRangeShare && !friendInFlame(world, s, aim, d);
    } else {
      // Grenadier: don't throw onto its own squad. Fire throws (PHASE18, [D159]).
      const allyNear = friendInBlast(world, s, live);
      // (Prototype) A set-up Mortar reaches as far as its tube does.
      const { min, max } =
        tac && baseRole(s.roleId) === 'mortar'
          ? mortarBand(world.tuning, s)
          : { min: 0, max: world.tuning[thrown].maxRange };
      fire = !allyNear && d >= min && d <= max;
    }
  }
  // (PHASE12-b) A vehicle's turret lags the aim: hold fire until it's on target.
  if (fire && s.drive) {
    const off = Math.atan2(Math.sin(aim - s.drive.turret), Math.cos(aim - s.drive.turret));
    if (Math.abs(off) > 0.12) fire = false;
  }
  // Holding still steadies the aim: engaging soldiers stand; others move.
  // (2026-12, [D202]) …unless the field sent it to a better spot.
  if (ai.behavior === 'engage' && !ai.peek && !(ai.spot && ai.dest)) move = { x: 0, y: 0 };
  // A forward-firing vehicle (the sidecar's gun) rolls into the turn while its target is outside
  // the gun's arc. Steer sideways first when the target is behind it.
  if (
    ai.behavior === 'engage' &&
    live &&
    !aimWithinVehicleArc(world.tuning, s.roleId, s.facing, aim)
  ) {
    const offset = wrapAngle(aim - s.facing);
    const heading = s.facing + Math.max(-Math.PI / 2, Math.min(Math.PI / 2, offset));
    move = { x: Math.cos(heading), y: Math.sin(heading) };
  }
  // (Prototype) Set up (MG / Mortar deployed, Sniper prone) and firing lately: stay set up a while
  // longer rather than be caught packing up in the open. Only a grenade or a bad wound moves it.
  if (
    tac &&
    (s.settled === 'deployed' || s.settled === 'prone') &&
    s.lastFiredTick !== undefined &&
    tick - s.lastFiredTick < secondsToTicks(tac.setupLingerSeconds) &&
    ai.behavior !== 'evade' &&
    !ai.wounded &&
    !roofAt(world.map, s)
  ) {
    move = { x: 0, y: 0 };
  }
  // (2026-12) Vehicles ease off and steer round a vehicle of ours close ahead instead of
  // ramming it (squads of trucks used to pile into each other on the way out).
  if (s.drive && (move.x !== 0 || move.y !== 0)) move = giveWay(world, s, move);
  // (Prototype) Spread out in a fight, and step round known mines (run from armed ones).
  let fleeMine = false;
  if (tac && !s.drive) {
    const contact =
      !!ai.lastSeen && tick - ai.lastSeen.tick <= secondsToTicks(skillOf(world, s).memorySeconds);
    // (2026-12, [D200]) Always a little apart; wider in a fight.
    const gap = contact ? tac.spacing : tac.spacingCalm;
    if (gap > 0) {
      const push = spacingPush(world, s, gap, contact ? ai.lastSeen : null);
      const pl = Math.hypot(push.x, push.y);
      if (move.x === 0 && move.y === 0) {
        // Standing: shuffle apart only when nearly touching, and never off cover it's using.
        const crowded = pl > 0.5;
        if (crowded && !(ai.lastSeen && coveredFrom(world, s, ai.lastSeen))) {
          move = { x: (push.x / pl) * 0.5, y: (push.y / pl) * 0.5 };
        }
      } else if (pl > 0) {
        const ml = Math.hypot(move.x, move.y);
        const mx = move.x / ml + push.x * 0.6;
        const my = move.y / ml + push.y * 0.6;
        const l = Math.hypot(mx, my) || 1;
        move = { x: (mx / l) * ml, y: (my / l) * ml };
      }
    }
    if (tac.avoidMines && (world.map.mines?.length ?? 0) > 0) {
      const round = roundMines(world, s, move);
      move = round.move;
      fleeMine = round.flee;
    }
  }
  // (07-e) Sprint ([D49]) away from grenades, on a retreat, or to cover while under fire.
  const underFire = tick - ai.hurtTick < secondsToTicks(1.5);
  const hpFrac = s.hp / Math.max(1, fullHp(world.tuning, s));
  // (Prototype) A fighting withdrawal: walking back and firing unless badly hurt or blind.
  const runBack = !tac?.hunker || hpFrac < 0.35 || !live;
  // (Prototype) Close-range roles sprint in until they're nearly in reach.
  // (2026-12) Walking in: only the last stretch, with the target in sight.
  const walkIn = !!tac?.walkApproach;
  const rushIn =
    !!tac &&
    ai.behavior === 'approach' &&
    (profileOf(s.roleId).flank ?? 0) >= 0.7 &&
    (!live || distance(s, live) > weaponRange(world, s) * 0.8) &&
    (!walkIn || (!!live && distance(s, live) <= weaponRange(world, s) * tac.rushInRanges));
  const sprint =
    world.tuning.ai.sprints &&
    (move.x !== 0 || move.y !== 0) &&
    (ai.behavior === 'evade' ||
      fleeMine ||
      rushIn ||
      (ai.behavior === 'retreat' && (runBack || !!ai.sprintSafe)) ||
      (ai.behavior === 'roam' && !!ai.reinforce && !walkIn) ||
      // Charging a shooter that outranges it: walking in, only while it's taking fire.
      (ai.behavior === 'approach' && !!ai.charging && (!walkIn || underFire)) ||
      (ai.behavior === 'protect' && !!ai.dest && distance(s, ai.dest) > 200 && !walkIn) ||
      // (PHASE17) Only sprint for cover that's close ([D137]); else walk there shooting.
      (ai.behavior === 'cover' &&
        underFire &&
        !(tac && live) &&
        !!ai.dest &&
        distance(s, ai.dest) <= world.tuning.ai.coverSprintRadius));
  // (Prototype) Grenadiers throw on the run ([D180]); a Shotgunner's trigger ends its sprint
  // ([D179]).
  const throwsOnRun =
    !!tac?.lobUnseen &&
    roleDef(s.roleId).weapon === thrown &&
    world.tuning[thrown].throwWhileSprinting;
  if (sprint && !throwsOnRun && !(tac && fire && roleDef(s.roleId).weapon === 'shotgun')) {
    fire = false;
  }
  let sprinting = sprint && !(tac && fire && roleDef(s.roleId).weapon === 'shotgun');
  // (2026-12) Walking and shooting: with a target in sight and in reach it keeps moving, slower,
  // so its cone stays tight enough to keep firing (flanking, closing in, changing spots).
  if (
    tac?.moveFire &&
    live &&
    !sprinting &&
    !s.drive &&
    (move.x !== 0 || move.y !== 0) &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat' &&
    !(ai.behavior === 'cover' && underFire) &&
    gunOf(s, world.tuning) &&
    // A Shotgunner or an SMG closes in at full pace: up close the cone hardly matters.
    roleDef(s.roleId).weapon !== 'shotgun' &&
    roleDef(s.roleId).weapon !== 'smg' &&
    distance(s, live) <= weaponRange(world, s)
  ) {
    move = { x: move.x * tac.moveFireSpeed, y: move.y * tac.moveFireSpeed };
  }
  // (2026-12) Slower squads: a hurt squadmate falling behind, it eases off (not to get away).
  if (
    tac?.squadPace &&
    !sprinting &&
    !s.drive &&
    !ai.wounded &&
    (move.x !== 0 || move.y !== 0) &&
    ai.behavior !== 'evade' &&
    ai.behavior !== 'retreat' &&
    !(ai.behavior === 'cover' && underFire) &&
    hurtMateBehind(world, s, ai, tac)
  ) {
    const k = Math.min(1, tac.squadPaceSpeed / Math.max(0.01, Math.hypot(move.x, move.y)));
    move = { x: move.x * k, y: move.y * k };
  }
  // (Prototype) A Machine Gunner with tactics deploys wherever it stops to fight, cover or not
  // (as a player can), instead of only at cover; walking off packs it up again.
  let stancePress = false;
  const mgManual = !!tac && roleDef(s.roleId).weapon === 'mg' && !s.drive;
  if (
    mgManual &&
    !s.stance &&
    move.x === 0 &&
    move.y === 0 &&
    (ai.behavior === 'engage' || ai.behavior === 'hold' || ai.behavior === 'cover') &&
    (live || raking || ai.behavior === 'engage')
  ) {
    stancePress = true;
  }
  // (Prototype) In front of a slow gun (a vehicle's turret) that's turned toward it: keep moving
  // across its line of fire, away from where it points. Its shells don't lead a walking soldier.
  if (tac?.dodgeGuns && !s.drive && !s.stance && !stancePress && ai.behavior !== 'evade') {
    const gun = gunOnMe(world, s, ai, tac);
    if (gun) {
      const ml = Math.hypot(move.x, move.y);
      // Juke: mostly away from where it points, sometimes back, so a lead guesses wrong.
      const period = secondsToTicks(tac.jukeSeconds);
      const phase = (tick + Math.floor(hash01(`${salt(world)}${s.id}:juke`) * period)) % period;
      const flip = period > 0 && phase >= period * 0.6 ? -1 : 1;
      const lat = { x: gun.side.x * flip, y: gun.side.y * flip };
      if (ml === 0) move = lat;
      else {
        const mx = move.x / ml + lat.x * 1.2;
        const my = move.y / ml + lat.y * 1.2;
        const l = Math.hypot(mx, my) || 1;
        move = { x: mx / l, y: my / l };
      }
    }
  }
  // (Prototype) A rocket is one shot: stop for it (fired on the move it sprays into whatever is
  // near), then move again while it reloads.
  const heavyGun = roleDef(s.roleId).weapon;
  const oneShot = heavyGun === 'rocket' || heavyGun === 'shell';
  if (tac && oneShot && !s.drive && fire) {
    move = { x: 0, y: 0 };
    if (s.moveFrac > 0.1) fire = false;
  }
  // (Prototype) Running back, a harder AI swerves side to side: a moving target is harder to hit.
  if (tac && tac.zigzag > 0 && ai.behavior === 'retreat' && (move.x !== 0 || move.y !== 0)) {
    const ml = Math.hypot(move.x, move.y);
    const period = 54;
    const phase = (tick + Math.floor(hash01(`${salt(world)}${s.id}:zig`) * period)) % period;
    const side = phase < period / 2 ? 1 : -1;
    const k = 0.8 * tac.zigzag * side;
    const mx = move.x / ml - (move.y / ml) * k;
    const my = move.y / ml + (move.x / ml) * k;
    const l = Math.hypot(mx, my) || 1;
    move = { x: (mx / l) * ml, y: (my / l) * ml };
  }
  // (PHASE26) Out of a fire at a run, and never walking into one. A tank just rolls over it.
  if (vehicleOf(s.roleId) !== 'tank' && !holdsPost(world, ai, s)) {
    const clear = steerClearOfFire(world, s, move);
    if (clear) {
      move = clear.move;
      if (clear.run) {
        sprinting = world.tuning.ai.sprints;
        fire = false;
      }
    }
  }
  // ([D240]) A grenade or Molotov from its gear: at a foe that's staying put or in company, or at
  // where one just went out of sight.
  let gear: ThrownGear | null = null;
  if (ai.behavior !== 'evade' && ai.behavior !== 'retreat') {
    const at = live
      ? tick >= ai.reactAt && worthThrowing(world, live)
        ? live
        : null
      : ai.lastSeen && tick - ai.lastSeen.tick <= secondsToTicks(world.tuning.ai.gear.memorySeconds)
        ? ai.lastSeen
        : null;
    gear = at && gearFor(world, s, at);
    if (gear && at) {
      aim = clean = Math.atan2(at.y - s.y, at.x - s.x);
      aimDistance = distance(s, at);
    }
  }
  // ([D221]) On foot it turns at a set speed, and holds fire until it's round.
  if (!pilot) {
    const turned = turnBody(world, s, ai, clean, wrapAngle(aim - clean));
    aim = turned.aim;
    fire &&= turned.round;
    if (!turned.round) gear = null;
  }
  return {
    move,
    aim,
    fire,
    interact: false,
    ...(sprinting ? { sprint: true } : {}),
    ...(aimDistance !== undefined ? { aimDistance } : {}),
    ...(mgManual ? { autoStance: false } : {}),
    ...(stancePress ? { stance: true } : {}),
    ...(gear ? { [gear]: true } : {}),
  };
}

/**
 * A vehicle's stick, eased off and turned aside for any vehicle of ours close ahead: full
 * throttle beyond `gap` m of clearance, nothing when touching, and a sideways nudge (to the side
 * it's already on, so two never pick the same way).
 */
function giveWay(world: World, s: SoldierState, move: Vec2): Vec2 {
  const t = world.tuning;
  const me = driveOf(t, s.roleId);
  if (!me) return move;
  const ml = Math.hypot(move.x, move.y);
  const fx = move.x / ml;
  const fy = move.y / ml;
  const gap = t.ai.vehicleGiveWay;
  let throttle = 1;
  let side = 0;
  for (const o of world.state.soldiers) {
    if (o === s || !o.drive || !isEligible(o) || o.team !== s.team) continue;
    const od = driveOf(t, o.roleId);
    if (!od) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = Math.hypot(dx, dy);
    const clear = d - me.bodyRadius - od.bodyRadius;
    if (clear > gap || d === 0) continue;
    const ahead = (dx * fx + dy * fy) / d;
    if (ahead < 0.3) continue;
    throttle = Math.min(throttle, Math.max(0, clear / gap));
    // Which side of our heading it's on: steer to the other.
    const cross = fx * dy - fy * dx;
    side += cross >= 0 ? -1 : 1;
  }
  if (throttle >= 1) return move;
  const sx = side === 0 ? 0 : Math.sign(side);
  // Turn up to ~60° away; keep a crawl so it can come round.
  const px = -fy * sx;
  const py = fx * sx;
  const nx = fx + px * 1.7 * (1 - throttle);
  const ny = fy + py * 1.7 * (1 - throttle);
  const nl = Math.hypot(nx, ny) || 1;
  const k = ml * Math.max(0.25, throttle);
  return { x: (nx / nl) * k, y: (ny / nl) * k };
}

/** (Prototype) Foes it can see or its squad saw lately: where they are now if seen, else the last sighting. */
function knownFoes(
  world: World,
  s: SoldierState,
  ai: AiState,
  foes: readonly SoldierState[],
): Vec2[] {
  const sight = sightRangeOf(world, s);
  const look = lookAngle(s);
  const out: Vec2[] = [];
  for (const o of foes) {
    if (!isEligible(o) || !sightZone(world.tuning.vision, s, look, o, sight)) continue;
    if (!hasLineOfSight(world, s, o, 'enemy', s.id)) continue;
    out.push({ x: o.x, y: o.y });
  }
  if (ai.lastSeen && !out.some((p) => distance(p, ai.lastSeen!) < 80)) out.push(ai.lastSeen);
  return out;
}

/**
 * (Prototype) Would stepping closer put it in reach of `threat` well ahead of its squad? True
 * when it is already near reach and fewer than half its nearby squadmates are about as close.
 */
function aheadOfSquad(world: World, s: SoldierState, threat: Vec2, range: number): boolean {
  const myD = distance(s, threat);
  if (myD > range * 1.4) return false;
  let near = 0;
  let level = 0;
  for (const o of world.state.soldiers) {
    if (o === s || !o.ai || o.ai.squad !== s.ai?.squad || !isEligible(o)) continue;
    const d = distance(o, threat);
    if (d > myD + 700) continue;
    near++;
    if (d <= myD + 90) level++;
  }
  return near > 0 && level < Math.ceil(near / 2);
}

/**
 * (Prototype) What a squadmate near it is fighting: the nearest spot a mate within
 * `ai.protectRadius` has a foe in view at (seen this half second), or one a mate is falling back
 * from (seen in the last two). Null if none.
 */
function mateTarget(world: World, s: SoldierState): Vec2 | null {
  const tick = world.state.tick;
  const r2 = world.tuning.ai.protectRadius ** 2;
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const a of world.state.soldiers) {
    const aa = a.ai;
    if (a === s || !aa || aa.squad !== s.ai?.squad || !isEligible(a) || !aa.lastSeen) continue;
    if (distanceSq(a, s) > r2) continue;
    const age = tick - aa.lastSeen.tick;
    // (2026-12) Only what a squadmate is shooting at now: an old sighting (one falling back used
    // to count) set off volleys at empty ground.
    const fighting = !!aa.targetId && age <= 10;
    if (!fighting) continue;
    const d = distance(s, aa.lastSeen);
    if (d < bestD) {
      bestD = d;
      best = aa.lastSeen;
    }
  }
  return best;
}

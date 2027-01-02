import { climbBar, climbView, goingOver } from './world/cover-climb';
import { parseRig } from '../content/loadouts';
import { variantId, shellStats } from '../content/gun-stats';
import { climbSpeed } from './world/elevation';
import { footingOf, recordGroundTracks, terrainSpeed } from './world/ground';
import type { Tuning } from '../content/tuning';
import type { RoleId } from '../contracts/mission';
import { ladderEffort } from './world/ladder';
import { POSITION_QUANTUM, quantizeFacing, quantizePosition } from '../contracts/quantize';
import { compareIds, allocateId } from './core/ids';
import { secondsToTicks } from './core/time';
import type { Vec2 } from './core/vec';
import { gearCooldown, soldierAttack } from './combat/weapons';
import { stepGrenades } from './entities/grenade';
import { stepRockets } from './entities/rocket';
import { stepFireGlobs } from './entities/fire-glob';
import { stepDrums } from './entities/drum';
import { stepRunOver } from './entities/run-over';
import { spawnSquads, stepAi } from './ai/brain';
import { alertOf } from './ai/senses';
import { flareDraw } from './ai/flare-gun';
import { flareView } from './world/flare';
import { boatViews, launchBoats, stepBoats } from './entities/boat';
import { bridgeRaised, createBridges, stepBridges } from './entities/bridge';
import {
  CAPTURE_FULL,
  captureRadius,
  createCapturePoints,
  stepCapturePoints,
} from './entities/capture-point';
import { createGates, toggleGate } from './entities/gate';
import { countdownView, stepTriggers } from './world/triggers';
import { stepRetreat } from './world/retreat';
import { interact, isLeverOn } from './entities/lever';
import { createMines, mineHidden, stepMines } from './entities/mine';
import { buildRecharge } from './entities/sandbags';
import {
  createObjectives,
  objectiveMaxHp,
  objectiveRadius,
  objectiveRegenProgress,
  stepObjectiveRegen,
} from './entities/objective';
import {
  createSoldier,
  isEligible,
  movementSolids,
  vehicleSolidsOf,
  stepSoldierMovement,
  moveFraction,
  fullHp,
  soldierSpeed,
  wallRadiusOf,
  IDLE_INPUT,
  type SoldierFlags,
  type SoldierId,
  type SoldierInput,
  type SoldierState,
} from './entities/soldier';
import { stepPosture } from './entities/head';
import { initialVehicles, laneInfo, stepTraffic } from './entities/traffic';
import {
  createMountedGuns,
  crewOf,
  halfArc,
  mountedRange,
  mountOf,
  moveCrew,
  placedGun,
  reachToGun,
  seatOf,
  stepMountedGuns,
  type PlacedGun,
} from './entities/mounted-gun';
import { createTurrets, stepTurrets } from './entities/turret';
import { appendEvents, createEventLog, eventLogContents } from './event-log';
import type { SimEvent } from './events';
import { emit, type World } from './state';
import { currentSolids } from './world/blockers';
import { alsoSolid, moveCircle } from './world/collision';
import { cliffsOf } from './world/height-map';
import { validateMap, type MapDef, type Rect, type SpawnPointId } from './world/map';
import { createNavGrid } from './world/nav';
import { legalCaptureArrival } from './world/spawn-points';
import { separateSoldiers } from './world/separation';
import { coverArcs, resolveCover, standingCover, type CoverArc } from './world/cover';
import { dynamicBlockers } from './world/blockers';
import { stepFire } from './world/fire';
import { fireScapeOf, fireView } from './world/fire-state';
import { isBurnt } from './world/fire-view';
import { mortarReload, reloadProgress } from './combat/weapons';
import {
  braceAim,
  braceCover,
  currentSpread,
  gunCooldownTicks,
  magazineOf,
  magazineReload,
  roundsLeft,
  reloadScale,
  gunOf,
  mountTicksNeeded,
  stanceBonus,
  gunRange,
  gunArc,
  mortarBand,
  spreadOf,
  swapProgress,
} from './combat/guns';
import { simPerf } from './perf';
import type { LoadoutView, SoldierView, WorldView } from './view';
import { baseRole, hasGear, roleDef } from '../content/roles';
import { worldSight, smokeView, soldierVisibility, trenchAt } from './world/concealment';

export type { World, WorldState } from './state';

export function createWorld(map: MapDef, tuning: Tuning): World {
  validateMap(map);
  const solids = movementSolids(map);
  const world: World = {
    map,
    tuning,
    solids,
    cover: resolveCover(map, tuning),
    nav: createNavGrid(map.width, map.height, solids, tuning),
    ...((map.ice && map.water.length) || cliffsOf(map.heights).ledges.length
      ? { vehicleNav: createNavGrid(map.width, map.height, movementSolids(map, true), tuning) }
      : {}),
    eventLog: createEventLog(tuning.eventLogCapacity),
    stepping: false,
    state: {
      tick: 0,
      ids: {},
      soldiers: [],
      turrets: createTurrets(map.turrets ?? [], tuning),
      ...(map.mountedGuns?.length
        ? { mountedGuns: createMountedGuns(map.mountedGuns, tuning) }
        : {}),
      mines: createMines(map.mines ?? []),
      vehicles: [],
      gates: createGates(map.gates ?? []),
      bridges: createBridges(map.bridges ?? [], tuning),
      objectives: createObjectives(map.objectives ?? [], tuning),
      capturePoints: createCapturePoints(map.capturePoints ?? []),
      grenades: [],
      rockets: [],
      events: [],
      queuedEvents: [],
      missionComplete: null,
    },
  };
  initialVehicles(world);
  arriveSquads(world);
  return world;
}

/**
 * Enemy squads: AI soldiers on the enemy team, in map order. `only`: that reserve
 * squad, mid-battle.
 */
function arriveSquads(world: World, only?: string): void {
  spawnSquads(
    world,
    ({ id, squad, role, position, facing, gun }) => {
      const s = createSoldier(id, Number(id.slice(1)), squad.id, position, facing, world.tuning, {
        roleId: role,
        // Arena squads can be ours.
        ...(squad.team === 'player' ? {} : { team: 'enemy' as const }),
      });
      // A squad's own `skill.enemyHpScale` (basic training: a fragile ambusher).
      const hpScale = squad.skill?.enemyHpScale;
      if (hpScale !== undefined && squad.team !== 'player') {
        s.squadHp = hpScale;
        s.hp = fullHp(world.tuning, s);
      }
      if (gun) s.mount = gun;
      if (squad.team === 'player' && squad.reserve) s.viewRole = 'ally';
      quantizeSoldier(s);
      world.state.soldiers.push(s);
      return s;
    },
    only,
  );
  world.state.soldiers.sort((a, b) => compareIds(a.id, b.id));
  launchBoats(world);
}

export interface SpawnOptions extends SoldierFlags {
  /** Spawn here instead of at the spawn point (e.g. tests, snapshot restores). */
  position?: Vec2;
  facing?: number;
  /**
   * Explicit id, e.g. a recorded soldier's `SoldierRecord.id`, so ids match across
   * attempts. Must be `S<n>` and unused; the allocator skips past it so it never collides.
   */
  id?: SoldierId;
  /** Explicit ordinal (default: the id's number, or the allocation count). */
  ordinal?: number;
}

/** Snaps a soldier's pose to the recording quanta (`contracts/quantize.ts`). */
export function quantizeSoldier(s: SoldierState): void {
  s.x = quantizePosition(s.x);
  s.y = quantizePosition(s.y);
  s.facing = quantizeFacing(s.facing);
}

/**
 * Adds a soldier at a spawn point. Defaults to a live soldier (controllable, interactive,
 * killable). Echoes/static figures pass flags, e.g. `{ controllable: false }` or
 * `{ controllable: false, interactive: false }`; lead-ins pass `{ minHp: 1 }`.
 */
export function spawnSoldier(
  world: World,
  spawnPointId: SpawnPointId,
  opts: SpawnOptions = {},
): SoldierId {
  const point = world.map.spawnPoints.find((p) => p.id === spawnPointId);
  if (!point) throw new Error(`Unknown spawn point ${spawnPointId}`);
  const st = world.state;
  let id: SoldierId;
  let ordinal: number;
  if (opts.id !== undefined) {
    const m = /^S(\d+)$/.exec(opts.id);
    if (!m) throw new Error(`Soldier id must look like S<n>: ${opts.id}`);
    if (st.soldiers.some((s) => s.id === opts.id)) throw new Error(`Duplicate soldier ${opts.id}`);
    id = opts.id;
    st.ids['S'] = Math.max(st.ids['S'] ?? 0, Number(m[1]));
    ordinal = opts.ordinal ?? Number(m[1]);
  } else {
    id = allocateId(st.ids, 'S');
    ordinal = opts.ordinal ?? st.ids['S'] ?? 1;
  }
  const soldier = createSoldier(
    id,
    ordinal,
    spawnPointId,
    opts.position ?? point.position,
    opts.facing ?? point.facing,
    world.tuning,
    opts,
  );
  // Generated forward posts can put their nominal arrival point on the wrong side of a
  // shoreline or rock wall. Fresh deployments use a nearby legal position; recorded poses
  // remain authoritative when an echo is replayed.
  if (!opts.position && point.kind === 'capture') {
    const position = legalCaptureArrival(
      world.map,
      point,
      world.tuning,
      wallRadiusOf(world.tuning, soldier),
      !!soldier.drive,
    );
    soldier.x = position.x;
    soldier.y = position.y;
  }
  quantizeSoldier(soldier);
  st.soldiers.push(soldier);
  st.soldiers.sort((a, b) => compareIds(a.id, b.id));
  emit(world, { kind: 'soldierSpawned', tick: st.tick, id });
  return id;
}

export function getSoldier(world: World, id: SoldierId): SoldierState | undefined {
  if (simPerf.soldierIndex) return soldierIndex(world.state.soldiers).get(id);
  return world.state.soldiers.find((s) => s.id === id);
}

import { soldierIndex } from './soldier-index';
import { stepRegen } from './combat/damage';
import { stepBullets } from './combat/shots';
export { soldierIndex };

/** Changes a soldier's flags (e.g. an echo taking over a live soldier, or a lead-in ending). */
export function setSoldierFlags(world: World, id: SoldierId, flags: SoldierFlags): void {
  const s = getSoldier(world, id);
  if (!s) throw new Error(`Unknown soldier ${id}`);
  if (flags.controllable !== undefined) s.controllable = flags.controllable;
  if (flags.interactive !== undefined) s.interactive = flags.interactive;
  if (flags.minHp !== undefined) s.minHp = flags.minHp;
  if (flags.kinematic !== undefined) s.kinematic = flags.kinematic;
}

/**
 * Gives a soldier a fresh life in place: full HP, a new role if asked, at a position.
 * Same id, so whoever drives it keeps driving it. For the HQ (role rack, range respawns); a
 * battle never does this.
 */
export function resetSoldier(
  world: World,
  id: SoldierId,
  opts: { roleId?: RoleId; position?: Vec2; facing?: number } = {},
): void {
  const st = world.state;
  const i = st.soldiers.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`Unknown soldier ${id}`);
  const old = st.soldiers[i]!;
  const fresh = createSoldier(
    old.id,
    old.ordinal,
    old.spawnPointId,
    opts.position ?? { x: old.x, y: old.y },
    opts.facing ?? old.facing,
    world.tuning,
    {
      roleId: opts.roleId ?? old.roleId,
      ...(old.team ? { team: old.team } : {}),
      controllable: old.controllable,
      interactive: old.interactive,
      minHp: old.minHp,
      kinematic: old.kinematic,
    },
  );
  quantizeSoldier(fresh);
  // In place: lookups (the soldier index) keep pointing at the same object.
  const rec = old as unknown as Record<string, unknown>;
  for (const k of Object.keys(rec)) delete rec[k];
  Object.assign(old, fresh);
  emit(world, { kind: 'soldierSpawned', tick: st.tick, id });
}

/** Opens or closes a gate by id (no-op if already so). */
export function setGateOpen(world: World, id: string, open: boolean): void {
  const i = world.state.gates.findIndex((g) => g.id === id);
  if (i >= 0 && world.state.gates[i]!.open !== open) toggleGate(world, i);
}

/**
 * Optional extension points inside `step`, used by the echo controller so echoes move and
 * act at exactly the point in the tick where live soldiers do. That is what makes an unchanged
 * history replay bit-exactly.
 */
export interface StepHooks {
  /** Moves non-controllable soldiers (echoes), right after live movement, before separation. */
  moveUncontrolled?(world: World, solids: readonly Rect[]): void;
  /** After movement + separation + quantization, before any action (recorders read poses here). */
  afterMovement?(world: World): void;
  /** Actions of one alive, non-controllable soldier, called in id order alongside live ones. */
  actUncontrolled?(world: World, s: SoldierState): void;
}

/**
 * Advances the world exactly one tick and returns that tick's events (also in `state.events` and
 * the event log). Inputs only drive alive, controllable soldiers; missing inputs are idle.
 *
 * Order within a tick: movement (live, then `hooks.moveUncontrolled`) → soft separation →
 * quantize poses → `hooks.afterMovement` → soldier actions (interact, fire; echoes via
 * `hooks.actUncontrolled`; id order) → turrets → mines → traffic → bridges → push soldiers out of
 * anything that became solid → quantize poses → capture points.
 */
export function step(
  world: World,
  liveInputs: ReadonlyMap<SoldierId, SoldierInput>,
  hooks: StepHooks = {},
): SimEvent[] {
  let inputs = liveInputs;
  const st = world.state;
  const t = world.tuning;
  world.stepping = true;
  st.tick += 1;
  if (st.smoke?.some((cloud) => cloud.end <= st.tick)) {
    st.smoke = st.smoke.filter((cloud) => cloud.end > st.tick);
  }
  // The AI hears about last tick's hits (who shot whom) before they're cleared.
  const lastEvents = st.events;
  st.events = st.queuedEvents;
  st.queuedEvents = [];

  // AI soldiers decide on the world as it stood at the end of the last tick, then move
  // and act through exactly the same code as the live soldier.
  const ai = stepAi(world, lastEvents);
  if (ai.size > 0) {
    const merged = new Map(inputs);
    for (const [id, input] of ai) if (!merged.has(id)) merged.set(id, input);
    inputs = merged;
  }
  let solids = currentSolids(world);
  let vehicleSolids = vehicleSolidsOf(world.map, solids);
  // (07-e) Where uncontrolled soldiers (echoes) start the tick, to know how fast they move.
  const n = st.soldiers.length;
  const prevX = new Float64Array(n);
  const prevY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    prevX[i] = st.soldiers[i]!.x;
    prevY[i] = st.soldiers[i]!.y;
  }
  const burning = fireScapeOf(world);
  const cover = standingCover(world);
  const wasOver = st.soldiers.map(goingOver);
  for (const s of st.soldiers) {
    if (!s.alive || !s.controllable) continue;
    const input = inputs.get(s.id) ?? IDLE_INPUT;
    if (s.mount !== undefined) {
      moveCrew(world, s, input);
      continue;
    }
    stepSoldierMovement(
      s,
      s.deck ? { ...input, move: IDLE_INPUT.move } : input,
      s.deck ? [] : s.drive ? vehicleSolids : solids, // the water round a boat is no wall to its crew
      t,
      // Burnt-away bush doesn't slow anyone.
      isBurnt(burning, s)
        ? world.map.concealment?.filter((a) => a.kind !== 'bush')
        : world.map.concealment,
      world.map.ladders,
      world.map,
      st.tick,
      cover,
    );
  }
  stepBoats(world); // and everyone aboard
  hooks.moveUncontrolled?.(world, solids);
  for (let i = 0; i < n; i++) {
    const s = st.soldiers[i]!;
    if (!s.alive || s.controllable) continue;
    const from = { x: prevX[i]!, y: prevY[i]! };
    const way = { x: s.x - from.x, y: s.y - from.y };
    const level = soldierSpeed(t, s.roleId) / 60;
    const walk =
      level *
      terrainSpeed(world.map, from, footingOf(s.roleId)) *
      climbSpeed(world.map, t.elevation, from, way);
    const moved = Math.hypot(s.x - prevX[i]!, s.y - prevY[i]!);
    // The same as when it was played live, or enemies would aim at the echo a hair differently.
    const over = wasOver[i] || goingOver(s) || !!s.mount;
    s.moveFrac = over ? 0 : moveFraction(moved, level, t);
    // Only sprint-sized recorded steps count. A fall from a trench rim can be much longer.
    const slop = POSITION_QUANTUM * 2;
    s.sprinting =
      !s.drive && !over && moved > walk + slop && moved <= walk * t.soldier.sprintMultiplier + slop;
  }
  const ledges = cliffsOf(world.map.heights).ledges;
  separateSoldiers(st.soldiers, alsoSolid(solids, ledges), t, vehicleSolids);
  for (const s of st.soldiers) if (s.alive) quantizeSoldier(s);
  stepMountedGuns(world);
  for (let i = 0; i < n; i++) {
    recordGroundTracks(world.map, st.soldiers[i]!, prevX[i]!, prevY[i]!, st.tick, st.events);
  }
  // Vehicles run people over, ram each other, batter cover.
  stepRunOver(world, prevX, prevY);
  hooks.afterMovement?.(world);
  for (let i = 0; i < n; i++) {
    const s = st.soldiers[i]!;
    if (s.alive) stepPosture(s, st.tick, s.x - prevX[i]!, s.y - prevY[i]!);
  }

  for (const s of st.soldiers) {
    if (!s.alive) continue;
    if (!s.controllable) {
      hooks.actUncontrolled?.(world, s);
      continue;
    }
    const input = inputs.get(s.id) ?? IDLE_INPUT;
    if (input.emote) emit(world, { kind: 'emote', tick: st.tick, by: s.id, emote: input.emote });
    if (input.interact && !s.interactHeld) interact(world, s, s.ai?.manning);
    s.interactHeld = input.interact;
    soldierAttack(world, s, input);
  }

  stepTurrets(world);
  stepMines(world);
  stepGrenades(world);
  stepRockets(world);
  stepBullets(world);
  stepFireGlobs(world);
  stepTraffic(world);
  stepBridges(world);
  stepFire(world);
  stepDrums(world);

  // Anything that became solid this tick (gate closed, wreck, bridge rising) pushes soldiers out.
  solids = currentSolids(world);
  vehicleSolids = vehicleSolidsOf(world.map, solids);
  for (const s of st.soldiers) {
    if (!isEligible(s) || s.ladderClimb || s.ledgeClimb || goingOver(s) || s.deck || s.mount)
      continue;
    const p = moveCircle(s, { x: 0, y: 0 }, wallRadiusOf(t, s), s.drive ? vehicleSolids : solids);
    s.x = p.x;
    s.y = p.y;
    quantizeSoldier(s);
  }

  stepRegen(world);
  if (world.map.objectives) stepObjectiveRegen(world.map.objectives, st.objectives, st.tick, t);

  // Capture points read the final positions of the tick.
  stepCapturePoints(world);
  // Mission rules: gates that open, squads that arrive when something is done.
  stepTriggers(world, (id) => arriveSquads(world, id));
  stepRetreat(world);

  world.stepping = false;
  appendEvents(world.eventLog, st.events);
  return st.events;
}

/** Recent events across ticks, oldest first (ring buffer of `tuning.eventLogCapacity`). */
export function recentEvents(world: World): SimEvent[] {
  return eventLogContents(world.eventLog);
}

export function getView(world: World, coverSoldierId?: SoldierId): WorldView {
  const { map, state: st, tuning } = world;
  const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
  const windupTotal = Math.max(1, secondsToTicks(tuning.turret.windupSeconds));
  const fire = fireView(world);
  const flares = flareView(world);
  const boats = boatViews(world);
  const countdown = countdownView(world);
  const grenadeFuseTotal = Math.max(1, secondsToTicks(tuning.grenade.fuseSeconds));
  return {
    tick: st.tick,
    smoke: smokeView(world),
    ...(flares ? { flares } : {}),
    ...(boats ? { boats } : {}),
    ...(countdown ? { countdown } : {}),
    ...(fire ? { fire } : {}),
    sight: worldSight(tuning),
    soldiers: st.soldiers
      .filter((s) => !s.gone)
      .map((s) => ({
        kind: 'soldier',
        id: s.id,
        ordinal: s.ordinal,
        x: s.x,
        y: s.y,
        facing: s.facing,
        hp: s.hp,
        maxHp: fullHp(tuning, s),
        alive: s.alive,
        visibility: soldierVisibility(world, s),
        ...(s.groundStride ? { groundStride: s.groundStride } : {}),
        ...(s.iceStep ? { iceStep: { ...s.iceStep } } : {}),
        ...(s.alive &&
          s.ladderClimb && {
            climb:
              s.ladderClimb.progress /
              ladderEffort(
                map.ladders!.find((l) => l.id === s.ladderClimb!.id)!,
                tuning,
              ),
          }),
        ...(s.alive && climbView(s, tuning)),
        role:
          s.team === 'enemy'
            ? 'enemy'
            : s.viewRole === 'ally'
              ? 'echo'
              : (s.viewRole ?? (s.controllable ? 'live' : s.interactive ? 'echo' : 'static')),
        leadIn: s.minHp > 0,
        ...(s.deathCause ? { deathCause: s.deathCause } : {}),
        ...(s.deathDirection !== undefined ? { deathDirection: s.deathDirection } : {}),
        ...(s.deathCritical ? { deathCritical: true as const } : {}),
        ...(s.deathTick !== null ? { deathTick: s.deathTick } : {}),
        ...(s.blastRemains ? { blastRemains: s.blastRemains } : {}),
        ...(s.roleId ? { roleId: s.roleId } : {}),
        ...(s.ai && alertOf(world, s, s.ai) ? { alert: alertOf(world, s, s.ai)! } : {}),
        ...(s.alive && s.ai?.flareGun?.since !== undefined
          ? { flareDraw: flareDraw(world, s.ai)! }
          : {}),
        ...(s.drive ? { turret: s.drive.turret } : {}),
        ...(s.alive && s.healTick !== undefined && world.state.tick - s.healTick <= 1
          ? { healing: true }
          : {}),
        ...(s.alive && s.burning ? { burning: s.burning } : {}),
        ...(s.alive && s.stance === 'prone' ? { prone: true as const } : {}),
        ...(s.alive && s.down !== undefined ? { down: s.down } : {}),
        ...(s.alive && s.leaning ? { leaning: true as const } : {}),
        ...(s.alive &&
        (s.stance === 'braced' || (s.stance === 'deployed' && roleDef(s.roleId).weapon === 'mg'))
          ? { kneeling: true as const }
          : {}),
        ...(s.alive && (s.sidearm || (baseRole(s.roleId) === 'mortar' && s.settled !== 'deployed'))
          ? { sidearm: true as const }
          : {}),
        ...(s.alive && s.reload ? { reloading: magazineReload(world, s)! } : {}),
        // The Grenadier's reload fills the ring where it's aiming.
        ...(s.mount === undefined &&
        (roleDef(s.roleId).weapon === 'grenade' || s.roleId === 'molotov') &&
        reloadProgress(world, s) !== null
          ? { windup: reloadProgress(world, s)!, windupAim: s.windupAim }
          : {}),
        // A set-up Mortar: the ring shows where the shell lands, filling as it reloads.
        ...(baseRole(s.roleId) === 'mortar' && s.settled === 'deployed' && s.alive
          ? { windup: mortarReload(world, s), windupAim: s.windupAim }
          : {}),
        ...(s.alive ? mountView(world, s) : {}),
        ...aimView(world, s),
      })),
    // Bullets in flight.
    bullets: (st.bullets ?? []).map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      angle: b.shot.angle,
      hostile: b.shot.team === 'enemy',
      by: b.shot.by,
      weapon: b.shot.weapon,
    })),
    ...(st.fireGlobs?.length
      ? {
          fireGlobs: st.fireGlobs.map((g) => ({
            id: g.id,
            x: g.x,
            y: g.y,
            flown: g.travelled / g.distance,
            ...(g.ignoreId === undefined ? { splash: true as const } : {}),
          })),
        }
      : {}),
    rockets: (st.rockets ?? []).map((r) => ({
      kind: 'rocket' as const,
      id: r.id,
      x: r.x,
      y: r.y,
      angle: r.angle,
      by: r.by,
      hostile: r.team === 'enemy',
      ...(r.kind === 'shell' ? { shell: true } : {}),
    })),
    grenades: (st.grenades ?? []).map((g) => ({
      kind: 'grenade',
      id: g.id,
      x: g.x,
      y: g.y,
      z: g.z,
      fuse: 1 - g.fuseTicks / grenadeFuseTotal,
      ...(g.molotov ? { molotov: true as const } : {}),
    })),
    coverArcs: liveCoverArcs(world, coverSoldierId),
    ...(st.coverDestroyed?.length ? { coverDestroyed: [...st.coverDestroyed] } : {}),
    ...(st.built?.length ? { builtCover: st.built.map((b) => ({ id: b.id, rect: b.rect })) } : {}),
    turrets: (map.turrets ?? []).map((def, i) => {
      const tu = st.turrets[i]!;
      return {
        kind: 'turret',
        id: def.id,
        x: def.position.x,
        y: def.position.y,
        aim: tu.aim,
        state: tu.mode,
        hp: tu.hp,
        maxHp: tuning.turret.maxHp,
        range: tuning.turret.range,
        ...(tu.mode === 'windup' ? { windup: 1 - tu.windupTicks / windupTotal } : {}),
        ...(tu.targetId ? { targetId: tu.targetId } : {}),
      };
    }),
    ...(st.mountedGuns
      ? {
          mountedGuns: st.mountedGuns.map((g, i) => ({
            id: g.id,
            gun: map.mountedGuns![i]!.kind,
            x: map.mountedGuns![i]!.position.x,
            y: map.mountedGuns![i]!.position.y,
            aim: g.aim,
            wrecked: g.hp <= 0,
            manned: !!crewOf(world, g.id),
            heat: g.heat,
            hot: !!g.overheated,
          })),
        }
      : {}),
    mines: (map.mines ?? []).map((def, i) => ({
      kind: 'mine',
      id: def.id,
      x: def.position.x,
      y: def.position.y,
      state: st.mines[i]!.state,
      triggerRadius: tuning.mine.triggerRadius,
      blastRadius: tuning.mine.blastRadius,
      radius: tuning.mine.radius,
      ...(mineHidden(world, i) ? { hidden: true } : {}),
    })),
    vehicles: st.vehicles.map((v) => {
      const info = lanes[v.lane]!;
      return {
        kind: 'vehicle',
        id: v.id,
        x: v.x,
        y: v.y,
        w: info.w,
        h: info.h,
        heading: info.heading,
        state: v.state,
        hp: v.hp,
        maxHp: tuning.vehicle.maxHp,
      };
    }),
    gates: (map.gates ?? []).map((def, i) => ({
      kind: 'gate',
      id: def.id,
      ...def.rect,
      open: st.gates[i]!.open,
    })),
    levers: (map.levers ?? []).map((def) => ({
      kind: 'lever',
      id: def.id,
      x: def.position.x,
      y: def.position.y,
      on: isLeverOn(world, def),
      targetId: def.targetId,
    })),
    bridges: (map.bridges ?? []).map((def, i) => {
      const b = st.bridges[i]!;
      const charge =
        def.charge && b.state !== 'destroyed'
          ? {
              charge: {
                x: def.charge.x,
                y: def.charge.y,
                radius: tuning.bridge.chargeRadius,
                hp: b.chargeHp,
                maxHp: tuning.bridge.chargeHp,
              },
            }
          : {};
      return {
        kind: 'bridge',
        id: def.id,
        ...def.rect,
        state: b.state,
        raised: bridgeRaised(b, tuning),
        bridgeKind: def.kind,
        axis: def.axis,
        ...charge,
      };
    }),
    objectives: (map.objectives ?? []).map((def, i) => {
      const o = st.objectives[i]!;
      return {
        kind: 'objective',
        id: def.id,
        x: def.position.x,
        y: def.position.y,
        radius: objectiveRadius(def, tuning),
        hp: o.hp,
        maxHp: objectiveMaxHp(def, tuning),
        destroyed: o.destroyed,
        ...(def.target ? { target: true as const } : {}),
        ...(def.bunker ? { bunker: true as const } : {}),
        ...regenView(objectiveRegenProgress(def, o, st.tick, tuning)),
      };
    }),
    capturePoints: (map.capturePoints ?? []).map((def, i) => {
      const cp = st.capturePoints[i]!;
      return {
        kind: 'capturePoint',
        id: def.id,
        nameKey: def.nameKey,
        x: def.position.x,
        y: def.position.y,
        radius: captureRadius(def, tuning),
        stage: cp.stage,
        progress: cp.progress / CAPTURE_FULL,
        contributors: cp.contributors.slice(),
        objective: !!def.objective,
        spawnPointIds: map.spawnPoints
          .filter((sp) => sp.kind === 'capture' && sp.capturePointId === def.id)
          .map((sp) => sp.id),
      };
    }),
    ...targetsView(world),
    events: st.events.slice(),
    missionComplete: st.missionComplete ? { ...st.missionComplete } : null,
  };
}

/** Who must die to win, once they're on the map. */
function targetsView(world: World): Pick<WorldView, 'targets'> {
  const squads = (world.map.squads ?? []).filter((q) => q.objective).map((q) => q.id);
  if (!squads.length) return {};
  const targets = world.state.soldiers
    .filter((s) => s.team === 'enemy' && squads.includes(s.spawnPointId))
    .map((s) => ({ id: s.id, vehicle: !!s.drive, dead: !s.alive }));
  return targets.length ? { targets } : {};
}

/** What's shown of anyone on a mounted gun. */
function mountView(
  world: World,
  s: SoldierState,
): Pick<SoldierView, 'mountedGun' | 'kneeling' | 'windup' | 'windupAim'> {
  const at = mountOf(world, s);
  if (!at) return {};
  const { kind, position, id } = at.def;
  const { mortar } = world.tuning.mountedGuns;
  const min = kind === 'mortar' ? mortar.minRange : 0;
  return {
    mountedGun: { id, kind, ...position, min, max: mountedRange(world, at.def) },
    ...(kind === 'hmg' ? { kneeling: true as const } : {}),
    // Where the shell lands, filling as it reloads.
    ...(kind === 'mortar' ? { windup: mountedReload(world, at), windupAim: s.windupAim } : {}),
  };
}

/** 0 just fired … 1 ready. */
function mountedReload(world: World, { def, gun }: PlacedGun): number {
  const left = gun.nextFireTick - world.state.tick;
  const total = secondsToTicks(world.tuning.mountedGuns[def.kind].cooldownSeconds);
  return Math.max(0, Math.min(1, 1 - left / Math.max(1, total)));
}

/** The gun he could take, nearest first. */
function gunInReach(world: World, s: SoldierState): SoldierView['gunInReach'] {
  let best = Infinity;
  let out: SoldierView['gunInReach'];
  for (const def of world.map.mountedGuns ?? []) {
    const at = placedGun(world, def.id);
    const reach = at && reachToGun(world, s, at);
    if (reach === null || reach >= best) continue;
    best = reach;
    out = { ...def.position, on: true };
  }
  return out;
}

/** The live soldier's aim and icons while he's on a mounted gun. */
function crewAimView(world: World, s: SoldierState, at: PlacedGun): ReturnType<typeof aimView> {
  const { def, gun } = at;
  const t = world.tuning.mountedGuns;
  const hmg = def.kind === 'hmg';
  const ready = mountedReload(world, at);
  return {
    aimSpread: def.kind === 'mortar' ? t.mortar.spread : spreadOf(t[def.kind], 0, gun.recoil),
    ...(hmg ? { gun: 'mg' as const } : def.kind === 'at' ? { gun: 'shell' as const } : {}),
    maxDamageRange: mountedRange(world, def),
    steady: true,
    ...(def.kind === 'mortar'
      ? { lob: { ...def.position, min: t.mortar.minRange, max: t.mortar.maxRange } }
      : {}),
    arc: { center: def.facing, half: halfArc(world.tuning, def) },
    ...(def.kind === 'at' && ready < 1 ? { mount: ready } : {}),
    gunInReach: { ...seatOf(world.tuning, def), on: false },
    loadout: {
      stance: 'deployed',
      coverNear: false,
      canStance: false,
      stanceEnabled: false,
      weapon: hmg ? 'mg' : def.kind === 'at' ? 'cannon' : 'mortar',
      ...(ready < 1 ? { cooldown: 1 - ready } : {}),
      // Cooling down is its reload.
      ...(gun.overheated ? { reloading: Math.min(1, (1 - gun.heat) / (1 - t.hmg.readyHeat)) } : {}),
      canSwap: false,
      bonus: false,
    },
  };
}

/** Aim feedback for the live soldier only: spread, mount progress. */
function aimView(
  world: World,
  s: SoldierState,
): {
  aimSpread?: number;
  mount?: number;
  mounted?: boolean;
  braced?: boolean;
  steady?: boolean;
  braceAim?: number;
  loadout?: LoadoutView;
  gun?: SoldierView['gun'];
  maxDamageRange?: number;
  arc?: { center: number; half: number };
  gunInReach?: NonNullable<SoldierView['gunInReach']>;
  lob?: NonNullable<SoldierView['lob']>;
} {
  const live =
    s.alive &&
    s.team === undefined &&
    (s.viewRole === 'live' || (s.controllable && s.viewRole === undefined));
  if (!live) return {};
  const at = mountOf(world, s);
  if (at) return crewAimView(world, s, at);
  const weapon = roleDef(s.roleId).weapon;
  const gun = gunOf(s, world.tuning);
  const out: ReturnType<typeof aimView> = {
    aimSpread: currentSpread(world, s, s.facing),
    ...(gun ? { gun } : weapon === 'rocket' || weapon === 'flame' ? { gun: weapon } : {}),
  };
  const near = gunInReach(world, s);
  if (near) out.gunInReach = near;
  if (baseRole(s.roleId) === 'mortar' && s.settled === 'deployed') {
    out.lob = { x: s.x, y: s.y, ...mortarBand(world.tuning) };
  }
  const loadout = loadoutView(world, s, weapon, gun);
  if (loadout) out.loadout = loadout;
  if (gun) out.maxDamageRange = gunRange(world, gun, s, s.facing, s);
  if (weapon === 'rocket' || weapon === 'shell') {
    // The Bazooka's / tank's reload fills the same ring.
    const r = reloadProgress(world, s);
    if (r !== null) out.mount = r;
  } else if (s.stance !== undefined && s.settled === undefined) {
    // Settling into a stance: the ring around the reticle fills.
    out.mount = Math.min(1, s.mountTicks / mountTicksNeeded(world.tuning, s.roleId, s.stance));
  }
  // The aim bonus applies: the reticle goes cyan.
  if (stanceBonus(world, s, s.facing) > 0) out.mounted = true;
  const arc = gunArc(world, s);
  if (arc) out.arc = { center: arc.center, half: arc.half };
  if (s.settled !== undefined) {
    out.steady = true;
    // Braced on cover: the camera looks further.
    if (s.braceId !== null) {
      out.braced = true;
      const across = braceAim(world, s);
      if (across !== null) out.braceAim = across;
    }
  }
  return out;
}

/** Whether it carries something to swap to, what, and which one is in hand. */
function swapView(
  s: SoldierState,
  weapon: ReturnType<typeof roleDef>['weapon'],
): Pick<LoadoutView, 'canSwap' | 'other' | 'slot'> {
  if (weapon === 'sniper') {
    return s.sidearm
      ? { canSwap: true, other: 'sniper', slot: 2 }
      : { canSwap: true, other: 'pistol', slot: 1 };
  }
  if (!hasGear(s.roleId, 'sandbags')) return { canSwap: false };
  if (!s.building) return { canSwap: true, other: 'sandbags', slot: 1 };
  return { canSwap: true, other: weapon === 'shell' ? 'cannon' : weapon, slot: 2 };
}

/** The stance and weapon icons' state for the live soldier. */
function loadoutView(
  world: World,
  s: SoldierState,
  weapon: ReturnType<typeof roleDef>['weapon'],
  gun: SoldierView['gun'] | null,
): LoadoutView | undefined {
  const t = world.tuning;
  const lobs = baseRole(s.roleId) === 'mortar' && s.settled === 'deployed';
  const kind: LoadoutView['weapon'] = s.building
    ? 'sandbags'
    : lobs
      ? 'mortar'
      : gun === 'shell' || weapon === 'shell'
        ? 'cannon'
        : gun === 'rocket' || weapon === 'rocket'
          ? 'rocket'
          : weapon === 'grenade' || weapon === 'molotov' || weapon === 'flame'
            ? weapon
            : (gun ?? 'rifle');
  const total = lobs
    ? secondsToTicks(t.mortar.cooldownSeconds * reloadScale(t, s.roleId))
    : weapon === 'grenade' ||
        weapon === 'molotov' ||
        weapon === 'flame' ||
        weapon === 'rocket' ||
        weapon === 'shell'
      ? secondsToTicks(
          (weapon === 'shell' ? shellStats(t, s.roleId) : t[weapon]).cooldownSeconds *
            reloadScale(t, s.roleId),
        )
      : gun && gun !== 'rocket' && gun !== 'shell' && gun !== 'flame'
        ? gunCooldownTicks(t, gun, s.roleId)
        : 1;
  const left = s.nextFireTick - world.state.tick;
  const recharge = s.building ? buildRecharge(world, s) : null;
  const cooldown = s.building
    ? recharge === null
      ? undefined
      : 1 - recharge
    : left > 0
      ? Math.min(1, left / Math.max(1, total))
      : undefined;
  const swapping = swapProgress(world, s);
  const inHand =
    !s.building && gun && gun !== 'rocket' && gun !== 'shell' && gun !== 'flame' ? gun : null;
  const mag = inHand && magazineOf(t, s, inHand);
  const reloading = magazineReload(world, s);
  // A vehicle's other weapon only has its name here; its numbers are its own.
  const fitted = parseRig(s.roleId)?.weapon;
  const variant =
    fitted === 'lmg' || fitted === 'lightCannon' ? fitted : inHand && variantId(s.roleId, inHand);
  const own = weapon === 'mg' || weapon === 'sniper' || baseRole(s.roleId) === 'mortar';
  const stance: LoadoutView['stance'] =
    s.trenchClimb || s.ladderClimb || s.ledgeClimb || climbBar(s, t) !== undefined || goingOver(s)
      ? 'climbing'
      : (s.stance ?? (s.sprinting ? 'sprinting' : 'standing'));
  const driving = !!s.drive;
  const coverNear =
    !driving &&
    braceCover(world, s, {
      angle: s.facing,
      reach:
        weapon === 'sniper'
          ? t.sniper.braceReach
          : weapon === 'mg'
            ? t.mg.braceReach
            : t.brace.reach,
    }) !== null;
  return {
    stance,
    ...(s.stance !== undefined && s.settled === undefined
      ? { settling: Math.min(1, s.mountTicks / mountTicksNeeded(t, s.roleId, s.stance)) }
      : {}),
    coverNear,
    canStance: !driving && (own || s.stance !== undefined || coverNear),
    stanceEnabled: !driving && !s.trenchClimb && !s.ladderClimb && !s.ledgeClimb && !goingOver(s),
    weapon: kind,
    ...(cooldown !== undefined ? { cooldown } : {}),
    ...(inHand && mag ? { rounds: { left: roundsLeft(t, s, inHand)!, size: mag.size } } : {}),
    ...(reloading !== null ? { reloading } : {}),
    ...(hasGear(s.roleId, 'frag') ? { frag: gearCooldown(world, s, 'frag') } : {}),
    ...(hasGear(s.roleId, 'molotov') ? { molotov: gearCooldown(world, s, 'molotov') } : {}),
    ...(variant ? { variant } : {}),
    ...(swapping !== null ? { swapping } : {}),
    ...swapView(s, weapon),
    bonus: stanceBonus(world, s, s.facing) > 0,
  };
}

/** Cover arcs around the live soldier: partial cover, walls and closed gates. */
function liveCoverArcs(world: World, soldierId?: SoldierId): CoverArc[] {
  const live = world.state.soldiers.find(
    (s) =>
      (soldierId === undefined || s.id === soldierId) &&
      s.alive &&
      s.team === undefined &&
      (s.viewRole === 'live' || (s.controllable && s.viewRole === undefined)),
  );
  if (!live) return [];
  const r = world.tuning.cover.indicatorRadius;
  const pieces: { rect: Rect; value: number }[] = [
    ...standingCover(world).map((c) => ({ rect: c.rect, value: c.bullet })),
    ...world.map.walls.map((rect) => ({ rect, value: 1 })),
    ...dynamicBlockers(world)
      .filter((b) => b.blocksShots)
      .map((b) => ({ rect: b.rect, value: 1 })),
  ];
  const arcs = coverArcs(live, pieces, r);
  if (!live.drive && trenchAt(world.map.concealment, live)) {
    arcs.push({ angle: 0, halfWidth: Math.PI, value: world.tuning.concealment.trench.dodge });
  }
  return arcs;
}

export type { SoldierFlags, SoldierId, SoldierInput, SoldierState } from './entities/soldier';
export { fireRifle, castRay, hasLineOfSight } from './combat/shots';
export { fireGun, trySoldierFire } from './combat/guns';
export { interact } from './entities/lever';
export { isSpawnPointOpen } from './world/spawn-points';
export { findPath, isWalkable, isSegmentWalkable, pathLength, syncNav } from './world/nav';

function regenView(p: number | null): { regen?: number } {
  return p === null ? {} : { regen: p };
}

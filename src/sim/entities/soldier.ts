import { climbSpeed } from '../world/elevation';
import type { DeckSpot } from './boat';
import { footingOf, terrainSpeed } from '../world/ground';
import { WEATHER_TUNING, type Tuning, type VehicleDrive } from '../../content/tuning';
import { DT, type Tick } from '../core/time';
import { clampLength, type Vec2 } from '../core/vec';
import { alsoSolid, moveCircle } from '../world/collision';
import {
  rectContains,
  type ConcealmentArea,
  type LadderDef,
  type MapDef,
  type Rect,
  type SpawnPointId,
} from '../world/map';
import { roofAt, snowDepth } from '../world/atmosphere';
import type { EmoteId, RoleId, StanceId } from '../../contracts/mission';
import { baseRole, roleDef } from '../../content/roles';
import { parseKit, parseRig, vehicleOf } from '../../content/loadouts';
import type { AiState } from '../ai/brain';
import { moveInConcealment, type TrenchClimb } from '../world/cover-movement';

import { canClimb, ledgesNear, startLedge, stepLedge, type LedgeClimb } from '../world/ledge';
import { cliffsOf } from '../world/height-map';
import { climbLadder, raisedEdges, type LadderClimb } from '../world/ladder';

export type SoldierId = string;

/** What a controlled soldier wants to do this tick. Produced by input sources, never by the sim. */
export interface SoldierInput {
  /** Desired movement; each axis in [-1, 1]. Length is clamped to 1. */
  move: Vec2;
  /** Aim direction in radians (see core/vec.ts convention). */
  aim: number;
  fire: boolean;
  interact: boolean;
  /** One-shot callout selected this tick. */
  emote?: EmoteId;
  /**
   * (07-c) Distance from the soldier to the aim point (the cursor). The Grenadier throws this far
   * ([D37]). Absent: a mid-range throw.
   */
  aimDistance?: number;
  /** (07-e) Sprint held ([D49]): faster, but no firing or throwing while it moves you. */
  sprint?: boolean;
  /**
   * (PHASE20, [D160]) The stance button is held (edge-triggered in the sim, like interact):
   * a press steadies the soldier (braced on cover, prone, deployed) or stands it up.
   */
  stance?: boolean;
  /** (PHASE20) The weapon button is held (edge-triggered): a Sniper swaps pistol and rifle. */
  swap?: boolean;
  /** (PHASE27, [D231]) The reload button is held (edge-triggered): tops up a part-used magazine. */
  reload?: boolean;
  /** (PHASE27) Throw a frag grenade (the gear) at the aim point; held, again each time it's ready. */
  frag?: boolean;
  /** ([D234]) The same for a Molotov. */
  molotov?: boolean;
  /** ([D261]) Aiming a throw (its button held): no shooting meanwhile. */
  aimingThrow?: boolean;
  /**
   * (PHASE20) Stance and weapon choice done for you, the way it always was: stand still by cover
   * (or, a Sniper, anywhere) and you settle in; move and you let go. Absent = auto: the AI and
   * every scripted input. The player's controls send `false` unless they turned auto on.
   */
  autoStance?: boolean;
  autoWeapon?: boolean;
  /**
   * ([D260]) Tops up a part-used magazine by itself after a pause. Absent = yes: the AI, the
   * autopilots and every scripted input. The player's controls send `false`.
   */
  autoReload?: boolean;
}

export const IDLE_INPUT: SoldierInput = Object.freeze({
  move: Object.freeze({ x: 0, y: 0 }),
  aim: 0,
  fire: false,
  interact: false,
});

/** Plain-data soldier state (structured-clone safe for snapshots). */
export interface SoldierState {
  iceStep?: Vec2;
  groundStride?: number;
  id: SoldierId;
  ordinal: number;
  spawnPointId: SpawnPointId;
  x: number;
  y: number;
  facing: number;
  hp: number;
  alive: boolean;
  /** Driven by player input this tick (vs. an echo controller in later phases). */
  controllable: boolean;
  /** False for static figures: no collision, can't be hit, don't count for anything. */
  interactive: boolean;
  /** HP floor while in a lead-in ([D5]): damage applies, but HP can't drop below this. */
  minHp: number;
  /**
   * Pushes other soldiers during separation but is never pushed itself ([E8]: on-schedule echoes).
   * Walls and closing gates still push it.
   */
  kinematic: boolean;
  /** (07-c) Role ([D36]); absent = 'rifleman'. */
  roleId?: RoleId;
  /** (07-d) Absent = 'player' (ours: live, echoes, statics). 'enemy' = AI-driven ([D44]). */
  team?: 'enemy';
  /** (07-d) AI state of an enemy soldier ([D44]). */
  ai?: AiState;
  /** (07-c) Grenadier: ticks the throw has been wound up (0 = not winding up). */
  windupTicks: number;
  /** (07-c) Grenadier: aimed distance during the current wind-up (for the view's ring). */
  windupAim: number;
  /** (07-c) Gun recoil, radians of extra spread; recovers every tick ([D39]). */
  recoil: number;
  /**
   * (PHASE20, [D160]) The stance being settled into or held; absent = standing. It counts
   * `mountTicks` up to what the stance takes (`mountTicksNeeded`); only then does it do anything.
   */
  stance?: StanceId;
  /** (PHASE20) The stance fully settled into (the one that counts), or absent. */
  settled?: StanceId;
  /** (2026-12, [D198]) Where a set-up gun's arc is centred (radians); absent: free aim. */
  arcCenter?: number;
  /** Ticks spent settling into `stance` ([D40]). */
  mountTicks: number;
  /** The cover piece braced or deployed on, or null. */
  braceId: string | null;
  /** (PHASE20) A Sniper has its pistol out (absent: the rifle). */
  sidearm?: boolean;
  /** (PHASE20) No firing until this tick: a weapon swap in progress. */
  swapUntil?: Tick;
  /** (PHASE24, [D183]) An Engineer holding sandbags instead of its gun (Q). */
  building?: boolean;
  /** (PHASE24, [D189]) The next tick an Engineer may build again. */
  nextBuildTick?: Tick;
  /** (PHASE20) The stance / weapon buttons were held last tick (they're edge-triggered). */
  stanceHeld?: boolean;
  swapHeld?: boolean;
  /** Earliest tick the rifle may fire again. */
  nextFireTick: Tick;
  /** (PHASE27, [D231]) Rounds left in a gun's magazine; absent: full. */
  rounds?: Partial<Record<'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun', number>>;
  /** (PHASE27) Reloading `gun` until this tick; no shots meanwhile. */
  reload?: { gun: 'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun'; until: Tick };
  /** (PHASE27) The last tick this soldier's own gun fired (a pause tops up the magazine). */
  shotTick?: Tick;
  reloadHeld?: boolean;
  /** (PHASE27) Earliest tick the next frag grenade (the gear) can be thrown. */
  nextFragTick?: Tick;
  /** ([D234]) …and the next Molotov. */
  nextMolotovTick?: Tick;
  /** ([D261]) Its hands are busy with a throw until this tick: no shooting. */
  throwingUntil?: Tick;
  /**
   * (07-c) How far the soldier moved last movement step, as a fraction of a full-speed step
   * (0..1). Live shots spread more the higher it is ([D35]).
   */
  moveFrac: number;
  /** (07-e) Sprinting this tick ([D49]): no firing or throwing. */
  sprinting?: boolean;
  /** ([D313]) His pose, for where his head is (`head.ts`): 0 standing (absent) to 1 lying down. */
  down?: number;
  /** ([D313]) Running flat out, leaning forward. */
  leaning?: true;
  /** Actual shots, throws and launches reveal both controlled soldiers and echoes. */
  lastFiredTick?: Tick;
  /** ([D237]) The last of those with a muzzle flash (a silencer has none): what gives you away. */
  lastFlashTick?: Tick;
  trenchClimb?: TrenchClimb;
  ladderClimb?: LadderClimb;
  ledgeClimb?: LedgeClimb;
  /** ([D296]) Left the map alive (`alive` is false too): it isn't shown any more. */
  gone?: true;
  /** ([D295]) On a gunboat: it goes where the boat goes, alive or dead. */
  deck?: DeckSpot;
  /** ([D299]) Its machine gun or mortar is the heavy, fixed kind. */
  heavyGuns?: true;
  /** Its squad's own `skill.enemyHpScale`, if it has one (see `fullHp`). */
  squadHp?: number;
  /** (PHASE16) Last tick this soldier took damage ([D133]: regeneration waits after it). */
  hurtTick?: Tick;
  /** (PHASE24, [D185]) Last tick a Medic's aura healed this soldier (drawn, not used by rules). */
  healTick?: Tick;
  /** (PHASE26) How much it's on fire (0..1; absent: not), and who did that. */
  burning?: number;
  burnedBy?: string;
  /**
   * (PHASE12-b) A vehicle's driving state ([D63], [D64]); absent for soldiers. For a vehicle,
   * `facing` is the hull's heading (what's recorded); the turret aims separately.
   */
  drive?: DriveState;
  /** Interact was held last tick (interact is edge-triggered). */
  interactHeld: boolean;
  deathTick: Tick | null;
  /** e.g. 'turret', 'mine', 'vehicle', 'bridgeCollapse'. */
  deathCause: string | null;
  /** Presentation only: direction away from the lethal damage source. */
  deathDirection?: number;
  /** ([D308]) Killed by a headshot: the helmet goes flying. */
  deathCritical?: true;
  /** Visual state of infantry remains scattered by an explosion. */
  blastRemains?: {
    tick: Tick;
    direction: number;
    force?: number;
    severity?: 1 | 2 | 3;
    havoc?: number;
  };
  /**
   * (03-a) Presentation override for `WorldView.role`. Absent: derived from the flags
   * (controllable → live, interactive → echo, else static). 'live' marks the player's soldier
   * while an echo controller drives it through a lead-in; 'interrupted' marks a frozen echo.
   */
  /** 'ally' ([D296]): one of a squad on our side, played by the AI; drawn like an echo. */
  viewRole?: 'live' | 'interrupted' | 'ally';
}

/** (PHASE12-b) A vehicle's driving state. Plain data (snapshots). */
export interface DriveState {
  /** Signed speed along the hull, units/s (negative = reversing). */
  speed: number;
  /** Turret angle, radians. */
  turret: number;
  /** Last tick each soldier was run over by this one ([D66]), by id. */
  hits: Record<string, number>;
}

/** Optional flags for a new soldier. Defaults: a live, interactive, killable soldier. */
export interface SoldierFlags {
  /** (07-c) Set at spawn only. */
  roleId?: RoleId;
  /** (07-d) Set at spawn only. Default 'player'. */
  team?: SoldierTeam;
  controllable?: boolean;
  interactive?: boolean;
  minHp?: number;
  kinematic?: boolean;
}

export function createSoldier(
  id: SoldierId,
  ordinal: number,
  spawnPointId: SpawnPointId,
  position: Vec2,
  facing: number,
  tuning: Tuning,
  flags: SoldierFlags = {},
): SoldierState {
  return {
    id,
    ordinal,
    spawnPointId,
    x: position.x,
    y: position.y,
    facing,
    hp: soldierMaxHp(tuning, flags.roleId, flags.team),
    ...(isVehicleRole(flags.roleId) ? { drive: { speed: 0, turret: facing, hits: {} } } : {}),
    alive: true,
    controllable: flags.controllable ?? true,
    interactive: flags.interactive ?? true,
    minHp: flags.minHp ?? 0,
    kinematic: flags.kinematic ?? false,
    ...(flags.roleId && flags.roleId !== 'rifleman' ? { roleId: flags.roleId } : {}),
    ...(flags.team === 'enemy' ? { team: 'enemy' as const } : {}),
    windupTicks: 0,
    windupAim: 0,
    recoil: 0,
    mountTicks: 0,
    braceId: null,
    nextFireTick: 0,
    moveFrac: 0,
    interactHeld: false,
    deathTick: null,
    deathCause: null,
  };
}

export type SoldierTeam = 'player' | 'enemy';

/** (07-d) A soldier's team ([D44]). */
export function teamOf(s: SoldierState): SoldierTeam {
  return s.team ?? 'player';
}

/** (07-d) One of ours (the player's side), alive and interactive. */
export function isOurEligible(s: SoldierState): boolean {
  return s.alive && s.interactive && s.team === undefined;
}

/** Alive and interactive: can be hit, triggers mines, is targeted by turrets, collides. */
export function isEligible(s: SoldierState): boolean {
  return s.alive && s.interactive;
}

export function isExplosiveDeath(cause: string | null | undefined): boolean {
  return (
    cause === 'mine' ||
    cause === 'grenade' ||
    cause === 'rocket' ||
    cause === 'shell' ||
    cause === 'drum'
  );
}

/** (PHASE12-b) Is this role a vehicle ([D63])? */
export function isVehicleRole(roleId: RoleId | undefined): boolean {
  return vehicleOf(roleId) !== null;
}

/** (PHASE12-b) A vehicle's driving numbers, or null for a soldier. */
export function aimWithinVehicleArc(
  tuning: Tuning,
  roleId: RoleId | undefined,
  facing: number,
  aim: number,
): boolean {
  const arc = driveOf(tuning, roleId)?.gunHalfArc;
  return arc === undefined || Math.abs(wrapAngle(aim - facing)) <= (arc * Math.PI) / 180;
}

export function driveOf(tuning: Tuning, roleId: RoleId | undefined): VehicleDrive | null {
  const v = vehicleOf(roleId);
  if (!v) return null;
  const d = tuning.drive[v];
  // ([D239]) A lighter or heavier body.
  const rig = parseRig(roleId);
  const k = rig ? tuning.loadout.vehicles.bodies[v][rig.body].speed : 1;
  return k === 1
    ? d
    : { ...d, maxSpeed: d.maxSpeed * k, reverseSpeed: d.reverseSpeed * k, accel: d.accel * k };
}

/** (PHASE12-b) Collision radius against walls (a vehicle's body, else the soldier's). */
export function wallRadiusOf(tuning: Tuning, s: SoldierState): number {
  return driveOf(tuning, s.roleId)?.bodyRadius ?? tuning.soldier.wallRadius;
}

/** (PHASE12-b) Hit circle radius (a vehicle's body, else the soldier hitbox). */
export function hitRadiusOf(tuning: Tuning, s: Pick<SoldierState, 'roleId'>): number {
  return driveOf(tuning, s.roleId)?.bodyRadius ?? tuning.soldier.hitboxRadius;
}

/**
 * (PHASE12-a) Max HP by role ([D61]: the Shotgunner is tougher). (PHASE16) Enemies ×
 * `ai.enemyHpScale`: many weaker enemies ([D136]).
 */
export function soldierMaxHp(
  tuning: Tuning,
  roleId: RoleId | undefined,
  team?: SoldierTeam,
): number {
  const scale = team === 'enemy' ? tuning.ai.enemyHpScale : 1;
  return Math.round(tuning.soldier.maxHp * roleStat(tuning, roleId).hp * scale);
}

/**
 * This soldier's own full health: `soldierMaxHp`, or what its squad was given
 * (`skill.enemyHpScale`). A squad made weak isn't a wounded one: it doesn't flee or heal past it.
 */
export function fullHp(
  tuning: Tuning,
  s: Pick<SoldierState, 'roleId' | 'team' | 'squadHp'>,
): number {
  const max = soldierMaxHp(tuning, s.roleId, s.team);
  if (s.squadHp === undefined || s.team !== 'enemy') return max;
  return Math.max(1, Math.round((max / tuning.ai.enemyHpScale) * s.squadHp));
}

/** (PHASE12-a) Walking speed by role ([D62]: the Bazooka is slower). */
export function soldierSpeed(tuning: Tuning, roleId: RoleId | undefined): number {
  return tuning.soldier.speed * roleStat(tuning, roleId).speed;
}

/** (PHASE27, [D227]) A role's HP and speed multipliers; a kit's come from its pieces. */
function roleStat(t: Tuning, roleId: RoleId | undefined): { hp: number; speed: number } {
  const kit = parseKit(roleId);
  if (!kit) return t.roleStats?.[baseRole(roleId)] ?? { hp: 1, speed: 1 };
  const l = t.loadout;
  const c = l.classes[kit.classId];
  return {
    hp: c.hp,
    speed:
      c.speed *
      (l.weaponSpeed[kit.weapon] ?? 1) *
      l.armor[kit.armor].speed *
      (kit.gear.includes('boots') ? l.gear.boots.speed : 1),
  };
}

/** (PHASE27) How far this soldier sees, × the usual range: its role's eyes, or its binoculars. */
export function sightShare(t: Tuning, roleId: RoleId | undefined): number {
  const own = roleDef(roleId).ai.sight ?? 1;
  const kit = parseKit(roleId);
  if (!kit) return own;
  // ([D306]) And its class's: Recon sees further, whatever it carries.
  const eyes = kit.gear.includes('binoculars')
    ? Math.max(own, t.loadout.gear.binoculars.sight)
    : own;
  return eyes * t.loadout.classes[kit.classId].sight;
}

/** Static geometry that blocks soldier movement. */
function shelteredWater(map: MapDef): Rect[] {
  return (map.roofs ?? []).flatMap((roof) =>
    map.water.flatMap((water) => {
      const x = Math.max(roof.x, water.x);
      const y = Math.max(roof.y, water.y);
      const w = Math.min(roof.x + roof.w, water.x + water.w) - x;
      const h = Math.min(roof.y + roof.h, water.y + water.h) - y;
      return w > 0 && h > 0 ? [{ x, y, w, h }] : [];
    }),
  );
}

export function movementSolids(map: MapDef, vehicle = false): Rect[] {
  return [
    ...map.walls,
    ...(map.raisedGround ?? []).flatMap(raisedEdges),
    ...cliffsOf(map.heights).walls,
    ...(vehicle ? cliffsOf(map.heights).ledges : []),
    ...(map.ice && !vehicle ? shelteredWater(map) : map.water),
    ...(map.bounds ?? []),
    ...(map.cover ?? []).map((c) => c.rect),
  ];
}

/** What stops a vehicle: what stops soldiers (`solids`), and frozen water and climbable cliffs. */
export function vehicleSolidsOf(map: MapDef, solids: readonly Rect[]): readonly Rect[] {
  return alsoSolid(alsoSolid(solids, map.ice ? map.water : []), cliffsOf(map.heights).ledges);
}

/**
 * How fast someone went this tick, × a walk on level ground. In steps, so that a life played live
 * and its recording (whose positions are rounded) agree.
 */
export function moveFraction(moved: number, walk: number, tuning: Tuning): number {
  if (walk <= 0) return 0;
  return Math.round(Math.min(tuning.soldier.sprintMultiplier, moved / walk) * 32) / 32;
}

/** Applies one tick of movement + facing from input. Mutates `s`. */
export function stepSoldierMovement(
  s: SoldierState,
  input: SoldierInput,
  solids: readonly Rect[],
  tuning: Tuning,
  areas?: readonly ConcealmentArea[],
  ladders?: readonly LadderDef[],
  map?: MapDef,
  tick: Tick = 0,
): void {
  if (!s.alive) return;
  const depth =
    map &&
    map.weather?.kind === 'snow' &&
    !roofAt(map, s) &&
    !map.water.some((water) => rectContains(water, s))
      ? snowDepth(map, tick)
      : 0;
  const drive = driveOf(tuning, s.roleId);
  let speedScale =
    terrainSpeed(map, s, footingOf(s.roleId)) * (1 - depth * WEATHER_TUNING.snowMaxSlowdown);
  if (drive) {
    const back = (s.drive?.speed ?? 0) < 0 ? -1 : 1;
    const way = { x: Math.cos(s.facing) * back, y: Math.sin(s.facing) * back };
    speedScale *= climbSpeed(map, tuning.elevation, s, way);
    stepVehicleMovement(s, input, solids, tuning, drive, speedScale);
    return;
  }
  const dir = clampLength(input.move, 1);
  speedScale *= climbSpeed(map, tuning.elevation, s, dir);
  const walk = soldierSpeed(tuning, s.roleId) * DT;
  // (PHASE24, [D179]) A Shotgunner's trigger ends its sprint, so it fires this tick.
  const triggerStops =
    !!input.fire && tuning.shotgun.fireCancelsSprint && roleDef(s.roleId).weapon === 'shotgun';
  const sprinting = !!input.sprint && !triggerStops && (dir.x !== 0 || dir.y !== 0);
  // (PHASE20) Prone, a Sniper crawls ([D160]).
  const crawl = s.stance === 'prone' ? tuning.stance.proneMoveMultiplier : 1;
  const step = sprinting ? walk * tuning.soldier.sprintMultiplier : walk * crawl;
  const delta = { x: dir.x * step * speedScale, y: dir.y * step * speedScale };
  const onIce = (p: Vec2) =>
    !!map?.ice && !roofAt(map, p) && map.water.some((water) => rectContains(water, p));
  if (onIce(s)) {
    const grip = WEATHER_TUNING.iceSteering;
    delta.x = (s.iceStep?.x ?? 0) * (1 - grip) + delta.x * grip;
    delta.y = (s.iceStep?.y ?? 0) * (1 - grip) + delta.y * grip;
  }
  const wasClimbing = !!(s.trenchClimb || s.ladderClimb || s.ledgeClimb);
  const radius = tuning.soldier.wallRadius;
  const ledges = map?.heights && !s.ladderClimb ? ledgesNear(map, s, radius + step + 2) : [];
  if (map && ledges.length && !s.ledgeClimb && canClimb(s.roleId))
    startLedge(s, dir, radius, ledges, solids, map, tuning);
  const onLedge = stepLedge(s, dir, DT);
  if (onLedge) delete s.trenchClimb;
  const around = alsoSolid(solids, ledges);
  const ladderPosition =
    !onLedge && ladders?.length && climbLadder(s, dir, walk, around, tuning, ladders, !s.ai);
  if (ladderPosition) delete s.trenchClimb;
  const next =
    onLedge ||
    ladderPosition ||
    (areas?.length
      ? moveInConcealment(s, dir, delta, walk, around, tuning, areas)
      : moveCircle(s, delta, radius, around));
  // (07-e) Relative to a walk: a sprint is above 1 (more spread, harder to hit, [D49], [D50]).
  const moved = Math.hypot(next.x - s.x, next.y - s.y);
  if (!ladderPosition && onIce(next)) s.iceStep = { x: next.x - s.x, y: next.y - s.y };
  else if (s.iceStep) delete s.iceStep;
  s.moveFrac = ladderPosition ? 0 : moveFraction(moved, walk, tuning);
  s.sprinting =
    sprinting && moved > 0 && !wasClimbing && !onLedge && !s.trenchClimb && !s.ladderClimb;
  s.x = next.x;
  s.y = next.y;
  s.facing = input.aim;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);

/**
 * (PHASE12-b) One tick of driving ([D64]). The stick is a compass direction: the hull turns
 * toward it, then the vehicle drives. A tank turns on the spot and only throttles up once it
 * points within `alignDegrees`; a truck can't turn standing still, so it rolls at `crawlSpeed`
 * while turning and speeds up once pointed the right way. Pulling (nearly) straight back
 * reverses. The turret turns toward the aim at its own rate.
 */
function stepVehicleMovement(
  s: SoldierState,
  input: SoldierInput,
  solids: readonly Rect[],
  tuning: Tuning,
  d: VehicleDrive,
  speedScale: number,
): void {
  const dv = (s.drive ??= { speed: 0, turret: s.facing, hits: {} });
  const mag = Math.min(1, Math.hypot(input.move.x, input.move.y));
  let target = 0;
  if (mag > 0.15) {
    const want = Math.atan2(input.move.y, input.move.x);
    const back = Math.abs(wrapAngle(want - s.facing));
    const reverse = back > Math.PI - (tuning.drive.reverseArc * Math.PI) / 360;
    const heading = reverse ? wrapAngle(want + Math.PI) : want;
    const diff = wrapAngle(heading - s.facing);
    let rate = d.turnRate;
    if (!d.turnInPlace) rate *= Math.min(1, Math.abs(dv.speed) / Math.max(1, d.crawlSpeed));
    const turn = Math.max(-rate * DT, Math.min(rate * DT, diff));
    s.facing = wrapAngle(s.facing + turn);
    const aligned = Math.abs(wrapAngle(heading - s.facing)) <= (d.alignDegrees * Math.PI) / 180;
    const top = (reverse ? d.reverseSpeed : d.maxSpeed) * mag;
    target = aligned ? top : d.turnInPlace ? 0 : Math.min(top, d.crawlSpeed);
    if (reverse) target = -target;
  }
  const slowing =
    Math.sign(target) !== Math.sign(dv.speed) || Math.abs(target) < Math.abs(dv.speed);
  dv.speed = approach(dv.speed, target, (slowing ? d.brake : d.accel) * DT);
  const step = dv.speed * DT * speedScale;
  const dir = { x: Math.cos(s.facing) * step, y: Math.sin(s.facing) * step };
  const next = moveCircle({ x: s.x, y: s.y }, dir, d.bodyRadius, solids);
  const moved = Math.hypot(next.x - s.x, next.y - s.y);
  // Bumped into something: lose most of the speed.
  if (Math.abs(step) > 0.5 && moved < Math.abs(step) * 0.5) dv.speed *= 0.5;
  s.moveFrac = Math.min(1, moved / Math.max(1e-6, d.maxSpeed * DT));
  s.sprinting = false;
  s.x = next.x;
  s.y = next.y;
  const tr = d.turretTurnRate * DT;
  dv.turret = wrapAngle(dv.turret + Math.max(-tr, Math.min(tr, wrapAngle(input.aim - dv.turret))));
  if (d.gunHalfArc !== undefined) {
    const limit = (d.gunHalfArc * Math.PI) / 180;
    const offset = wrapAngle(dv.turret - s.facing);
    dv.turret = wrapAngle(s.facing + Math.max(-limit, Math.min(limit, offset)));
  }
}

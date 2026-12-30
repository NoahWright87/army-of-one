import { flareView, litByFlare } from './flare';
import { baseRole, hasGear } from '../../content/roles';
import { parseKit, vehicleOf } from '../../content/loadouts';
import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import { hash01 } from '../core/hash';
import { POSITION_QUANTUM } from '../../contracts/quantize';
import { secondsToTicks, type Tick } from '../core/time';
import { distanceSq, type Vec2 } from '../core/vec';
import { teamOf, type SoldierState } from '../entities/soldier';
import type { BaseRoleId, RoleId } from '../../contracts/mission';
import { soldierIndex } from '../soldier-index';
import type { World } from '../state';
import { rayCircle, rayRect } from './collision';
import { fireScapeOf } from './fire-state';
import { bushLeftBetween, isBurnt, type FireScape } from './fire-view';
import { atmosphericTransmission, roofAt, weatherSight, type Atmosphere } from './atmosphere';
import { heightOver, heightShare, withHeight, type ElevationTuning } from './elevation';
import { depthInRect, rectContains, type ConcealmentArea } from './map';

export { depthInRect };

export interface SmokeCloud extends Vec2 {
  id: string;
  radius: number;
  start: Tick;
  end: Tick;
}

export interface SmokeView extends Vec2 {
  id: string;
  radius: number;
  density: number;
  /** Visibility multiplier when looking through the cloud. */
  transmission: number;
}

export function trenchAt(areas: readonly ConcealmentArea[] | undefined, p: Vec2) {
  return areas?.find((area) => area.kind === 'trench' && rectContains(area.rect, p));
}

/** Distance to the first exposed lip along a ray that starts inside a trench. */
export function trenchExitDistance(
  areas: readonly ConcealmentArea[] | undefined,
  from: Vec2,
  dir: Vec2,
  limit: number,
): number {
  let trench = trenchAt(areas, from);
  let exit = Infinity;
  while (trench) {
    const r = trench.rect;
    const x = Math.abs(dir.x) < 1e-10 ? Infinity : ((dir.x > 0 ? r.x + r.w : r.x) - from.x) / dir.x;
    const y = Math.abs(dir.y) < 1e-10 ? Infinity : ((dir.y > 0 ? r.y + r.h : r.y) - from.y) / dir.y;
    exit = Math.min(x, y);
    if (exit > limit) break;
    const past = exit + POSITION_QUANTUM;
    const next = trenchAt(areas, { x: from.x + dir.x * past, y: from.y + dir.y * past });
    if (next === trench) break;
    trench = next;
  }
  return exit;
}

export function markFired(world: World, by: string, flash = true): void {
  const soldier = soldierIndex(world.state.soldiers).get(by);
  if (!soldier) return;
  soldier.lastFiredTick = world.state.tick;
  if (flash) soldier.lastFlashTick = world.state.tick;
}

export function addSmoke(world: World, id: string, at: Vec2, blastRadius: number): void {
  const { smoke } = world.tuning.concealment;
  const start = world.state.tick;
  const end = start + secondsToTicks(smoke.seconds);
  if (end <= start || smoke.radiusMultiplier <= 0 || blastRadius <= 0) return;
  (world.state.smoke ??= []).push({
    id,
    x: at.x,
    y: at.y,
    radius: blastRadius * smoke.radiusMultiplier,
    start,
    end,
  });
}

function density(cloud: SmokeCloud, tick: Tick): number {
  return Math.max(0, Math.min(1, (cloud.end - tick) / (cloud.end - cloud.start)));
}

function transmission(strength: number, tuning: Tuning['concealment']): number {
  return 1 - strength * (1 - tuning.smoke.visibility);
}

export function smokeView(world: World): SmokeView[] | undefined {
  const { smoke, tick } = world.state;
  if (!smoke?.length) return undefined;
  return smoke.map((cloud) => {
    const { id, x, y, radius } = cloud;
    const strength = density(cloud, tick);
    return {
      id,
      x,
      y,
      radius,
      density: strength,
      transmission: transmission(strength, world.tuning.concealment),
    };
  });
}

export function onRaisedGround(world: World, p: Vec2): boolean {
  return world.map.raisedGround?.some((r) => rectContains(r, p)) ?? false;
}

/** The higher you stand, the easier you are to see ([D311]). */
function highVisibility(world: World, p: Vec2): number {
  if (onRaisedGround(world, p)) return world.tuning.ladder.visibility;
  const t = world.tuning.elevation;
  return withHeight(heightShare(world.map, t, p), t.visibility);
}

/**
 * (2026-12, [D202]) How much of `s` shows through what hides it (bushes, smoke; 1: nothing):
 * not a trench, lying prone or firing, only what stands between it and whoever looks.
 */
export function obscuredShare(world: World, s: SoldierState): number {
  const t = world.tuning.concealment;
  let share = 1;
  if (!s.drive && !isBurnt(fireScapeOf(world), s)) {
    for (const area of world.map.concealment ?? []) {
      if (area.kind !== 'bush') continue;
      const depth = depthInRect(s, area.rect);
      if (depth < 0) continue;
      const fullDepth = Math.min(t.bush.entryDepth, area.rect.w / 2, area.rect.h / 2);
      const k = fullDepth > 0 ? Math.min(1, depth / fullDepth) : 1;
      share *= 1 - k * (1 - t.bush.visibility);
    }
  }
  for (const cloud of world.state.smoke ?? []) {
    if (distanceSq(s, cloud) < cloud.radius ** 2) {
      share *= transmission(density(cloud, world.state.tick), t);
    }
  }
  return share;
}

export function soldierVisibility(
  world: World,
  s: SoldierState,
  /** ([D305]) Whoever looks notices a muzzle flash this many ticks late (the AI's eyes). */
  noticeTicks = 0,
): number {
  if (!s.alive) return 1;
  const t = world.tuning.concealment;
  let visibility = highVisibility(world, s);
  // (PHASE21) Lying prone is a little harder to see ([D161]); bracing against cover isn't.
  if (s.settled === 'prone') visibility *= t.proneVisibility;
  // (PHASE27, [D229]) A ghillie suit.
  const kit = parseKit(s.roleId);
  if (kit) visibility *= world.tuning.loadout.armor[kit.armor].visibility;
  // (2026-12, [D197]) Vehicles are big: seen from further away.
  if (s.drive)
    visibility *=
      vehicleOf(s.roleId) === 'tank' ? t.vehicleVisibility.tank : t.vehicleVisibility.truck;
  visibility = hiddenAt(world, s, !s.drive, visibility);
  const age = world.state.tick - (s.lastFlashTick ?? -Infinity);
  const revealTicks = secondsToTicks(t.firingSeconds);
  if (age >= noticeTicks && age < revealTicks)
    visibility += t.firingBonus * (1 - age / revealTicks);
  if (s.sprinting) visibility += t.sprintBonus;
  const lit = litByFlare(flareView(world), world.map, s);
  if (lit > 0) visibility += world.tuning.flare.visibilityBonus * lit;
  // (PHASE26) A soldier on fire is hard to miss.
  if (s.burning) visibility += world.tuning.fire.soldier.visibilityBonus * s.burning;
  return Math.max(t.minVisibility, visibility);
}

/**
 * (2026-12, [D208]) How visible a soldier on foot standing still at `p` would be, from the place
 * alone: raised ground (over 1), a trench, a bush (by depth), an outcrop, smoke (by density) — any
 * map concealment, nothing about the soldier (prone, firing, sprinting) or the observer (mist,
 * fog, rain lie between: see `atmosphericTransmission`).
 */
export function placeVisibility(world: World, p: Vec2): number {
  return hiddenAt(world, p, true, highVisibility(world, p));
}

/** `visibility` × what hides at `p` (map concealment on foot; smoke always). */
function hiddenAt(world: World, p: Vec2, onFoot: boolean, visibility: number): number {
  const t = world.tuning.concealment;
  if (onFoot) {
    if (trenchAt(world.map.concealment, p)) visibility *= t.trench.visibility;
    const burnt = isBurnt(fireScapeOf(world), p); // (PHASE26) nothing left to hide in
    for (const area of world.map.concealment ?? []) {
      const depth = depthInRect(p, area.rect);
      if (depth < 0) continue;
      if (area.kind === 'outcrop') {
        visibility *= t.outcrop.visibility;
        continue;
      }
      if (area.kind !== 'bush' || burnt) continue;
      const fullDepth = Math.min(t.bush.entryDepth, area.rect.w / 2, area.rect.h / 2);
      const share = fullDepth > 0 ? Math.min(1, depth / fullDepth) : 1;
      visibility *= 1 - share * (1 - t.bush.visibility);
    }
  }
  for (const cloud of world.state.smoke ?? []) {
    if (distanceSq(p, cloud) < cloud.radius ** 2) {
      visibility *= transmission(density(cloud, world.state.tick), t);
    }
  }
  return visibility;
}

export interface SightSettings {
  minVisibility: number;
  bushVisibility: number;
  outcropVisibility: number;
  mistAttenuation: number;
  fogAttenuation: number;
  /** (PHASE24, [D188]) Concealment piercing by observer role (`tuning.concealment.pierce`). */
  pierce?: Partial<Record<BaseRoleId, number>>;
  /** (PHASE27) What binoculars pierce, for a kit that has them. */
  binoculars?: number;
  /** ([D304]) What looking down from high ground is worth. */
  elevation?: ElevationTuning;
  /** (PHASE24, [D182]) How far a Scout reveals for its team (world units). */
  scoutReach?: number;
}

export function sightSettings(
  t: Tuning['concealment'],
  sightRange?: number,
  binoculars?: number,
): SightSettings {
  return {
    ...(binoculars !== undefined ? { binoculars } : {}),
    pierce: t.pierce,
    ...(sightRange !== undefined ? { scoutReach: sightRange * t.scoutRevealRange } : {}),
    minVisibility: t.minVisibility,
    bushVisibility: t.bush.visibility,
    outcropVisibility: t.outcrop.visibility,
    mistAttenuation: t.mistAttenuation,
    fogAttenuation: t.fogAttenuation,
  };
}

/** A world's own settings. */
export function worldSight(t: Tuning): SightSettings {
  return {
    ...sightSettings(t.concealment, t.ai.sightRange, t.loadout.gear.binoculars.pierce),
    elevation: t.elevation,
  };
}

const DEFAULT_SIGHT = sightSettings(
  DEFAULT_TUNING.concealment,
  undefined,
  DEFAULT_TUNING.loadout.gear.binoculars.pierce,
);

/**
 * Visibility to one observer. A supplied base already includes concealment at the target. A roof
 * hides nobody ([D253]): the walls under it do, and they are the caller's business.
 */
export function visibilityFrom(
  from: Vec2 | undefined,
  to: Vec2,
  base: number | undefined,
  areas: readonly ConcealmentArea[] | undefined,
  smoke: readonly SmokeView[] | undefined,
  sight = DEFAULT_SIGHT,
  atmosphere?: Atmosphere,
  /** (PHASE24, [D188]) The observer's concealment piercing (0..1). */
  pierce = 0,
): number {
  const across = from
    ? transmissionBetween(from, to, areas, sight, smoke, base !== undefined, atmosphere?.fire) *
      atmosphericTransmission(from, to, atmosphere, sight.mistAttenuation, sight.fogAttenuation) *
      (atmosphere && !roofAt(atmosphere.map, from)
        ? weatherSight(atmosphere.map.weather, atmosphere.tick)
        : 1)
    : 1;
  // ([D304]) From high ground you look down past some of it.
  if (from && atmosphere && sight.elevation) {
    const over = heightOver(atmosphere.map, sight.elevation, from, to);
    if (over > 0) pierce = bothPierce(pierce, over * sight.elevation.pierce);
  }
  return Math.max(sight.minVisibility, pierced((base ?? 1) * across, pierce));
}

/** Two ways of seeing through concealment at once: each gets its share of what the other left. */
export function bothPierce(a: number, b: number): number {
  return 1 - (1 - a) * (1 - b);
}

/**
 * ([D219]) The share of sight left at a point of the ground: what bushes, outcrops, smoke, mist,
 * fog, rain and snow between it and `from` let through (never below the minimum). A bush hides what
 * is past it, not itself: you see the first one in a line, not the ones behind. Weather that
 * makes everything brighter (lightning) and roofs are the caller's business.
 */
export function groundVisibility(
  from: Vec2,
  to: Vec2,
  areas: readonly ConcealmentArea[] | undefined,
  smoke: readonly SmokeView[] | undefined,
  sight: SightSettings,
  atmosphere: Atmosphere | undefined,
  pierce = 0,
): number {
  const across =
    transmissionBetween(from, to, areas, sight, smoke, false, atmosphere?.fire, true) *
    atmosphericTransmission(from, to, atmosphere, sight.mistAttenuation, sight.fogAttenuation);
  return Math.max(sight.minVisibility, pierced(across, pierce));
}

/** (PHASE24, [D188]) Sees through `pierce` of what concealment hides: 1 − (1 − v) × (1 − pierce). */
export function pierced(visibility: number, pierce: number): number {
  return pierce > 0 && visibility < 1 ? 1 - (1 - visibility) * (1 - pierce) : visibility;
}

/** (PHASE24, [D188]) An observer role's concealment piercing. */
export function pierceFor(sight: SightSettings | undefined, roleId: RoleId | undefined): number {
  const own = sight?.pierce?.[baseRole(roleId)] ?? 0;
  // (PHASE27) A kit's binoculars see through things like the Scout's.
  return parseKit(roleId)?.gear.includes('binoculars')
    ? Math.max(own, sight?.binoculars ?? 0)
    : own;
}

/** Someone looking: where they are and, for piercing, what they are. */
export interface Observer {
  x: number;
  y: number;
  roleId?: RoleId;
}

/**
 * (PHASE24, [D182]) How well a side sees `to`: from `me`, or from any of its Scouts within
 * `sight.scoutReach` of it (what a Scout sees, the whole team sees). Same arguments as
 * `visibilityFrom`; `me` undefined = looking at yourself.
 */
export function sideVisibility(
  me: Observer | undefined,
  scouts: readonly Observer[],
  to: Vec2,
  base: number | undefined,
  areas: readonly ConcealmentArea[] | undefined,
  smoke: readonly SmokeView[] | undefined,
  sight: SightSettings = DEFAULT_SIGHT,
  atmosphere?: Atmosphere,
): number {
  let v = visibilityFrom(
    me,
    to,
    base,
    areas,
    smoke,
    sight,
    atmosphere,
    pierceFor(sight, me?.roleId),
  );
  if (!me) return v;
  const reach = sight.scoutReach ?? 0;
  for (const sc of scouts) {
    if (v >= 1) break;
    if (sc === me || distanceSq(sc, to) > reach * reach) continue;
    v = Math.max(
      v,
      visibilityFrom(sc, to, base, areas, smoke, sight, atmosphere, pierceFor(sight, sc.roleId)),
    );
  }
  return v;
}

function transmissionBetween(
  from: Vec2,
  to: Vec2,
  areas: readonly ConcealmentArea[] | undefined,
  sight: SightSettings,
  smoke: readonly SmokeView[] | undefined,
  targetAlreadyConcealed: boolean,
  fire?: FireScape,
  /** Looking at the ground, not at someone: the bush it's in doesn't hide it. */
  ground = false,
): number {
  if (!areas?.length && !smoke?.length) return 1;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (!d) return 1;
  const dir = { x: dx / d, y: dy / d };
  let visibility = 1;
  for (const { kind, rect } of areas ?? []) {
    if (
      (kind !== 'bush' && kind !== 'outcrop') ||
      rectContains(rect, from) ||
      ((targetAlreadyConcealed || ground) && rectContains(rect, to))
    )
      continue;
    const entry = rayRect(from, dir, rect);
    if (entry !== null && entry < d && (kind !== 'bush' || bushLeftBetween(fire, rect, from, to)))
      visibility *= kind === 'outcrop' ? sight.outcropVisibility : sight.bushVisibility;
  }
  for (const cloud of smoke ?? []) {
    const r2 = cloud.radius ** 2;
    if (distanceSq(from, cloud) <= r2 || (targetAlreadyConcealed && distanceSq(to, cloud) < r2))
      continue;
    const entry = rayCircle(from, dir, cloud, cloud.radius);
    if (entry !== null && entry < d) visibility *= cloud.transmission;
  }
  return visibility;
}

/** (PHASE24) A side's Scouts in the fight, worked out once per world tick (id order). */
// Keyed by the state object (a snapshot restore swaps it), then by tick.
const scoutCache = new WeakMap<object, { tick: Tick; bySide: Map<string, SoldierState[]> }>();
function scoutsOf(world: World, side: string): readonly SoldierState[] {
  let c = scoutCache.get(world.state);
  if (!c || c.tick !== world.state.tick) {
    const bySide = new Map<string, SoldierState[]>();
    for (const s of world.state.soldiers) {
      if (!s.alive || !s.interactive || !hasGear(s.roleId, 'binoculars')) continue;
      const list = bySide.get(teamOf(s)) ?? [];
      list.push(s);
      bySide.set(teamOf(s), list);
    }
    c = { tick: world.state.tick, bySide };
    scoutCache.set(world.state, c);
  }
  return c.bySide.get(side) ?? [];
}

/** (PHASE24, [D182]) The player's side's Scouts in a view (live, echoes, teammates). */
export function viewScouts(
  soldiers: readonly { x: number; y: number; roleId?: RoleId; alive: boolean; role: string }[],
): Observer[] {
  return soldiers.filter(
    (s) => s.alive && hasGear(s.roleId, 'binoculars') && s.role !== 'enemy' && s.role !== 'static',
  );
}

/**
 * How well `from` sees `to`. (PHASE24) A soldier observer pierces concealment by its role
 * ([D188]) and also sees what its side's Scouts see ([D182]); a turret is a plain observer.
 */
export function perceivedVisibility(
  world: World,
  from: Vec2 | SoldierState,
  to: SoldierState,
): number {
  const t = world.tuning;
  const sight = worldSight(t);
  const atmosphere = { map: world.map, tick: world.state.tick, fire: fireScapeOf(world) };
  const smoke = smokeView(world);
  const base = soldierVisibility(world, to, secondsToTicks(t.senses.flashNoticeSeconds));
  if (!('alive' in from)) {
    return visibilityFrom(from, to, base, world.map.concealment, smoke, sight, atmosphere);
  }
  const scouts = scoutsOf(world, teamOf(from));
  return sideVisibility(from, scouts, to, base, world.map.concealment, smoke, sight, atmosphere);
}

/** Applies the same concealment-related jitter to AI and auto-aim. */
export function concealmentAimError(tuning: Tuning, visibility: number, key: string): number {
  return visibility >= 1
    ? 0
    : (hash01(key) * 2 - 1) * tuning.concealment.aimError * (1 - visibility);
}

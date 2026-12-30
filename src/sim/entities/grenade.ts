/**
 * (07-c) Frag grenades ([D37]). A thrown grenade is a little 2.5D body: x/y on the map plus a
 * height z. It flies in an arc, bounces off the ground and off walls and cover, rolls to a stop,
 * and explodes when its fuse runs out: a small central blast plus a ring of fragments that fly
 * like bullets (and roll against cover like bullets). Everyone is hurt, own soldiers included.
 *
 * Cover against grenades uses its `lobbed` number ([D32]): an airborne grenade entering a cover
 * piece is stopped (bounces off) with that probability, rolled once per contact with a hash, so
 * replays agree. A rolling grenade (on the ground) is always stopped by cover. Cover the thrower
 * stands right next to is ignored until the grenade first lands (they throw over it).
 *
 * Deterministic: plain float math in a fixed order, no randomness beyond hashed rolls.
 */
import { compareIds, allocateId } from '../core/ids';
import { hash01 } from '../core/hash';
import { DT, secondsToTicks, type Tick } from '../core/time';
import { distanceSq, type Vec2 } from '../core/vec';
import { blastBoats } from './boat';
import { scatterCorpses, damageHazards, damageSoldier } from '../combat/damage';
import { fireShot } from '../combat/shots';
import { blastSoldiers } from '../combat/blast';
import { emit, type World } from '../state';
import { addSmoke, markFired } from '../world/concealment';
import { dynamicBlockers } from '../world/blockers';
import { circleOverlapsRect } from '../world/collision';
import { blastCover, canFireOver, coverStops, standingCover } from '../world/cover';
import { blastFire, pourFire } from '../world/fire';
import type { Rect } from '../world/map';
import { launchGlob, rollBetween } from './fire-glob';
import type { BlastEvent } from '../events';

export interface GrenadeEntity {
  id: string;
  /** Who threw it (credited for kills, including friendly ones). */
  by: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseTicks: number;
  /** Still in its first flight (before the first landing): the thrower's cover is ignored. */
  firstFlight: boolean;
  /** ([D302]) When it was first on the ground: only then do AI soldiers notice it. */
  landedTick?: Tick;
  /** Cover ids the thrower threw over (ignored during the first flight). */
  thrownOver: string[];
  /** Cover ids it's passing through right now (an airborne roll said "over"). */
  passing: string[];
  /**
   * (2026-12, [D194]) Where it was thrown from: on its first flight it passes a wall's corner
   * there (thrown round a corner by one standing at it).
   */
  cornerFrom?: { x: number; y: number };
  /** Contacts so far: part of each roll's key, so repeated contacts roll afresh. */
  contacts: number;
  /**
   * (PHASE24, [D184]) A mortar shell: flies high over walls and cover and goes off where it
   * lands, with `tuning.mortar`'s blast.
   */
  mortar?: true;
  /** (PHASE26) A Molotov: breaks where it lands, or on whatever stops it, and spills fire. */
  molotov?: true;
}

/** (PHASE26) What's being thrown (default: a frag grenade). */
export type ThrownKind = 'grenade' | 'mortar' | 'molotov';

/** Grenades in flight (`state.grenades`), sorted by id. */
export function liveGrenades(world: World): GrenadeEntity[] {
  return (world.state.grenades ??= []);
}

/**
 * Throws a grenade from `from` toward `angle`, aiming to first land `distance` away. Called by
 * live throws and by echoes replaying a recorded throw ([E1]). Emits `grenadeThrown`.
 */
export function throwGrenade(
  world: World,
  by: string,
  from: Vec2,
  angle: number,
  distance: number,
  kind: ThrownKind = 'grenade',
): GrenadeEntity {
  const mortar = kind === 'mortar';
  const molotov = kind === 'molotov';
  const gt = world.tuning.grenade;
  const st = world.state;
  const id = allocateId(st.ids, 'G');
  const d = Math.max(0, distance);
  const speed = mortar
    ? world.tuning.mortar.shellSpeed
    : molotov
      ? world.tuning.molotov.throwSpeed
      : gt.throwSpeed;
  const flight = d / speed;
  const g: GrenadeEntity = {
    id,
    by,
    x: from.x,
    y: from.y,
    z: 0,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    vz: (gt.gravity * flight) / 2,
    // A shell goes off as it lands (the tick its flight ends).
    fuseTicks: Math.max(1, mortar ? Math.round(flight * 60) + 1 : secondsToTicks(gt.fuseSeconds)),
    firstFlight: true,
    thrownOver: standingCover(world)
      .filter((c) => canFireOver(from, c, c.lobbed, world.tuning))
      .map((c) => c.id),
    passing: [],
    contacts: 0,
    ...(mortar ? { mortar: true as const } : { cornerFrom: { x: from.x, y: from.y } }),
    ...(molotov ? { molotov: true as const } : {}),
  };
  const list = liveGrenades(world);
  list.push(g);
  list.sort((a, b) => compareIds(a.id, b.id));
  markFired(world, by);
  emit(world, {
    kind: 'grenadeThrown',
    tick: st.tick,
    id,
    by,
    fromX: from.x,
    fromY: from.y,
    angle,
    distance: d,
    ...(mortar ? { mortar: true as const } : {}),
    ...(molotov ? { molotov: true as const } : {}),
  });
  return g;
}

interface Obstacle {
  rect: Rect;
  /** Cover id (rolled against `lobbed`), or undefined for solid geometry. */
  coverId?: string;
  lobbed: number;
  /** A wall (corners can be thrown round, [D194]). */
  wall?: true;
}

/** First entry of the segment p → p + v into rect r: t in [0, 1] and the hit axis. */
function sweep(p: Vec2, v: Vec2, r: Rect): { t: number; axis: 'x' | 'y' } | null {
  let tMin = 0;
  let tMax = 1;
  let axis: 'x' | 'y' | null = null;
  for (const [ax, o, d, lo, hi] of [
    ['x', p.x, v.x, r.x, r.x + r.w],
    ['y', p.y, v.y, r.y, r.y + r.h],
  ] as const) {
    if (d === 0) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) {
      tMin = t1;
      axis = ax;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  // Starting inside (axis null) isn't a contact: it's passing through or stuck; let it out.
  if (axis === null) return null;
  return { t: tMin, axis };
}

function obstacles(world: World): Obstacle[] {
  const { map } = world;
  const out: Obstacle[] = map.walls.map((rect) => ({ rect, lobbed: 1, wall: true as const }));
  for (const c of standingCover(world)) out.push({ rect: c.rect, coverId: c.id, lobbed: c.lobbed });
  const standing = new Set([
    ...(map.turrets ?? []).map((t) => t.id),
    ...(map.objectives ?? []).map((o) => o.id),
  ]);
  // Closed gates, wrecks, live turrets and objectives: things that stand up off the ground.
  // A thrown thing drops onto a practice target; one drawn as a bunker is as solid as a bunker.
  const paper = new Set(
    (map.objectives ?? []).filter((o) => o.target && !o.bunker).map((o) => o.id),
  );
  for (const b of dynamicBlockers(world)) {
    if (paper.has(b.id)) continue;
    if (b.blocksShots || standing.has(b.id)) out.push({ rect: b.rect, lobbed: 1 });
  }
  return out;
}

/**
 * (2026-12, [D194]) Thrown from beside one of the wall's corners and touching it near that corner:
 * it goes round.
 */
function roundCorner(world: World, r: Rect, from: Vec2, at: Vec2): boolean {
  const { reach, standReach } = world.tuning.cover.corner;
  if (reach <= 0) return false;
  for (const c of [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x, y: r.y + r.h },
    { x: r.x + r.w, y: r.y + r.h },
  ]) {
    if (distanceSq(c, from) <= standReach * standReach && distanceSq(c, at) <= reach * reach) {
      return true;
    }
  }
  return false;
}

/** Moves one grenade one tick: gravity, ground bounce/roll, wall and cover bounces. */
function moveGrenade(world: World, g: GrenadeEntity, obs: readonly Obstacle[]): void {
  const gt = world.tuning.grenade;
  // (PHASE24, [D184]) A shell's arc clears everything: no contacts, it just flies.
  if (g.mortar) {
    g.vz -= gt.gravity * DT;
    g.z = Math.max(0, g.z + g.vz * DT);
    g.x += g.vx * DT;
    g.y += g.vy * DT;
    return;
  }
  // Vertical.
  if (g.z > 0 || g.vz > 0) {
    g.vz -= gt.gravity * DT;
    g.z += g.vz * DT;
    if (g.z <= 0) {
      g.z = 0;
      g.firstFlight = false;
      if (g.molotov) {
        g.x += g.vx * DT;
        g.y += g.vy * DT;
        g.fuseTicks = 1; // it breaks as it lands
        return;
      }
      if (-g.vz > gt.minBounceSpeed) {
        g.vz = -g.vz * gt.groundRestitution;
        g.vx *= gt.groundFriction;
        g.vy *= gt.groundFriction;
      } else {
        g.vz = 0;
      }
    }
  }
  if (g.z === 0) g.landedTick ??= world.state.tick;
  const airborne = g.z > gt.groundedHeight;
  if (!airborne && g.z === 0 && g.vz === 0) {
    // Rolling: friction.
    const speed = Math.hypot(g.vx, g.vy);
    if (speed > 0) {
      const next = Math.max(0, speed - gt.rollDeceleration * DT);
      g.vx *= next / speed;
      g.vy *= next / speed;
    }
  }

  // Horizontal, with up to a few contacts per tick.
  g.passing = g.passing.filter((id) => {
    const o = obs.find((x) => x.coverId === id);
    return !!o && circleOverlapsRect(g, 0.5, o.rect);
  });
  let remaining = 1;
  for (let iter = 0; iter < 3 && remaining > 0; iter++) {
    const v = { x: g.vx * DT * remaining, y: g.vy * DT * remaining };
    if (v.x === 0 && v.y === 0) break;
    let best: { t: number; axis: 'x' | 'y'; o: Obstacle } | null = null;
    for (const o of obs) {
      if (o.coverId !== undefined) {
        if (g.passing.includes(o.coverId)) continue;
        if (g.firstFlight && g.thrownOver.includes(o.coverId)) continue;
      }
      const hit = sweep(g, v, o.rect);
      if (hit && o.wall && g.firstFlight && g.cornerFrom) {
        const at = { x: g.x + v.x * hit.t, y: g.y + v.y * hit.t };
        if (roundCorner(world, o.rect, g.cornerFrom, at)) continue;
      }
      if (hit && (!best || hit.t < best.t)) best = { ...hit, o };
    }
    if (!best) {
      g.x += v.x;
      g.y += v.y;
      break;
    }
    const o = best.o;
    if (o.coverId !== undefined && g.z > gt.groundedHeight) {
      g.contacts += 1;
      if (!coverStops(`${g.id}#${g.contacts}`, o.coverId, o.lobbed)) {
        g.passing.push(o.coverId); // over it (or through the window): no bounce
        continue;
      }
    }
    // Bounce: stop just short of the contact and reflect the velocity on the hit axis.
    const t = Math.max(0, best.t - 1e-3);
    g.x += v.x * t;
    g.y += v.y * t;
    if (g.molotov) {
      g.fuseTicks = 1; // it breaks on what stopped it
      return;
    }
    remaining *= 1 - t;
    if (best.axis === 'x') {
      g.vx = -g.vx * gt.wallRestitution;
      g.vy *= gt.wallSlide;
    } else {
      g.vy = -g.vy * gt.wallRestitution;
      g.vx *= gt.wallSlide;
    }
    emit(world, { kind: 'grenadeBounced', tick: world.state.tick, id: g.id, x: g.x, y: g.y });
  }
}

/** (PHASE26, [D222]) A Molotov breaks: no blast, a pool of burning fuel. */
function shatter(world: World, g: GrenadeEntity): void {
  const mt = world.tuning.molotov;
  const c = { x: g.x, y: g.y };
  emit(world, {
    kind: 'molotovBroke',
    tick: world.state.tick,
    id: g.id,
    by: g.by,
    x: c.x,
    y: c.y,
    radius: mt.globTo,
  });
  const { centerRadius: radius, centerHeat: heat, edgeShare } = mt;
  pourFire(world, c, { radius, heat, edgeShare }, g.by);
  // The rest flies outward, every glob its own way ([D222]).
  for (let k = 0; k < mt.globs; k++) {
    const key = `${g.id}:splash${k}`;
    launchGlob(
      world,
      {
        by: g.by,
        from: c,
        angle: hash01(`${key}:a`) * 2 * Math.PI,
        distance: rollBetween(`${key}:d`, mt.globFrom, mt.globTo),
        heat: mt.globHeat,
        damage: 0,
        catch: mt.globCatch,
      },
      mt.globSeconds,
    );
  }
}

/** Blast + fragments at the grenade's position. */
function explode(world: World, g: GrenadeEntity): void {
  const { state: st, tuning } = world;
  const gt = g.mortar ? tuning.mortar : tuning.grenade;
  const c = { x: g.x, y: g.y };

  // Fragments first (a fixed ring with a per-grenade hashed rotation), then the blast, both
  // against the world as it was at the moment of the explosion.
  const n = Math.max(0, Math.floor(gt.fragments));
  const base = (hash01(`${g.id}:frag`) * 2 * Math.PI) / Math.max(1, n);
  const fragments: { angle: number; hitX: number; hitY: number }[] = [];
  for (let i = 0; i < n; i++) {
    const angle = base + (i * 2 * Math.PI) / n;
    const res = fireShot(world, {
      by: g.by,
      ignoreId: g.id,
      team: 'neutral',
      from: c,
      angle,
      range: gt.fragmentRange,
      damage: gt.fragmentDamage,
      cause: 'grenade',
      damageKind: 'fragment', // [D71]: shrapnel doesn't pierce
      coverKey: `${g.id}#f${i}`,
      fireOver: false,
      silent: true,
    });
    fragments.push({ angle, hitX: res.hitX, hitY: res.hitY });
  }
  addSmoke(world, g.id, c, gt.blastRadius);
  const blast: Extract<BlastEvent, { kind: 'grenadeExploded' }> = {
    kind: 'grenadeExploded',
    tick: st.tick,
    id: g.id,
    by: g.by,
    x: c.x,
    y: c.y,
    radius: gt.blastRadius,
    fragments,
    ...(g.mortar ? { mortar: true as const } : {}),
  };
  emit(world, blast);

  // (2026-12, [D193]) Falls off to the edge; cover in the way absorbs some, walls all of it.
  blastSoldiers(world, c, gt.blastRadius, gt.blastDamage, g.by, (s, amount) =>
    damageSoldier(world, s, amount, g.by, 'grenade', c),
  );
  if (scatterCorpses(world, c, gt.blastRadius, gt.blastDamage)) blast.crater = true;
  // (PHASE12-b) The blast damages breakable cover ([Q40]); the fragments hit it as shots.
  blastCover(world, c, gt.blastRadius, gt.blastDamage, 'grenade', g.by);
  blastBoats(world, c, gt.blastRadius, gt.blastDamage, g.by, 'grenade');
  damageHazards(world, c, gt.blastRadius, gt.hazardDamage, g.by);
  blastFire(world, g.mortar ? 'mortar' : 'grenade', g.id, c, gt.blastRadius, g.by);
}

/** One tick for every grenade in flight (id order): move, then explode those whose fuse ran out. */
export function stepGrenades(world: World): void {
  const list = world.state.grenades;
  if (!list || list.length === 0) return;
  const obs = obstacles(world);
  for (const g of list) moveGrenade(world, g, obs);
  const done: GrenadeEntity[] = [];
  for (const g of list) {
    g.fuseTicks -= 1;
    if (g.fuseTicks <= 0) done.push(g);
  }
  if (done.length === 0) return;
  world.state.grenades = list.filter((g) => g.fuseTicks > 0);
  for (const g of done) {
    if (g.molotov) shatter(world, g);
    else explode(world, g);
  }
}

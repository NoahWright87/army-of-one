/**
 * What a soldier sees ([D219], [D220]). Pure: shared by the enemy AI (one target at a time) and
 * the player's fog of war (a fan of rays that is drawn and looked things up in).
 *
 * Everyone looks along a cone. In the middle of it (`coneDegrees`), out to the sight range, they
 * see clearly. Out to `edgeConeDegrees` and `edgeReach` × the range they see dimly: the corner of
 * the eye, and things far off. All round, they notice what is within `nearRadius`. Walls, closed
 * gates and wrecks block sight; partial cover cuts what's left of it ([D33]); bushes, smoke, mist,
 * fog, rain and snow shorten it.
 */
import { gunStats, isGun, shellStats } from '../../content/gun-stats';
import type { Tuning } from '../../content/tuning';
import { baseRole, roleDef } from '../../content/roles';
import type { RoleId } from '../../contracts/mission';
import { wrapAngle, type Vec2 } from '../core/vec';
import type { WorldView } from '../view';
import { driveOf, sightShare } from '../entities/soldier';
import { roofAt, weatherSight, type Atmosphere } from './atmosphere';
import { fireScape, type FireScape } from './fire-view';
import { cornerClip } from './collision';
import {
  bothPierce,
  groundVisibility,
  pierceFor,
  worldSight,
  visibilityFrom,
  type SightSettings,
  type SmokeView,
} from './concealment';
import { bulletCover, canFireOver, resolveCover, type CoverPiece } from './cover';
import {
  hasTerrain,
  heightAt,
  heightOver,
  heightShare,
  TERRAIN_STEP,
  terrainClear,
  terrainLookup,
  withHeight,
} from './elevation';
import { rectContains, squareAround, type ConcealmentArea, type MapDef, type Rect } from './map';

/** 'clear': in plain view. 'edge': seen dimly (the corner of the eye, or far off). */
export type SightZone = 'clear' | 'edge';

/** Which way a soldier looks: where it aims; a vehicle's crew looks along its gun. */
export function lookAngle(s: { facing: number; drive?: { turret: number } }): number {
  return s.drive ? s.drive.turret : s.facing;
}

/** Is `to` in the cone of someone at `from` looking along `look`, seeing it from `reach` away? */
export function sightZone(
  v: Tuning['vision'],
  from: Vec2,
  look: number,
  to: Vec2,
  reach: number,
): SightZone | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (!v.enabled) return d <= reach ? 'clear' : null;
  if (d <= Math.min(v.nearRadius, reach)) return 'clear';
  if (d > reach * v.edgeReach) return null;
  const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - look));
  if (off <= halfAngle(v.coneDegrees) && d <= reach) return 'clear';
  return off <= halfAngle(v.edgeConeDegrees) ? 'edge' : null;
}

function halfAngle(degrees: number): number {
  return (degrees * Math.PI) / 360;
}

/** How far one of our soldiers sees: its class's sight, and never less than its weapon's reach. */
export function visionRange(t: Tuning, roleId: RoleId | undefined, tubeUp = false): number {
  const def = roleDef(roleId);
  const reach: Record<string, number> = {
    rocket: t.rocket.range,
    shell: shellStats(t, roleId).range,
    grenade: t.grenade.maxRange,
  };
  const gun =
    baseRole(roleId) === 'mortar'
      ? tubeUp
        ? t.mortar.maxRange
        : 0
      : isGun(def.weapon)
        ? gunStats(t, def.weapon, roleId).range
        : (reach[def.weapon] ?? 0);
  return Math.max(t.vision.range * sightShare(t, roleId), gun);
}

/** Everything in the world that shapes sight at one moment, worked out from a view. */
export interface SightScene {
  map: MapDef;
  tuning: Tuning;
  /** Closed gates, raised bridges and wrecks: nothing is seen past them. */
  solids: readonly Rect[];
  cover: readonly CoverPiece[];
  smoke: readonly SmokeView[] | undefined;
  sight: SightSettings;
  tick: number;
  /** (PHASE26) What burns: it lights fog and rain, and burnt bush blocks nothing. */
  fire: FireScape | undefined;
  /** Changes when `solids` or `cover` do. */
  key: string;
}

export function sightScene(
  map: MapDef,
  tuning: Tuning,
  view: WorldView,
  last?: SightScene,
): SightScene {
  const solids: Rect[] = [];
  const add = (r: Rect) => solids.push({ x: r.x, y: r.y, w: r.w, h: r.h });
  for (const g of view.gates) if (!g.open) add(g);
  if (tuning.bridge.raisedBlocksShots) {
    for (const b of view.bridges) if (b.state !== 'down' && b.state !== 'destroyed') add(b);
  }
  if (tuning.vehicle.wreckBlocksShots) {
    for (const v of view.vehicles) {
      if (v.state === 'wreck') add({ x: v.x - v.w / 2, y: v.y - v.h / 2, w: v.w, h: v.h });
    }
  }
  for (const s of view.soldiers) {
    const d = s.alive ? null : driveOf(tuning, s.roleId);
    if (d) add(squareAround(s, d.bodyRadius));
  }
  const down = view.coverDestroyed ?? [];
  const built = view.builtCover ?? [];
  const key = [
    ...solids.map((r) => `${Math.round(r.x)},${Math.round(r.y)}`),
    ...down,
    '|',
    ...built.map((b) => b.id),
  ].join(';');
  const cover =
    last?.key === key && last.map === map
      ? last.cover
      : resolveCover(
          {
            ...map,
            cover: [
              ...(map.cover ?? []),
              ...built.map((b) => ({ id: b.id, rect: b.rect, material: 'sandbags' as const })),
            ],
          },
          tuning,
        ).filter((c) => !down.includes(c.id));
  return {
    map,
    tuning,
    solids,
    cover,
    smoke: view.smoke,
    sight: view.sight ?? worldSight(tuning),
    tick: view.tick,
    fire: fireScape(view.fire),
    key,
  };
}

export interface Eye {
  x: number;
  y: number;
  look: number;
  roleId?: RoleId;
  range: number;
}

/** What one soldier sees, as rays: across its cone, and a short ring all round. */
export interface SightFan {
  eye: Eye;
  /** Sight ranges after weather: clear, and dim. */
  clearRange: number;
  edgeRange: number;
  /** First ray's angle and the step between rays (radians). */
  start: number;
  step: number;
  /** Half the clear cone's width (radians). */
  clearHalf: number;
  /** Per ray: how far the ground is seen at all, and clearly. */
  edge: Float32Array;
  clear: Float32Array;
  /** Per ray: how far until something solid (or enough cover) is in the way. */
  open: Float32Array;
  /** Per ray: how far it would be seen if there were no smoke (absent: smoke hides nothing). */
  unsmoked?: Float32Array;
  /**
   * ([D311]) Per ray: the stretches [from, to, from, to…] where a hill hides whoever stands there.
   * Absent: the land is flat.
   */
  hidden?: number[][];
  /** The ring: evenly spaced rays from angle 0. */
  near: Float32Array;
}

/** Rays look this far past the edge range for things seen from further off (a tank, [D197]). */
const FAR = 1.6;
/** How much of a wall's face shows where a ray meets it (world units). */
const FACE = 34;
const NEAR_RAYS = 32;
const SOLVE_STEPS = 7;

/** Casts a soldier's sight, a ray every `stepDegrees` across its cone. */
export function castSight(scene: SightScene, eye: Eye, stepDegrees: number): SightFan {
  const { map, tuning, smoke, sight } = scene;
  const v = tuning.vision;
  // Lightning lights up the field, unless you're indoors.
  const bright = roofAt(map, eye) ? 1 : weatherSight(map.weather, scene.tick);
  const up = heightShare(map, tuning.elevation, eye);
  const high = withHeight(up, tuning.elevation.sight);
  const clearRange = eye.range * high * bright;
  const edgeRange = clearRange * v.edgeReach;
  const far = edgeRange * FAR;
  const near = (r: Rect) =>
    r.x < eye.x + far && r.x + r.w > eye.x - far && r.y < eye.y + far && r.y + r.h > eye.y - far;

  const walls: Rect[] = map.walls.filter(
    (w) => near(w) && !(w.fireOverFrom && rectContains(w.fireOverFrom, eye)),
  );
  const solids = scene.solids.filter(near);
  const cover = tuning.cover.obscuresSight
    ? scene.cover
        .filter((c) => near(c.rect) && !canFireOver(eye, c, c.bullet, tuning))
        .map((c) => ({ rect: c.rect, stops: bulletCover(map, tuning, eye, c) }))
    : [];
  const areas: ConcealmentArea[] = (map.concealment ?? []).filter(
    (a) => (a.kind === 'bush' || a.kind === 'outcrop') && near(a.rect),
  );
  const clouds = smoke?.filter((c) => Math.hypot(c.x - eye.x, c.y - eye.y) < far + c.radius) ?? [];
  const air: Atmosphere | undefined =
    map.mist?.some(near) || map.weather || scene.fire
      ? { map, tick: scene.tick, fire: scene.fire }
      : undefined;
  const hazy = areas.length > 0 || clouds.length > 0 || !!air;
  const pierce = pierceFor(sight, eye.roleId);

  const corner = tuning.cover.corner.reach;
  const dir = { x: 0, y: 0 };
  const crossed: { at: number; stops: number }[] = [];
  /** Along `dir`: what blocks it, how much of the blocker shows, and the cut ranges. */
  const hit = { solid: 0, face: 0, clear: 0, edge: 0, open: 0 };
  const trace = (clearTo: number, edgeTo: number, limit: number) => {
    let solid = limit;
    let face = 0;
    for (const r of walls) {
      const span = slab(eye, dir, r);
      if (!span || T0 >= solid) continue;
      if (corner > 0 && T1 - T0 <= 2 * corner && cornerClip(eye, dir, r, [T0, T1], corner))
        continue;
      solid = T0;
      face = T1 - T0;
    }
    for (const r of solids) {
      if (!slab(eye, dir, r) || T0 >= solid) continue;
      solid = T0;
      face = T1 - T0;
    }
    // Each piece of cover cuts the rest of the sight past it by its value ([D33]).
    crossed.length = 0;
    for (const c of cover) {
      if (slab(eye, dir, c.rect) && T0 < solid) crossed.push({ at: T0, stops: c.stops });
    }
    if (crossed.length > 1) crossed.sort((a, b) => a.at - b.at);
    let open = limit;
    for (const { at, stops } of crossed) {
      const cut = (range: number) => (range > at ? at + (range - at) * (1 - stops) : range);
      clearTo = cut(clearTo);
      edgeTo = cut(edgeTo);
      open = cut(open);
    }
    hit.solid = solid;
    hit.face = Math.min(face, FACE);
    hit.clear = Math.min(clearTo, solid);
    hit.edge = Math.min(edgeTo, solid);
    hit.open = Math.min(open, solid);
  };
  /** The furthest ground seen along `dir`, up to `to`, with `range` of sight in clear air. */
  const through = (to: number, range: number, smokes: readonly SmokeView[] = clouds): number => {
    if (!hazy || to <= 0) return to;
    const p = { x: 0, y: 0 };
    const sees = (d: number) => {
      p.x = eye.x + dir.x * d;
      p.y = eye.y + dir.y * d;
      const over = up > 0 ? heightOver(map, tuning.elevation, eye, p) * tuning.elevation.pierce : 0;
      const through = over > 0 ? bothPierce(pierce, over) : pierce;
      return d <= range * groundVisibility(eye, p, areas, smokes, sight, air, through);
    };
    if (sees(to)) return to;
    let lo = 0;
    let hi = to;
    for (let i = 0; i < SOLVE_STEPS; i++) {
      const mid = (lo + hi) / 2;
      if (sees(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  const hillsHide = hasTerrain(map) ? hiddenStretches(map, tuning, eye) : undefined;
  const hidden: number[][] | undefined = hillsHide && [];
  const half = halfAngle(v.edgeConeDegrees);
  const n = Math.max(3, Math.ceil(v.edgeConeDegrees / Math.max(0.1, stepDegrees)) + 1);
  const start = eye.look - half;
  const step = (2 * half) / (n - 1);
  const edge = new Float32Array(n);
  const clear = new Float32Array(n);
  const open = new Float32Array(n);
  let unsmoked: Float32Array | undefined;
  for (let i = 0; i < n; i++) {
    const a = start + i * step;
    dir.x = Math.cos(a);
    dir.y = Math.sin(a);
    trace(clearRange, edgeRange, far);
    const face = (d: number) => (d >= hit.solid - 1e-3 ? d + hit.face : d);
    const seen = through(hit.edge, edgeRange);
    edge[i] = face(seen);
    if (clouds.length > 0 && seen < hit.edge) {
      unsmoked ??= edge.slice();
      unsmoked[i] = face(through(hit.edge, edgeRange, []));
    } else if (unsmoked) unsmoked[i] = edge[i]!;
    clear[i] = Math.min(edge[i]!, face(through(hit.clear, clearRange)));
    open[i] = hit.open;
    hidden?.push(hillsHide!(dir, edge[i]!));
  }
  const ring = new Float32Array(NEAR_RAYS);
  const nearTo = Math.min(v.nearRadius, clearRange);
  for (let i = 0; i < NEAR_RAYS; i++) {
    const a = (i * 2 * Math.PI) / NEAR_RAYS;
    dir.x = Math.cos(a);
    dir.y = Math.sin(a);
    trace(nearTo, nearTo, nearTo);
    ring[i] = Math.min(nearTo, hit.solid + hit.face);
  }
  const clearHalf = Math.min(half, halfAngle(v.coneDegrees));
  return {
    eye,
    clearRange,
    edgeRange,
    start,
    step,
    clearHalf,
    edge,
    clear,
    open,
    ...(unsmoked ? { unsmoked } : {}),
    ...(hidden ? { hidden } : {}),
    near: ring,
  };
}

/** Where along a ray from `eye` hills hide people (`terrainClear`, all along it at once). */
function hiddenStretches(map: MapDef, tuning: Tuning, eye: Vec2) {
  const t = tuning.elevation;
  const ground = terrainLookup(map, t);
  const height = heightAt(map, t, eye) + t.eyes;
  return (dir: Vec2, to: number): number[] => {
    const out: number[] = [];
    // The steepest line of sight that clears the land so far.
    let horizon = -Infinity;
    let from = -1;
    for (let d = TERRAIN_STEP; d < to; d += TERRAIN_STEP) {
      const land = ground(eye.x + dir.x * d, eye.y + dir.y * d) - height;
      const seen = (land + t.eyes) / d >= horizon;
      if (seen && from >= 0) out.push(from, d);
      if (seen) from = -1;
      else if (from < 0) from = d;
      horizon = Math.max(horizon, land / d);
    }
    if (from >= 0) out.push(from, to);
    return out;
  };
}

function isHidden(stretches: readonly number[] | undefined, d: number): boolean {
  if (stretches)
    for (let k = 0; k < stretches.length; k += 2)
      if (d > stretches[k]! && d < stretches[k + 1]!) return true;
  return false;
}

/** The parts of ray `i` in sight, up to `reach`: [from, to, from, to…]. */
export function sightStretches(fan: SightFan, i: number, reach: number): number[] {
  const out = [0];
  for (const d of fan.hidden?.[i] ?? []) {
    if (d >= reach) break;
    out.push(d);
  }
  if (out.length % 2 === 1) out.push(reach);
  return out;
}

/** Entry and exit distances of the last `slab` hit (kept out here so a ray allocates nothing). */
let T0 = 0;
let T1 = 0;
function slab(o: Vec2, d: Vec2, r: Rect): boolean {
  let lo = 0;
  let hi = Infinity;
  if (d.x === 0) {
    if (o.x < r.x || o.x > r.x + r.w) return false;
  } else {
    const a = (r.x - o.x) / d.x;
    const b = (r.x + r.w - o.x) / d.x;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  if (d.y === 0) {
    if (o.y < r.y || o.y > r.y + r.h) return false;
  } else {
    const a = (r.y - o.y) / d.y;
    const b = (r.y + r.h - o.y) / d.y;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  if (lo > hi) return false;
  T0 = lo;
  T1 = hi;
  return true;
}

/** Index of the ray nearest to angle `a`, or -1 outside the cone. */
function rayIndex(fan: SightFan, a: number): number {
  const off = wrapAngle(a - fan.eye.look);
  const half = (fan.step * (fan.edge.length - 1)) / 2;
  if (Math.abs(off) > half) return -1;
  return Math.min(fan.edge.length - 1, Math.round((off + half) / fan.step));
}

/** Is this spot of ground (or something fixed standing on it) in sight? */
export function seesGround(fan: SightFan, p: Vec2, slack = 0): boolean {
  const dx = p.x - fan.eye.x;
  const dy = p.y - fan.eye.y;
  const d = Math.hypot(dx, dy) - slack;
  if (d <= ringAt(fan, dx, dy)) return true;
  if (d > fan.edgeRange + FACE) return false;
  const i = rayIndex(fan, Math.atan2(dy, dx));
  return i >= 0 && d <= fan.edge[i]! && !isHidden(fan.hidden?.[i], d);
}

function ringAt(fan: SightFan, dx: number, dy: number): number {
  const turn = Math.atan2(dy, dx) / (2 * Math.PI);
  return fan.near[Math.round((turn + 1) * NEAR_RAYS) % NEAR_RAYS]!;
}

/**
 * Does this soldier see someone at `p` (a body of `radius`, `visibility` as in the view: what
 * hides them where they stand, and what gives them away)? The enemy AI's rules, from our side.
 */
export function seesBody(
  scene: SightScene,
  fan: SightFan,
  p: Vec2,
  visibility: number | undefined,
  radius: number,
): SightZone | null {
  const { eye } = fan;
  const dx = p.x - eye.x;
  const dy = p.y - eye.y;
  const d = Math.hypot(dx, dy);
  const i = rayIndex(fan, Math.atan2(dy, dx));
  const near = scene.tuning.vision.nearRadius;
  if (d - radius > (i >= 0 ? fan.open[i]! : ringAt(fan, dx, dy))) return null;
  if (!terrainClear(scene.map, scene.tuning.elevation, eye, p)) return null;
  const share = visibilityFrom(
    eye,
    p,
    visibility,
    scene.map.concealment,
    scene.smoke,
    scene.sight,
    { map: scene.map, tick: scene.tick, fire: scene.fire },
    pierceFor(scene.sight, eye.roleId),
  );
  if (share <= 0) return null;
  // `share` already has the weather's light in it: measure against the plain range.
  const bright = roofAt(scene.map, eye) ? 1 : weatherSight(scene.map.weather, scene.tick);
  const reach = (fan.clearRange / bright) * share;
  if (d <= Math.min(near, reach)) return 'clear';
  return sightZone(scene.tuning.vision, eye, eye.look, p, reach);
}

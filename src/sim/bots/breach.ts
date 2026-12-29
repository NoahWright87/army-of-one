/**
 * ([D299]) Ways that go through things that can be broken: wire, fences, crates, a weak spot in a
 * wall. Such a thing costs the time this soldier needs to break it, as if that were walking, so a
 * way round, a hole that's already there and a new hole are compared by the clock. What it carries
 * decides: a rifle barely scratches wire, a charge lying under it makes it cheap for everyone.
 */
import { gunDamageKind, gunStats, launcherStats } from '../../content/gun-stats';
import { baseRole, roleDef } from '../../content/roles';
import { CAMPAIGN_AUTOPILOT, type AutopilotTuning } from '../../content/tuning';
import { pierceOf, throughArmor } from '../combat/armor';
import { gunOf, magazineOf } from '../combat/guns';
import { castRay } from '../combat/shots';
import { carriesGear, gearCooldown } from '../combat/weapons';
import { TICKS_PER_SECOND } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import type { SoldierState } from '../entities/soldier';
import { driveOf, isOurEligible } from '../entities/soldier';
import type { World } from '../state';
import { circleOverlapsRect } from '../world/collision';
import { coverCrossings, standingCover, type CoverPiece } from '../world/cover';
import type { Rect } from '../world/map';
import {
  cellCenter,
  cellIndexAt,
  cellsCovered,
  isSegmentOpen,
  nearestOpenCell,
  syncNav,
  type NavGrid,
} from '../world/nav';

export type BreachMeans = 'gun' | 'launcher' | 'frag';

export interface BreachPlan {
  /** What's in the way. */
  piece: string;
  /** What to hit: the thing itself, or an explosive beside it. */
  target: string;
  at: Vec2;
  means: BreachMeans;
  seconds: number;
  /** Nobody of ours should be this close to `at`. */
  blast: number;
  /** From this far to this far away. */
  near: number;
  far: number;
}

export interface BreachRoute {
  /** As far as it can walk now: to where it breaks the first thing, or as near as it gets. */
  path: Vec2[];
  /** Undefined: nothing to break. */
  breach?: BreachPlan;
  /** All the way there, breaking included, in world units walked. */
  cost: number;
  /** False: it only gets nearer. */
  arrives: boolean;
}

const centre = (r: Rect): Vec2 => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const hpLeft = (world: World, c: CoverPiece) => world.state.coverHp?.[c.id] ?? c.hp;

/** The ways for `s` to break `c` by hitting `c` itself. */
function hitIt(world: World, s: SoldierState, c: CoverPiece): BreachPlan[] {
  if (c.hp <= 0) return [];
  const t = world.tuning;
  const hp = hpLeft(world, c);
  const at = centre(c.rect);
  const hits = (damage: number, kind: string) => {
    const each = damage * throughArmor(c.armor, pierceOf(t, kind));
    return each > 0 ? Math.ceil(hp / each) : Infinity;
  };
  const base = { piece: c.id, target: c.id, at };
  const ways: BreachPlan[] = [];
  const margin = t.ai.gear.friendMargin;
  const gun = gunOf(s, t);
  if (gun && c.bullet > 0) {
    const g = gunStats(t, gun, s.roleId);
    // A shotgun's pellets all count.
    const each = g.damage * (gun === 'shotgun' ? t.shotgun.pellets : 1);
    const shots = Math.ceil(hits(each, gunDamageKind(t, gun, s.roleId)) / c.bullet);
    const mag = magazineOf(t, s, gun);
    const reloads = mag ? (Math.floor(shots / mag.size) * mag.reloadTicks) / TICKS_PER_SECOND : 0;
    ways.push({
      ...base,
      means: 'gun',
      seconds: shots * g.cooldownSeconds + reloads,
      blast: 0,
      // Right up against it, bullets go over.
      near: t.cover.fireOverDistance + Math.max(c.rect.w, c.rect.h) / 2 + t.soldier.wallRadius,
      far: g.range,
    });
  }
  const weapon = roleDef(s.roleId).weapon;
  if (weapon === 'rocket' || weapon === 'shell') {
    const l = launcherStats(t, weapon, s.roleId);
    ways.push({
      ...base,
      means: 'launcher',
      seconds: hits(l.hazardDamage, weapon) * l.cooldownSeconds,
      blast: l.blastRadius + margin,
      near: l.blastRadius + margin,
      far: l.range,
    });
  }
  if (!s.drive && carriesGear(world, s, 'frag')) {
    const n = hits(t.grenade.blastDamage, 'grenade');
    ways.push({
      ...base,
      means: 'frag',
      seconds: t.grenade.fuseSeconds + (n - 1) * t.loadout.gear.frag.cooldownSeconds,
      blast: t.grenade.blastRadius + margin,
      near: t.grenade.blastRadius + margin,
      far: t.grenade.maxRange,
    });
  }
  return ways;
}

/** The ways to get `c` out of the way, quickest first: hit it, or set off what lies beside it. */
export function breachPlans(world: World, s: SoldierState, c: CoverPiece): BreachPlan[] {
  const ways = hitIt(world, s, c);
  if (c.hp <= 0) return ways;
  const dt = world.tuning.fire.drum;
  const each = dt.hazardDamage * throughArmor(c.armor, pierceOf(world.tuning, 'drum'));
  const safe = dt.blastRadius + world.tuning.ai.gear.friendMargin;
  const drums = standingCover(world).filter(
    (d) => d.material === 'drum' && circleOverlapsRect(centre(d.rect), dt.blastRadius, c.rect),
  );
  for (const d of drums) {
    // One sets off the next.
    const chain = drums.filter((o) =>
      circleOverlapsRect(centre(d.rect), dt.blastRadius, o.rect),
    ).length;
    if (d === c || chain * each < hpLeft(world, c)) continue;
    for (const way of hitIt(world, s, d)) {
      ways.push({
        ...way,
        piece: c.id,
        blast: Math.max(way.blast, safe),
        near: Math.max(way.near, safe),
      });
    }
  }
  return ways.filter((w) => w.seconds < Infinity).sort((a, b) => a.seconds - b.seconds);
}

interface Barriers {
  standing: readonly Rect[] | undefined;
  /** Per cell: 0 open, 1 breakable things in it, 2 nothing opens it. */
  kind: Uint8Array;
  /** Breakable pieces per blocked cell. */
  pieces: Map<number, CoverPiece[]>;
}
const known = new WeakMap<NavGrid, Barriers>();

function barriers(world: World, nav: NavGrid): Barriers {
  const last = known.get(nav);
  if (last && last.standing === nav.standing) return last;
  const breakable = new Map(
    world.cover.filter((c) => c.hp > 0).map((c): [Rect, CoverPiece] => [c.rect, c]),
  );
  const down = new Set(world.state.coverDestroyed ?? []);
  const kind = new Uint8Array(nav.cols * nav.rows);
  const pieces = new Map<number, CoverPiece[]>();
  for (const r of nav.solids) {
    const piece = breakable.get(r);
    if (piece && down.has(piece.id)) continue;
    for (const i of cellsCovered(nav, r)) {
      if (!piece) {
        kind[i] = 2;
        continue;
      }
      if (kind[i] === 0) kind[i] = 1;
      const here = pieces.get(i);
      if (here) here.push(piece);
      else pieces.set(i, [piece]);
    }
  }
  const out = { standing: nav.standing, kind, pieces };
  known.set(nav, out);
  return out;
}

/** A line from `p` that mostly gets to what `plan` hits. */
function clearShot(world: World, p: Vec2, plan: BreachPlan, minPass: number): boolean {
  const d = distance(p, plan.at);
  const limits: AutopilotTuning = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  if (d < plan.near || d > Math.max(plan.near * 1.5, plan.far * limits.breachReach)) return false;
  const aim = Math.atan2(plan.at.y - p.y, plan.at.x - p.x);
  if (castRay(world, p, aim, d, 'player', { ignoreSoldiers: true }).target) return false;
  const dir = { x: Math.cos(aim), y: Math.sin(aim) };
  const lob = plan.means === 'frag' ? 'lobbed' : 'bullet';
  let pass = 1;
  for (const x of coverCrossings(standingCover(world), p, dir, d, world.tuning, lob)) {
    if (x.piece.id === plan.target) break;
    // A rocket goes off on the first thing it meets.
    pass *= plan.means === 'launcher' ? 0 : 1 - x.piece[lob];
  }
  return pass >= minPass;
}

const SQRT2 = Math.SQRT2;
const STEPS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
] as const;

/**
 * The quickest way to `goal` counting the time to break what's in the way. When nothing gets there,
 * the way to the nearest place that can be reached.
 */
export function breachRoute(
  world: World,
  s: SoldierState,
  goal: Vec2,
  /** What a place costs on top of the walk (× the distance). */
  extra?: (p: Vec2) => number,
  /** Stop looking past this (another way is known to cost it). */
  most = Infinity,
): BreachRoute | null {
  const limits: AutopilotTuning = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  const nav = syncNav(world, !!s.drive);
  const snap = world.tuning.nav.snapRadiusCells;
  const from = nearestOpenCell(nav, s, snap);
  if (from < 0) return null;
  const snapped = nearestOpenCell(nav, goal, snap);
  const to = snapped >= 0 ? snapped : cellIndexAt(nav, goal);
  if (to < 0) return null;
  const { kind, pieces } = barriers(world, nav);
  const speed =
    driveOf(world.tuning, s.roleId)?.maxSpeed ??
    world.tuning.soldier.speed * world.tuning.roleStats[baseRole(s.roleId)].speed;
  const plans = new Map<string, BreachPlan[]>();
  const plan = (c: CoverPiece) => {
    if (!plans.has(c.id)) plans.set(c.id, breachPlans(world, s, c));
    return plans.get(c.id)!;
  };
  /** Cells' worth of walking to clear `c` (Infinity: not worth trying). */
  const price = (c: CoverPiece) => {
    const p = plan(c)[0];
    return p && p.seconds <= limits.breachMaxSeconds
      ? (p.seconds * limits.breachCost * speed) / nav.cellSize
      : Infinity;
  };
  const closed = (i: number) => kind[i] === 2 || nav.dynCount[i] !== 0;
  const n = nav.cols * nav.rows;
  const g = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const gc = to % nav.cols;
  const gr = Math.floor(to / nav.cols);
  const heur = (i: number) => {
    const dx = Math.abs((i % nav.cols) - gc);
    const dy = Math.abs(Math.floor(i / nav.cols) - gr);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  };
  const open = new Heap();
  g[from] = 0;
  open.push(heur(from), from);
  let nearest = from;
  let end = -1;
  for (let cur = open.pop(); cur >= 0; cur = open.pop()) {
    if (done[cur]) continue;
    done[cur] = 1;
    if (open.last > most / nav.cellSize) return null;
    if (cur === to) {
      end = cur;
      break;
    }
    if (kind[cur] === 0 && heur(cur) < heur(nearest)) nearest = cur;
    const col = cur % nav.cols;
    const row = Math.floor(cur / nav.cols);
    const inside = kind[cur] === 1 ? pieces.get(cur) : undefined;
    for (const [dc, dr, step] of STEPS) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc < 0 || nr < 0 || nc >= nav.cols || nr >= nav.rows) continue;
      const ni = nr * nav.cols + nc;
      if (done[ni] || closed(ni)) continue;
      if (dc !== 0 && dr !== 0) {
        // No squeezing past a corner: straight steps only round anything solid.
        const a = row * nav.cols + nc;
        const b = nr * nav.cols + col;
        if (closed(a) || closed(b) || kind[a] === 1 || kind[b] === 1 || kind[ni] === 1) continue;
      }
      let cost = g[cur]! + step * (1 + (extra ? Math.max(0, extra(cellCenter(nav, nc, nr))) : 0));
      // Paid once, on the way in.
      if (kind[ni] === 1)
        for (const c of pieces.get(ni)!) if (!inside?.includes(c)) cost += price(c);
      if (cost < g[ni]!) {
        g[ni] = cost;
        parent[ni] = cur;
        open.push(cost + heur(ni), ni);
      }
    }
  }
  const arrives = end >= 0;
  if (!arrives) end = nearest;
  const cells: number[] = [];
  for (let i = end; i !== -1; i = parent[i]!) cells.push(i);
  cells.reverse();
  const point = (i: number) => cellCenter(nav, i % nav.cols, Math.floor(i / nav.cols));
  const cost = g[end]! * nav.cellSize;
  const blockedAt = cells.findIndex((i) => kind[i] === 1);
  if (blockedAt < 0) {
    const pts = cells.slice(1).map(point);
    if (arrives) pts.push({ x: goal.x, y: goal.y });
    return { path: straighten(nav, s, pts), cost, arrives };
  }
  // The dearest piece first there; whatever else stands in it comes next, one at a time.
  const ways = pieces
    .get(cells[blockedAt]!)!
    .map(plan)
    .reduce((a, b) => (b[0]!.seconds > a[0]!.seconds ? b : a));
  let stand = Math.max(0, blockedAt - 1);
  let breach = ways[0]!;
  // The quickest one that has a clear shot from somewhere on the way there.
  search: for (const way of ways) {
    if (way.seconds > limits.breachMaxSeconds) break;
    for (let k = stand; k >= 0; k--) {
      if (!clearShot(world, point(cells[k]!), way, limits.breachClearShare)) continue;
      stand = k;
      breach = way;
      break search;
    }
  }
  return {
    path: straighten(nav, s, cells.slice(1, stand + 1).map(point)),
    breach,
    cost,
    arrives,
  };
}

/** Drops the points a straight walk can skip. */
function straighten(nav: NavGrid, s: SoldierState, rest: readonly Vec2[]): Vec2[] {
  const at = { x: s.x, y: s.y };
  if (rest.length === 0) return [at, at];
  const out = [at];
  let anchor: Vec2 = at;
  for (let k = 1; k < rest.length; k++) {
    if (isSegmentOpen(nav, anchor, rest[k]!)) continue;
    anchor = rest[k - 1]!;
    out.push(anchor);
  }
  out.push(rest[rest.length - 1]!);
  return out;
}

/** Is what `plan` was to clear still in the way? */
export function breachPending(world: World, plan: BreachPlan): boolean {
  const down = world.state.coverDestroyed;
  return !down?.includes(plan.piece) && !down?.includes(plan.target);
}

/** What breaking it takes this tick, from where `s` stands (null: not from here, or not yet). */
export function breachInput(
  world: World,
  s: SoldierState,
  plan: BreachPlan,
): { aim: number; aimDistance: number; fire?: true; frag?: true } | null {
  const limits: AutopilotTuning = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  if (!clearShot(world, s, plan, limits.breachClearShare)) return null;
  if (
    plan.blast > 0 &&
    world.state.soldiers.some(
      (o) => o !== s && isOurEligible(o) && distance(o, plan.at) <= plan.blast,
    )
  )
    return null;
  const aim = Math.atan2(plan.at.y - s.y, plan.at.x - s.x);
  const aimDistance = distance(s, plan.at);
  if (plan.means !== 'frag') return { aim, aimDistance, fire: true };
  // Still on its way, or no next one yet: no reason to stand there.
  return gearCooldown(world, s, 'frag') > 0 ? null : { aim, aimDistance, frag: true };
}

/** Lowest first; equal costs by cell, so the answer never depends on the order they came in. */
class Heap {
  private readonly f: number[] = [];
  private readonly i: number[] = [];
  /** The cost of the last one out. */
  last = 0;
  push(f: number, i: number): void {
    if (f === Infinity) return;
    let k = this.f.length;
    while (k > 0) {
      const up = (k - 1) >> 1;
      const uf = this.f[up]!;
      if (uf < f || (uf === f && this.i[up]! <= i)) break;
      this.f[k] = uf;
      this.i[k] = this.i[up]!;
      k = up;
    }
    this.f[k] = f;
    this.i[k] = i;
  }
  /** -1: empty. */
  pop(): number {
    if (this.f.length === 0) return -1;
    const top = this.i[0]!;
    this.last = this.f[0]!;
    const f = this.f.pop()!;
    const i = this.i.pop()!;
    const n = this.f.length;
    if (n === 0) return top;
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      const r = c + 1;
      if (
        r < n &&
        (this.f[r]! < this.f[c]! || (this.f[r] === this.f[c] && this.i[r]! < this.i[c]!))
      )
        c = r;
      const cf = this.f[c]!;
      if (f < cf || (f === cf && i <= this.i[c]!)) break;
      this.f[k] = cf;
      this.i[k] = this.i[c]!;
      k = c;
    }
    this.f[k] = f;
    this.i[k] = i;
    return top;
  }
}

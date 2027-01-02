/**
 * Where is the fight a good trade? For a place to stand: how long it takes to put a foe down
 * from there, against what every foe it knows of does to it meanwhile and on the way there. By the
 * game's own rules for cover, so right up against a window or a slit, round the side of a wall, or
 * while a gun is reloading all come out as good places without being named.
 */
import { mountedRange, mountOf } from '../entities/mounted-gun';
import { gunStats } from '../../content/gun-stats';
import { baseRole } from '../../content/roles';
import { CAMPAIGN_AUTOPILOT, type AutopilotTuning } from '../../content/tuning';
import { gunOf } from '../combat/guns';
import { castRay } from '../combat/shots';
import { distance, type Vec2 } from '../core/vec';
import type { SoldierState } from '../entities/soldier';
import type { World } from '../state';
import { coverCrossings, coverGrid, standingCover } from '../world/cover';
import { isSegmentOpen, isWalkable, syncNav } from '../world/nav';
import { TICKS_PER_SECOND } from '../core/time';
import { slowGun } from './field';

/** A foe and where it was last seen. */
export interface KnownFoe {
  soldier: SoldierState;
  at: Vec2;
}

export interface Trade {
  at: Vec2;
  /** Health lost there for each foe put down, as a share of what it has (1: it dies doing it). */
  cost: number;
}

/** The share of bullets from `a` that get to `b`. */
export function passShare(world: World, a: Vec2, b: Vec2): number {
  const d = distance(a, b);
  if (d < 1) return 1;
  const aim = Math.atan2(b.y - a.y, b.x - a.x);
  if (castRay(world, a, aim, d, 'player', { ignoreSoldiers: true }).target) return 0;
  const dir = { x: Math.cos(aim), y: Math.sin(aim) };
  let pass = 1;
  for (const x of coverCrossings(standingCover(world), a, dir, d, world.tuning, 'bullet'))
    pass *= 1 - x.piece.bullet;
  return pass;
}

/** Damage a second `s` does from `from` to someone at `to`. */
export function damageRate(
  world: World,
  s: SoldierState,
  from: Vec2,
  to: Vec2,
  limits: AutopilotTuning,
): number {
  const mounted = mountOf(world, s)?.def;
  const gun = mounted ? (mounted.kind === 'hmg' ? 'mg' : null) : gunOf(s, world.tuning);
  if (!gun) return 0;
  const g = mounted ? world.tuning.mountedGuns.hmg : gunStats(world.tuning, gun, s.roleId);
  const d = distance(from, to);
  const range = mounted ? mountedRange(world, mounted) : g.range;
  if (d > range) return 0;
  const each = g.damage * (gun === 'shotgun' ? world.tuning.shotgun.pellets : 1);
  // A shotgun's pellets spread out; everyone misses more from further off.
  const hits = Math.max(0, 1 - limits.tradeFalloff * (d / range));
  return (each / g.cooldownSeconds) * hits * passShare(world, from, to);
}

/** Seconds before `foe` can shoot at `p`: its reload, and turning round (longer for a set-up gun). */
function delayOf(world: World, foe: SoldierState, at: Vec2, p: Vec2, limits: AutopilotTuning) {
  const tick = world.state.tick;
  const reload = Math.max(0, (foe.reload?.until ?? 0) - tick) / TICKS_PER_SECOND;
  const to = Math.atan2(p.y - at.y, p.x - at.x);
  const off = (aim: number) => Math.abs(Math.atan2(Math.sin(to - aim), Math.cos(to - aim)));
  const slow = slowGun(world, foe);
  const turn = slow
    ? off(slow.aim) > slow.half
      ? limits.tradeSlowTurnSeconds
      : 0
    : (off(foe.facing) * 180) / Math.PI / world.tuning.ai.turnDegreesPerSecond;
  return Math.max(reload, turn);
}

/**
 * How much of the danger at a place is quiet for now (0..1, at most `quietRelief`): the share that
 * comes from foes it knows are reloading, or whose set-up gun points elsewhere. Null: nobody is.
 */
export function quietDanger(world: World, foes: readonly KnownFoe[]): ((p: Vec2) => number) | null {
  const limits: AutopilotTuning = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  const tick = world.state.tick;
  if (
    limits.quietRelief <= 0 ||
    !foes.some((f) => (f.soldier.reload?.until ?? 0) > tick || slowGun(world, f.soldier))
  )
    return null;
  return (p) => {
    let all = 0;
    let quiet = 0;
    for (const f of foes) {
      const rate = damageRate(world, f.soldier, f.at, p, limits);
      all += rate;
      quiet +=
        rate * Math.min(1, delayOf(world, f.soldier, f.at, p, limits) / limits.quietDelaySeconds);
    }
    return all > 0 ? (limits.quietRelief * quiet) / all : 0;
  };
}

/** It can walk straight from `a` to `b`: no wall, and nothing standing across the way. */
function straightWalk(world: World, a: Vec2, b: Vec2): boolean {
  const d = distance(a, b);
  if (d < 1) return true;
  const dir = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  return (
    !castRay(world, a, Math.atan2(dir.y, dir.x), d, 'player', { ignoreSoldiers: true }).target &&
    coverCrossings(standingCover(world), a, dir, d, world.tuning, 'bullet', false).length === 0 &&
    isSegmentOpen(syncNav(world), a, b)
  );
}

function tradeAt(
  world: World,
  s: SoldierState,
  p: Vec2,
  foes: readonly KnownFoe[],
  speed: number,
  limits: AutopilotTuning,
): number {
  let kill = Infinity;
  for (const f of foes) {
    const rate = damageRate(world, s, p, f.at, limits);
    if (rate > 0) kill = Math.min(kill, f.soldier.hp / rate);
  }
  if (kill === Infinity) return Infinity;
  const walk = distance(s, p) / speed;
  let lost = 0;
  for (const f of foes) {
    const delay = delayOf(world, f.soldier, f.at, p, limits);
    // On the way: what it's exposed to at a few places along it.
    for (const k of [0.25, 0.5, 0.75]) {
      if (walk * k < delay) continue;
      const q = { x: s.x + (p.x - s.x) * k, y: s.y + (p.y - s.y) * k };
      lost += damageRate(world, f.soldier, f.at, q, limits) * limits.tradeMovingHits * (walk / 3);
    }
    lost +=
      damageRate(world, f.soldier, f.at, p, limits) * Math.max(0, kill - Math.max(0, delay - walk));
  }
  return lost / Math.max(1, s.hp);
}

/**
 * The best place near `s` to fight `foes` from, or null when none beats where it stands by enough
 * (`tradeGain`). Not for guns that set up, nor vehicles.
 */
export function bestTrade(world: World, s: SoldierState, foes: readonly KnownFoe[]): Trade | null {
  const limits: AutopilotTuning = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  const role = baseRole(s.roleId);
  if (limits.tradeRadius <= 0 || foes.length === 0 || s.drive || s.stance) return null;
  if (!gunOf(s, world.tuning) || role === 'gunner' || role === 'sniper' || role === 'mortar')
    return null;
  // A clear shot already: shooting beats walking.
  if (foes.some((f) => passShare(world, s, f.at) > limits.tradeClearShare)) return null;
  const t = world.tuning;
  const speed = t.soldier.speed * t.roleStats[role].speed;
  const R = limits.tradeRadius;
  const spots: Vec2[] = [];
  for (const share of [0.35, 0.7, 1])
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      spots.push({ x: s.x + Math.cos(a) * R * share, y: s.y + Math.sin(a) * R * share });
    }
  // Right up against what a foe shoots over, on the far side of it: there it stops nothing.
  const off = t.soldier.wallRadius + 4;
  for (const f of foes) {
    for (const c of coverGrid(standingCover(world)).near(f.at, t.cover.fireOverDistance * 2)) {
      if (c.bullet >= t.cover.fireOverBelow) continue;
      const r = c.rect;
      const x = Math.max(r.x, Math.min(f.at.x, r.x + r.w));
      const y = Math.max(r.y, Math.min(f.at.y, r.y + r.h));
      if (f.at.y < r.y) spots.push({ x, y: r.y + r.h + off });
      else if (f.at.y > r.y + r.h) spots.push({ x, y: r.y - off });
      if (f.at.x < r.x) spots.push({ x: r.x + r.w + off, y });
      else if (f.at.x > r.x + r.w) spots.push({ x: r.x - off, y });
    }
  }
  const here = tradeAt(world, s, s, foes, speed, limits);
  let best: Trade | null = null;
  for (const p of spots) {
    if (distance(p, s) > R * 1.01 || !isWalkable(world, p)) continue;
    const cost = tradeAt(world, s, p, foes, speed, limits);
    if (cost < (best?.cost ?? Infinity) && straightWalk(world, s, p)) best = { at: p, cost };
  }
  if (!best || best.cost > limits.tradeMaxCost) return null;
  return best.cost < here - limits.tradeGain || (here === Infinity && best.cost < Infinity)
    ? best
    : null;
}

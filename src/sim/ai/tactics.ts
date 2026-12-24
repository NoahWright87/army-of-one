/**
 * (Prototype) Squad tactics for the AI (`tuning.ai.tactics`, off by default; the dev arena turns
 * it on per side). Helpers the brain calls when it's on:
 *
 * - Flanking: close-range roles come at a target from the side, swung off their squad's line of
 *   advance, hopping from cover to cover (hidden from the target) instead of walking straight in.
 * - Spacing: in a fight soldiers keep a few metres from squadmates (one grenade, one soldier),
 *   and fan out sideways when they advance.
 * - Teamwork: advancing in a Shield's lee, Medics just behind the hurt, a cap on how many go to
 *   cover a hit squadmate.
 * - Mines: steering round the mines its side knows of.
 *
 * Pure and deterministic (hash rolls, id order), like the rest of the brain.
 */
import type { AiTactics } from '../../content/tuning';
import { baseRole, roleDef } from '../../content/roles';
import { hash01 } from '../core/hash';
import { distance, distanceSq, type Vec2 } from '../core/vec';
import { hasLineOfSight } from '../combat/shots';
import { isEligible, soldierMaxHp, type SoldierState } from '../entities/soldier';
import { mineHidden } from '../entities/mine';
import type { World } from '../state';
import { coverGrid, standingCover } from '../world/cover';
import { wallGrid } from '../world/rect-grid';
import { isSegmentWalkable, isWalkable } from '../world/nav';
import { roofAt } from '../world/atmosphere';
import { meters } from '../../content/units';

/** Squadmates (same side, AI, alive, on foot) within `r` of `p`, not `s` itself. */
function mates(world: World, s: SoldierState, p: Vec2, r: number): SoldierState[] {
  const r2 = r * r;
  return world.state.soldiers.filter(
    (a) => a !== s && a.ai && a.team === s.team && isEligible(a) && distanceSq(a, p) <= r2,
  );
}

/**
 * (2026-12) How much a soldier counts in a fight: its role's `threat` (a Tank is worth several
 * riflemen), scaled by its health with `byHealth` (a nearly dead one, not many; never below
 * `floor` of it).
 */
export function strengthOf(world: World, s: SoldierState, byHealth = true, floor = 0.15): number {
  const threat = roleDef(s.roleId).ai.threat;
  if (!byHealth) return threat;
  const hp = s.hp / Math.max(1, soldierMaxHp(world.tuning, s.roleId, s.team));
  return threat * Math.max(floor, Math.min(1, hp));
}

/** The strength of `foes` within `r` of `p`. */
export function threatNear(
  world: World,
  p: Vec2,
  r: number,
  foes: readonly SoldierState[],
  byHealth = true,
): number {
  const r2 = r * r;
  let n = 0;
  for (const o of foes) if (distanceSq(o, p) <= r2) n += strengthOf(world, o, byHealth);
  return n;
}

/** Its own strength plus its squadmates' within `r`. */
export function ownThreatNear(world: World, s: SoldierState, r: number, byHealth = true): number {
  let n = strengthOf(world, s, byHealth);
  for (const a of mates(world, s, s, r)) n += strengthOf(world, a, byHealth);
  return n;
}

function rotate(v: Vec2, a: number): Vec2 {
  const c = Math.cos(a);
  const si = Math.sin(a);
  return { x: v.x * c - v.y * si, y: v.x * si + v.y * c };
}

function unit(from: Vec2, to: Vec2): Vec2 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** Its side's middle near it (itself included): where "our line" is. */
function squadCentre(world: World, s: SoldierState): Vec2 {
  const near = mates(world, s, s, 450);
  let x = s.x;
  let y = s.y;
  for (const a of near) {
    x += a.x;
    y += a.y;
  }
  return { x: x / (near.length + 1), y: y / (near.length + 1) };
}

/**
 * Where to approach a target from: `keep` away from it, swung round off the squad's line of
 * advance by up to `flankAngle` × how keen it is, to the side it's already on (or a hash roll).
 * Null when it doesn't flank (keenness 0) or nowhere walkable.
 */
export function flankPoint(
  world: World,
  s: SoldierState,
  target: Vec2,
  keep: number,
  tac: AiTactics,
  salt: string,
  foe?: SoldierState,
): Vec2 | null {
  let keen = tac.flank * (roleDef(s.roleId).ai.flank ?? 0);
  // A gun that's slow to turn or dug in facing one way (a vehicle; a set-up Machine Gunner): some
  // of the squad pin it from the front, the rest go round where it isn't pointing.
  const gunAim = foe?.drive ? foe.drive.turret : foe?.settled === 'deployed' ? foe.facing : null;
  if (gunAim !== null && tac.flankGuns > 0) keen = Math.max(keen, tac.flankGuns);
  if (keen <= 0 || s.drive) return null;
  // Only some of a squad flank: the keener the role, the more of them.
  if (hash01(`${salt}${s.id}:flanker`) > Math.min(1, keen * 1.2)) return null;
  const c = squadCentre(world, s);
  const base = unit(target, c); // from the target toward our line
  const cross = (s.x - c.x) * -base.y + (s.y - c.y) * base.x;
  let side =
    Math.abs(cross) > 30 ? Math.sign(cross) : hash01(`${salt}${s.id}:flankSide`) < 0.5 ? -1 : 1;
  if (gunAim !== null) {
    // Round the way it would have to turn furthest to follow.
    const to = Math.atan2(s.y - target.y, s.x - target.x);
    const off = Math.atan2(Math.sin(to - gunAim), Math.cos(to - gunAim));
    side = off >= 0 ? 1 : -1;
  }
  for (let k = 1; k >= 0.25; k -= 0.25) {
    // (2026-12, [D200]) Round a slow gun they spread wider, encircling it.
    const swing = gunAim !== null ? Math.max(tac.flankAngle, tac.encircleAngle) : tac.flankAngle;
    const dir = rotate(base, side * swing * Math.min(1, keen) * k);
    const p = { x: target.x + dir.x * keep, y: target.y + dir.y * keep };
    if (p.x > 30 && p.y > 30 && p.x < world.map.width - 30 && p.y < world.map.height - 30) {
      if (isWalkable(world, p, false)) return p;
    }
  }
  return null;
}

/**
 * The next cover hop toward `goal`: a spot beside cover or a wall within `tac.hopRadius` that
 * gets it at least a little closer, hidden from the threat if it can be. Null: none worth it.
 */
export function coverHop(
  world: World,
  s: SoldierState,
  goal: Vec2,
  threat: Vec2,
  tac: AiTactics,
): Vec2 | null {
  const R = meters(tac.hopRadius);
  const here = distance(s, goal);
  if (here < 90) return null;
  const off = world.tuning.soldier.wallRadius + 8;
  const rects = [
    ...coverGrid(standingCover(world))
      .near(s, R)
      .map((c) => c.rect),
    ...wallGrid(world.map.walls).near(s, R),
  ];
  const others = mates(world, s, s, R + 200);
  let best: Vec2 | null = null;
  let bestScore = -Infinity;
  for (const r of rects) {
    // Skip the long border walls and anything out of reach.
    if (r.w > 600 || r.h > 600) continue;
    if (r.x > s.x + R || r.x + r.w < s.x - R || r.y > s.y + R || r.y + r.h < s.y - R) continue;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const cands: Vec2[] = [
      { x: r.x - off, y: cy },
      { x: r.x + r.w + off, y: cy },
      { x: cx, y: r.y - off },
      { x: cx, y: r.y + r.h + off },
      { x: r.x - off, y: r.y - off },
      { x: r.x + r.w + off, y: r.y - off },
      { x: r.x - off, y: r.y + r.h + off },
      { x: r.x + r.w + off, y: r.y + r.h + off },
    ];
    for (const c of cands) {
      const d = distance(s, c);
      if (d > R || d < 40) continue;
      const progress = here - distance(c, goal);
      if (progress < 40) continue;
      if (!isWalkable(world, c, false)) continue;
      const hidden = !hasLineOfSight(
        world,
        c,
        threat,
        s.team === 'enemy' ? 'enemy' : 'player',
        s.id,
      );
      let score = progress / R + (hidden ? 0.8 : 0) - d / (R * 4);
      for (const o of others) {
        const od = distance(o, c);
        if (od < 70) score -= (70 - od) / 70;
        if (o.ai?.dest && distance(o.ai.dest, c) < 50) score -= 0.6;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
  }
  return bestScore > 0.3 ? best : null;
}

/** A sideways offset for an advance: each soldier its own lane, `spread` either side. */
export function fanOut(
  world: World,
  s: SoldierState,
  from: Vec2,
  to: Vec2,
  spread: number,
  salt: string,
): Vec2 {
  // Indoors a squad stacks up and goes through the doors: no lanes.
  if (roofAt(world.map, s) || roofAt(world.map, to)) return to;
  const u = unit(from, to);
  const lane = (hash01(`${salt}${s.id}:lane`) * 2 - 1) * spread;
  const p = { x: to.x - u.y * lane, y: to.y + u.x * lane };
  return isWalkable(world, p, false) && isSegmentWalkable(world, to, p) ? p : to;
}

/** A friendly Shield screening near it: a spot in its lee (behind it from the threat). */
export function shieldLee(world: World, s: SoldierState, threat: Vec2, salt: string): Vec2 | null {
  if (baseRole(s.roleId) === 'shield' || s.drive) return null;
  let best: SoldierState | null = null;
  let bestD = 380;
  for (const a of mates(world, s, s, 380)) {
    if (baseRole(a.roleId) !== 'shield' || a.ai?.behavior !== 'screen') continue;
    const d = distance(a, s);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  if (!best) return null;
  const u = unit(best, threat);
  const lane = (hash01(`${salt}${s.id}:lee`) * 2 - 1) * 28;
  const back = 46 + hash01(`${salt}${s.id}:leeBack`) * 40;
  const p = { x: best.x - u.x * back - u.y * lane, y: best.y - u.y * back + u.x * lane };
  return isWalkable(world, p, false) ? p : null;
}

/**
 * A Medic's spot: just behind (from the threat) its most hurt squadmate within reach, inside its
 * aura; with nobody hurt, behind the middle of its friends. Null with no friends near.
 */
export function tendSpot(world: World, s: SoldierState, threat: Vec2, salt: string): Vec2 | null {
  const near = mates(world, s, s, 650).filter((a) => !a.drive);
  if (near.length === 0) return null;
  let worst: SoldierState | null = null;
  let worstFrac = 0.97;
  for (const a of near) {
    const frac = a.hp / Math.max(1, soldierMaxHp(world.tuning, a.roleId, a.team));
    if (frac < worstFrac) {
      worstFrac = frac;
      worst = a;
    }
  }
  let anchor: Vec2;
  let back: number;
  if (worst) {
    anchor = worst;
    back = world.tuning.medic.auraRadius * 0.55;
  } else {
    let x = 0;
    let y = 0;
    for (const a of near) {
      x += a.x;
      y += a.y;
    }
    anchor = { x: x / near.length, y: y / near.length };
    back = world.tuning.medic.auraRadius * 0.9;
  }
  const u = unit(anchor, threat);
  const lane = (hash01(`${salt}${s.id}:tend`) * 2 - 1) * 30;
  const p = { x: anchor.x - u.x * back - u.y * lane, y: anchor.y - u.y * back + u.x * lane };
  return isWalkable(world, p, false) ? p : { x: anchor.x, y: anchor.y };
}

/** How many squadmates are already covering `allyId` (behaviour 'protect'). */
export function protectors(world: World, s: SoldierState, allyId: string): number {
  let n = 0;
  for (const a of world.state.soldiers) {
    if (a !== s && a.ai?.behavior === 'protect' && a.ai.protectAlly === allyId && a.alive) n++;
  }
  return n;
}

/**
 * A push away from squadmates closer than `spacing` metres (0 when spread out): added to its
 * movement, so a fight doesn't end in a huddle.
 */
export function spacingPush(
  world: World,
  s: SoldierState,
  spacing: number,
  /** (2026-12, [D200]) Where the threat is: a soldier in a Shield's lee stays tucked in. */
  threat?: Vec2 | null,
): Vec2 {
  // Indoors there's no room to spread out (and pushing apart shoves them through doorways).
  if (spacing <= 0 || s.drive || roofAt(world.map, s)) return { x: 0, y: 0 };
  const R = meters(spacing);
  let x = 0;
  let y = 0;
  for (const a of mates(world, s, s, R)) {
    const d = distance(a, s);
    if (threat && baseRole(a.roleId) === 'shield' && behind(s, a, threat)) continue;
    const k = (R - d) / R;
    if (d < 0.5) {
      const ang = hash01(`${s.id}/${a.id}:apart`) * Math.PI * 2;
      x += Math.cos(ang) * k;
      y += Math.sin(ang) * k;
    } else {
      x += ((s.x - a.x) / d) * k;
      y += ((s.y - a.y) / d) * k;
    }
  }
  return { x, y };
}

/** Whether `s` is on the far side of `a` from `threat` (in its lee). */
function behind(s: Vec2, a: Vec2, threat: Vec2): boolean {
  const tx = threat.x - a.x;
  const ty = threat.y - a.y;
  return (s.x - a.x) * tx + (s.y - a.y) * ty < 0;
}

/**
 * Mines its side knows of: ours (the player's team) the ones an Engineer spotted ([D183]); the enemy
 * knows its own. Returns a push away from known idle mines close ahead, and an armed one to run
 * from (any side: the blast hurts everyone).
 */
export function mineDanger(world: World, s: SoldierState): { push: Vec2; armed: Vec2 | null } {
  const defs = world.map.mines ?? [];
  const mt = world.tuning.mine;
  const R = mt.triggerRadius + 16;
  let x = 0;
  let y = 0;
  let armed: Vec2 | null = null;
  let armedD = mt.blastRadius + 30;
  world.state.mines.forEach((m, i) => {
    if (m.state === 'detonated') return;
    const p = defs[i]!.position;
    const d = distance(s, p);
    if (m.state === 'armed') {
      if (d < armedD) {
        armedD = d;
        armed = p;
      }
      return;
    }
    // The enemy's own mines never go off under it: it doesn't need to steer.
    // Ours only steer round the ones an Engineer spotted (or all, with mines not hidden): the
    // last-moment warning a player gets is too late to swerve by.
    const known = world.tuning.mine.hidden ? !!m.spotted : !mineHidden(world, i);
    if (s.team === 'enemy' || d > R || !known) return;
    const k = (R - d) / R;
    x += ((s.x - p.x) / (d || 1)) * k * 2;
    y += ((s.y - p.y) / (d || 1)) * k * 2;
  });
  return { push: { x, y }, armed };
}

/** Nothing solid (a wall, not low cover) between `a` and `b`: a grenade or shell gets there. */
export function lobClear(world: World, a: Vec2, b: Vec2): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  for (const r of world.map.walls) {
    if (r.x > maxX || r.x + r.w < minX || r.y > maxY || r.y + r.h < minY) continue;
    if (segmentHits(a, b, r)) return false;
  }
  return true;
}

function segmentHits(a: Vec2, b: Vec2, r: { x: number; y: number; w: number; h: number }): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - r.x],
    [dx, r.x + r.w - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.h - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const u = q / p;
      if (p < 0) t0 = Math.max(t0, u);
      else t1 = Math.min(t1, u);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/**
 * (Prototype) Where a retreat goes: away from every foe it knows of (not to a rally point that
 * may lie past them), just out of their reach rather than all the way back, toward squadmates
 * and cover. Candidates fan out ±75° around "away" at two distances; ones that pass close to a
 * foe, or can't be walked to in a line, are out.
 */
export function retreatAway(
  world: World,
  s: SoldierState,
  foes: readonly Vec2[],
  threat: Vec2,
  reach: number,
  distanceMax: number,
  covered: (spot: Vec2, from: Vec2) => boolean,
): Vec2 | null {
  const near = foes.filter((f) => distance(f, s) <= reach * 1.6);
  const known = near.length ? near : [threat];
  let ax = 0;
  let ay = 0;
  for (const f of known) {
    const d = Math.max(60, distance(s, f));
    ax += (s.x - f.x) / (d * d);
    ay += (s.y - f.y) / (d * d);
  }
  const al = Math.hypot(ax, ay);
  if (al === 0) return null;
  const away = { x: ax / al, y: ay / al };
  const friends = mates(world, s, s, distanceMax * 2);
  let best: Vec2 | null = null;
  let bestScore = -Infinity;
  for (const deg of [0, -25, 25, -50, 50, -75, 75]) {
    const dir = rotate(away, (deg * Math.PI) / 180);
    for (const k of [1, 0.6]) {
      const p = { x: s.x + dir.x * distanceMax * k, y: s.y + dir.y * distanceMax * k };
      if (!isWalkable(world, p, false) || !isSegmentWalkable(world, s, p)) continue;
      let closest = Infinity;
      let passes = false;
      for (const f of known) {
        closest = Math.min(closest, distance(p, f));
        if (segmentDistance(s, p, f) < Math.min(distance(s, f), reach * 0.5)) passes = true;
      }
      if (passes) continue;
      let pals = 0;
      for (const a of friends) if (distance(a, p) <= 160) pals++;
      const score =
        Math.min(closest, reach * 1.1) / reach +
        (covered(p, threat) ? 0.35 : 0) +
        0.12 * Math.min(3, pals) -
        Math.abs(deg) / 400;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
  }
  return best;
}

/** Closest distance from `p` to the segment a–b. */
function segmentDistance(a: Vec2, b: Vec2, p: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

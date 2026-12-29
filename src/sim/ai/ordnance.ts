/**
 * ([D303]) What a grenade or a rocket is worth: the damage it can be expected to do to every foe it
 * knows of, less the harm to our own, by the game's own rules for where it goes off and what
 * shelters whom. So a grenade is for foes behind cover, and a rocket for those beside something it
 * goes off against (a wall, a doorway, the inside of a room) without being named.
 */
import { launcherStats } from '../../content/gun-stats';
import { baseRole, roleDef } from '../../content/roles';
import { CAMPAIGN_AUTOPILOT, type AutopilotTuning } from '../../content/tuning';
import { blastReach } from '../combat/blast';
import { castRay } from '../combat/shots';
import { distance, type Vec2 } from '../core/vec';
import { isEligible, type SoldierState } from '../entities/soldier';
import type { World } from '../state';
import { coverCrossings, standingCover } from '../world/cover';
import type { KnownFoe } from './trade';

const limitsOf = (world: World): AutopilotTuning => world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;

interface Charge {
  radius: number;
  damage: number;
  /** Extra damage at a distance (a grenade's fragments). */
  beyond?: (d: number) => number;
}

/** Damage to the foes less that to friends (and the shooter, standing at `from`), going off at `c`. */
function worthAt(
  world: World,
  s: SoldierState,
  from: Vec2,
  foes: readonly KnownFoe[],
  c: Vec2,
  charge: Charge,
  hitCover?: string,
  direct?: { foe: KnownFoe; damage: number },
): number {
  const reach = (at: Vec2, who: SoldierState) => {
    const d = distance(at, c);
    const body = {
      x: at.x,
      y: at.y,
      ...(who.drive ? { drive: who.drive } : {}),
      ...(who.deck ? { deck: who.deck } : {}),
    };
    const hit = blastReach(world, c, body, charge.radius, undefined, hitCover).share;
    return hit * charge.damage + (charge.beyond?.(d) ?? 0) * (d > charge.radius ? 1 : hit);
  };
  let worth = 0;
  for (const f of foes) {
    const amount = reach(f.at, f.soldier) + (direct?.foe === f ? direct.damage : 0);
    worth += Math.min(f.soldier.hp, amount);
  }
  const cost = limitsOf(world).ordnanceFriend;
  for (const o of world.state.soldiers) {
    if (o.team !== s.team || !isEligible(o)) continue;
    const at = o === s ? from : o;
    if (distance(at, c) <= charge.radius) worth -= cost * Math.min(o.hp, reach(at, o));
  }
  return worth;
}

/** What a rocket or shell fired from `from` at `at` is worth, over its aim error. */
export function rocketWorth(
  world: World,
  s: SoldierState,
  from: Vec2,
  at: Vec2,
  foes: readonly KnownFoe[],
): number {
  const weapon = roleDef(s.roleId).weapon;
  if (weapon !== 'rocket' && weapon !== 'shell') return 0;
  const t = launcherStats(world.tuning, weapon, s.roleId);
  const charge = { radius: t.blastRadius, damage: t.blastDamage };
  const body = world.tuning.soldier.hitboxRadius;
  const straight = Math.atan2(at.y - from.y, at.x - from.x);
  const cover = standingCover(world);
  const errors = [-0.8, -0.4, 0, 0.4, 0.8];
  let total = 0;
  for (const e of errors) {
    const aim = straight + e * t.soldierAimError;
    const dir = { x: Math.cos(aim), y: Math.sin(aim) };
    let end = castRay(world, from, aim, t.range, 'player', { ignoreSoldiers: true }).distance;
    let hit: KnownFoe | undefined;
    for (const f of foes) {
      const dx = f.at.x - from.x;
      const dy = f.at.y - from.y;
      const along = dx * dir.x + dy * dir.y;
      const off = Math.abs(dx * dir.y - dy * dir.x);
      if (along <= 0 || off >= body) continue;
      const d = along - Math.sqrt(body * body - off * off);
      if (d < end) {
        end = Math.max(0, d);
        hit = f;
      }
    }
    const point = (d: number) => ({ x: from.x + dir.x * d, y: from.y + dir.y * d });
    let flies = 1;
    for (const x of coverCrossings(cover, from, dir, end, world.tuning, 'bullet')) {
      total +=
        flies *
        x.piece.bullet *
        worthAt(world, s, from, foes, point(x.distance), charge, x.piece.id);
      flies *= 1 - x.piece.bullet;
    }
    if (flies > 0)
      total +=
        flies *
        worthAt(
          world,
          s,
          from,
          foes,
          point(end),
          charge,
          undefined,
          hit && { foe: hit, damage: t.directDamage },
        );
  }
  return total / errors.length;
}

/** What a frag grenade thrown from `from` to `at` is worth: it may bounce off cover on the way. */
export function fragWorth(
  world: World,
  s: SoldierState,
  from: Vec2,
  at: Vec2,
  foes: readonly KnownFoe[],
): number {
  const g = world.tuning.grenade;
  const d = distance(from, at);
  if (d < 1) return 0;
  const dir = { x: (at.x - from.x) / d, y: (at.y - from.y) / d };
  let over = 1;
  for (const x of coverCrossings(standingCover(world), from, dir, d, world.tuning, 'lobbed'))
    over *= 1 - x.piece.lobbed;
  if (over <= 0) return 0;
  const body = world.tuning.soldier.hitboxRadius;
  const beyond = (r: number) =>
    r > g.fragmentRange
      ? 0
      : g.fragments * g.fragmentDamage * Math.min(1, body / (Math.PI * Math.max(1, r)));
  return (
    over *
    worthAt(world, s, from, foes, at, { radius: g.blastRadius, damage: g.blastDamage, beyond })
  );
}

/** The foe this soldier's own launcher or grenades do the most to, and how much; null: none. */
export function bestShell(
  world: World,
  s: SoldierState,
  foes: readonly KnownFoe[],
): { foe: KnownFoe; worth: number } | null {
  const weapon = roleDef(s.roleId).weapon;
  if (limitsOf(world).ordnanceSeconds <= 0 || baseRole(s.roleId) === 'mortar') return null;
  const lob = weapon === 'grenade';
  if (!lob && weapon !== 'rocket' && weapon !== 'shell') return null;
  let best: { foe: KnownFoe; worth: number } | null = null;
  for (const foe of foes) {
    const worth = (lob ? fragWorth : rocketWorth)(world, s, s, foe.at, foes);
    if (worth > (best?.worth ?? 0)) best = { foe, worth };
  }
  return best;
}

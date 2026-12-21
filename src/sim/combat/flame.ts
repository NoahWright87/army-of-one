/**
 * (PHASE26, [D219]) The Flamethrower. While fire is held it sprays a burst every
 * `flame.cooldownSeconds`: everyone in the cone is burned and set alight (friends too), and heat
 * goes into the ground and into whatever stops the jet. Walls and closed gates stop it; cover takes
 * its share. The shooter's own boots stay clear, but walking into what it lit is its own problem.
 */
import { hash01 } from '../core/hash';
import type { Vec2 } from '../core/vec';
import { hitRadiusOf, isEligible, teamOf, type SoldierState } from '../entities/soldier';
import { emit, type World } from '../state';
import { markFired } from '../world/concealment';
import { addHeat, cellAt, setAlight } from '../world/fire';
import { blastReach } from './blast';
import { damageSoldier } from './damage';
import { castRay } from './shots';

/** One burst from `s` along `angle`. Called by live soldiers, the AI and echoes alike. */
export function sprayFlame(world: World, s: SoldierState, angle: number): void {
  const ft = world.tuning.flame;
  const { tick, soldiers } = world.state;
  const dt = ft.cooldownSeconds;
  const from: Vec2 = { x: s.x, y: s.y };
  const team = teamOf(s) === 'enemy' ? 'enemy' : 'player';
  markFired(world, s.id);

  // Where the jet reaches: a fan of rays, each its own cells, so nothing gets a double dose.
  const cells = new Map<number, Vec2>();
  const n = Math.max(1, Math.floor(ft.rays));
  let reach = 0;
  for (let k = 0; k < n; k++) {
    const jitter = (hash01(`${s.id}@${tick}:flame${k}`) - 0.5) / n;
    const a = angle + ft.halfAngle * (n > 1 ? (2 * k) / (n - 1) - 1 + jitter : jitter);
    const hit = castRay(world, from, a, ft.range, team, {
      ignoreId: s.id,
      ignoreSoldiers: true,
      coverKey: `${s.id}@${tick}:flame${k}`,
    });
    if (k === Math.floor(n / 2)) reach = hit.distance;
    // A little past what stopped it, so a crate or a bunker's foot catches.
    const end = hit.distance + (hit.target ? 6 : 0);
    const step = world.tuning.fire.cell / 2;
    for (let d = Math.min(ft.groundFrom, end); ; d = Math.min(end, d + step)) {
      const p = { x: from.x + Math.cos(a) * d, y: from.y + Math.sin(a) * d };
      const i = cellAt(world, p);
      if (i >= 0 && !cells.has(i)) cells.set(i, p);
      if (d >= end) break;
    }
  }
  for (const p of cells.values()) addHeat(world, p, ft.heatPerSecond * dt, s.id);

  for (const o of soldiers) {
    if (o === s || !isEligible(o)) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = Math.hypot(dx, dy);
    const r = hitRadiusOf(world.tuning, o);
    if (d - r > ft.range) continue;
    const off = Math.abs(
      Math.atan2(Math.sin(Math.atan2(dy, dx) - angle), Math.cos(Math.atan2(dy, dx) - angle)),
    );
    if (d > r && off > ft.halfAngle + Math.asin(Math.min(1, r / d))) continue;
    // Walls take all of it and cover its share (as with a blast), and a closed gate too.
    const { share } = blastReach(world, from, o, ft.range + r, 0.5);
    if (share <= 0 || (d > r && !clear(world, from, o, d - r))) continue;
    damageSoldier(world, o, ft.damagePerSecond * dt * share, s.id, 'fire', from);
    setAlight(o, ft.catchPerSecond * dt * share, s.id);
  }
  emit(world, {
    kind: 'flameSprayed',
    tick,
    by: s.id,
    fromX: from.x,
    fromY: from.y,
    angle,
    reach,
  });
}

/** Nothing solid (a gate, a wreck, a bunker) in the way. */
function clear(world: World, from: Vec2, to: Vec2, d: number): boolean {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  const hit = castRay(world, from, a, d, 'enemy', { ignoreSoldiers: true });
  return hit.target === null;
}

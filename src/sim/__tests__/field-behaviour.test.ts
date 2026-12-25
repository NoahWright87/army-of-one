/**
 * (2026-12, [D203]) What soldiers do with the heat map: take the least exposed way, back off
 * from danger above their courage (sprinting when the way is safe), hunker down when nowhere is
 * safer, and go and look at danger they sense when they know of no enemy.
 */
import { describe, expect, it } from 'vitest';
import { arenaStep, createArenaWorld, type ArenaConfig } from '../../gen/arena';
import type { Vec2 } from '../core/vec';
import { distance } from '../core/vec';
import { stepField } from '../ai/field';
import type { World } from '../state';
import type { SquadDef } from '../world/map';
import { findPath } from '../world/nav';
import { arena, run, soldierAt, world } from './helpers';

const T = { ai: { tactics: { enabled: true } } };

const squad: SquadDef = {
  id: 'red',
  members: [{ position: { x: 500, y: 800 } }],
  order: { kind: 'guard' },
};

/** A wall across the arena: the player behind it keeps the squad awake but out of sight. */
const wall = { x: 0, y: 420, w: 1000, h: 40 };

function setup(): { w: World; red: () => World['state']['soldiers'][number] } {
  const w = world(arena({ walls: [wall], squads: [squad] }), T);
  soldierAt(w, { x: 500, y: 200 });
  stepField(w, []);
  const red = () => w.state.soldiers.find((s) => s.ai)!;
  return { w, red };
}

/** Sets the enemy team's sensed danger: `value(p)` in every cell (raw, before ÷ unit). */
function paint(w: World, value: (p: Vec2) => number): void {
  const h = w.state.heat!;
  const layer = h.teams.enemy!.world;
  for (let i = 0; i < h.cols * h.rows; i++) {
    const p = { x: ((i % h.cols) + 0.5) * h.cell, y: (Math.floor(i / h.cols) + 0.5) * h.cell };
    layer.v[i * 4] = value(p);
    layer.t[i] = w.state.tick;
  }
}

describe('heat map behaviour ([D203])', () => {
  it('paths go round danger when that is worth the walk', () => {
    const w = world(arena(), T);
    const from = { x: 200, y: 500 };
    const to = { x: 800, y: 500 };
    // A hot band across the middle, with a cool gap near the top.
    const hot = (p: Vec2) => (Math.abs(p.x - 500) < 80 && p.y > 300 ? 4 : 0);
    const plain = findPath(w, from, to)!;
    const safe = findPath(w, from, to, { extra: hot, extraCap: 4 })!;
    expect(plain.length).toBe(2);
    expect(safe.length).toBeGreaterThan(2);
    // It crosses the band through the gap.
    const crossing = safe.find((p) => Math.abs(p.x - 500) < 80);
    const crosses =
      crossing ?? safe.reduce((a, b) => (Math.abs(a.x - 500) < Math.abs(b.x - 500) ? a : b));
    expect(crosses.y).toBeLessThan(330);
  });

  it('danger above its courage: it backs off to somewhere cooler, sprinting', () => {
    const { w, red } = setup();
    const start = { x: red().x, y: red().y };
    let sprinted = false;
    for (let i = 0; i < 120; i++) {
      paint(w, (p) => (distance(p, start) < 160 ? 12 : 0));
      run(w, 1);
      if (red().ai!.sprintSafe) sprinted = true;
    }
    expect(distance(red(), start)).toBeGreaterThan(100);
    expect(sprinted).toBe(true);
  });

  it('danger everywhere: it hunkers down where it is', () => {
    const { w, red } = setup();
    const start = { x: red().x, y: red().y };
    let hunkered = false;
    for (let i = 0; i < 90; i++) {
      paint(w, (p) => (p.y > 460 ? 12 : 0));
      run(w, 1);
      if (red().ai!.hunkered) hunkered = true;
    }
    expect(hunkered).toBe(true);
    expect(distance(red(), start)).toBeLessThan(30);
  });

  it('no enemy known, danger sensed nearby: it goes to look', () => {
    const { w, red } = setup();
    const there = { x: 800, y: 760 };
    const start = { x: red().x, y: red().y };
    for (let i = 0; i < 180; i++) {
      paint(w, (p) => (distance(p, there) < 100 ? 2 : 0));
      run(w, 1);
    }
    expect(red().ai!.looking).toBeTruthy();
    expect(distance(red().ai!.looking!, there)).toBeLessThan(100);
    expect(distance(red(), there)).toBeLessThan(distance(start, there) - 60);
  });

  it('with looking off (as on Easy) it stays put', () => {
    const w = world(arena({ walls: [wall], squads: [squad] }), {
      ai: { tactics: { enabled: true, field: { investigate: false } } },
    });
    soldierAt(w, { x: 500, y: 200 });
    stepField(w, []);
    const red = w.state.soldiers.find((s) => s.ai)!;
    const there = { x: 800, y: 760 };
    for (let i = 0; i < 120; i++) {
      paint(w, (p) => (distance(p, there) < 100 ? 2 : 0));
      run(w, 1);
    }
    expect(red.ai!.looking ?? null).toBeNull();
  });

  // Many fights: seconds of work, more on a busy machine.
  it(
    'riflemen walk and shoot (volume of fire), and do it far more with moveFire on',
    { timeout: 20_000 },
    () => {
      const shotsOnTheMove = (moveFire: boolean) => {
        const cfg: ArenaConfig = {
          left: { preset: 'normal', units: { rifleman: 6 }, tacticsTuning: { moveFire } },
          right: { preset: 'normal', units: { rifleman: 6 }, tactics: false },
          barriers: {},
        };
        let n = 0;
        for (const seed of [1, 2]) {
          const w = createArenaWorld(cfg, seed);
          for (let i = 0; i < 60 * 30; i++) {
            arenaStep(w);
            for (const s of w.state.soldiers) {
              if (
                s.alive &&
                s.team !== 'enemy' &&
                s.lastFiredTick === w.state.tick &&
                s.moveFrac > 0.05
              )
                n++;
            }
          }
        }
        return n;
      };
      const on = shotsOnTheMove(true);
      expect(on).toBeGreaterThan(0);
      expect(on).toBeGreaterThan(shotsOnTheMove(false) * 1.5);
    },
  );
});

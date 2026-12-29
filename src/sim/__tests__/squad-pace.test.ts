/**
 * (2026-12) How a squad moves together: it walks up to a fight (sprinting only to get out of
 * danger), eases off for a hurt squadmate falling behind, and a wounded soldier with a healthy
 * group near follows a few metres behind them instead of falling back alone.
 */
import { describe, expect, it } from 'vitest';
import { arenaStep, createArenaWorld, type ArenaConfig } from '../../gen/arena';
import { meters } from '../../content/units';
import { distance } from '../core/vec';
import { soldierMaxHp } from '../entities/soldier';
import type { World } from '../state';
import type { SquadDef } from '../world/map';
import { arena, idle, run, soldierAt, world } from './helpers';

type Knobs = { walkApproach?: boolean; squadPace?: boolean; secondRank?: boolean };

function squadWorld(knobs: Knobs, hurt: number[], hp = 0.45): World {
  const squad: SquadDef = {
    id: 'red',
    members: [
      { position: { x: 400, y: 850 }, facing: -Math.PI / 2 },
      { position: { x: 500, y: 850 }, facing: -Math.PI / 2 },
      { position: { x: 600, y: 850 }, facing: -Math.PI / 2 },
    ],
    order: { kind: 'guard' },
  };
  const w = world(arena({ squads: [squad] }), { ai: { tactics: { enabled: true, ...knobs } } });
  soldierAt(w, { x: 500, y: 450 });
  for (const i of hurt) {
    const s = w.state.soldiers.filter((o) => o.ai)[i]!;
    // Badly hurt a while ago, healing (wounded until half health again).
    s.hp = soldierMaxHp(w.tuning, s.roleId, s.team) * hp;
    s.ai!.lastHp = s.hp;
    s.ai!.wounded = true;
  }
  return w;
}

const reds = (w: World) => w.state.soldiers.filter((s) => s.ai);

describe('moving as a squad', () => {
  it('a wounded soldier with a healthy group near stays a few metres behind them', () => {
    const w = squadWorld({}, [1]);
    const player = w.state.soldiers.find((s) => !s.ai)!;
    run(w, 60 * 4, { S1: idle(Math.PI / 2) });
    const [a, hurt, b] = reds(w);
    expect(hurt!.ai!.rank).toBeDefined();
    // Behind both (further from the threat), but close enough to keep shooting with them.
    expect(distance(hurt!, player)).toBeGreaterThan(
      Math.min(distance(a!, player), distance(b!, player)),
    );
    const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    expect(distance(hurt!, mid)).toBeLessThan(meters(10));
  });

  it('with second rank off it falls back on its own, far from the group', () => {
    const w = squadWorld({ secondRank: false }, [1]);
    run(w, 60 * 4, { S1: idle(Math.PI / 2) });
    const [a, hurt, b] = reds(w);
    expect(hurt!.ai!.rank).toBeUndefined();
    const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    const on = squadWorld({}, [1]);
    run(on, 60 * 4, { S1: idle(Math.PI / 2) });
    const [a2, hurt2, b2] = reds(on);
    const mid2 = { x: (a2!.x + b2!.x) / 2, y: (a2!.y + b2!.y) / 2 };
    expect(distance(hurt!, mid)).toBeGreaterThan(distance(hurt2!, mid2));
  });

  it('badly hurt, it gets out and heals first', () => {
    const w = squadWorld({}, [1], 0.2);
    run(w, 60 * 2, { S1: idle(Math.PI / 2) });
    expect(reds(w)[1]!.ai!.rank).toBeUndefined();
  });

  const contact = (cfg: ArenaConfig) => {
    let sprint = 0;

    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = createArenaWorld(cfg, seed);
      for (let i = 0; i < 60 * 20; i++) {
        arenaStep(w);
        for (const s of w.state.soldiers) {
          if (!s.alive || s.team === 'enemy') continue;
          if (!s.sprinting) continue;
          // Getting out of danger (a grenade, a hot spot, falling back) is what sprints are for.
          if (s.ai!.behavior !== 'retreat' && s.ai!.behavior !== 'evade') sprint++;
        }
      }
    }
    return sprint;
  };

  it('soldiers walk up to a fight; sprinting is for getting out of danger', () => {
    const side = (walkApproach: boolean): ArenaConfig => ({
      left: {
        preset: 'normal',
        units: { rifleman: 4, shotgun: 2, smg: 2 },
        tacticsTuning: { walkApproach },
      },
      right: { preset: 'normal', units: { rifleman: 6 } },
      barriers: {},
    });
    const on = contact(side(true));
    const off = contact(side(false));
    expect(on).toBeLessThan(off * 0.6);
  }, 60_000);

  it('a squad eases off for a hurt squadmate falling behind', () => {
    // The hurt one (on the left) is the rear: the others wait for it on the way in.
    const advance = (squadPace: boolean) => {
      const w = squadWorld({ squadPace, secondRank: false }, [0]);
      // It slips away alive after a second, and they go after it (not after one they saw die, [D303]).
      const target = w.state.soldiers.find((s) => !s.ai)!;
      const full = target.hp;
      const [, b, c] = reds(w);
      const y0 = (b!.y + c!.y) / 2;
      let seen = false;
      for (let i = 0; i < 60 * 3; i++) {
        target.hp = full;
        if (i === 60) Object.assign(target, { x: 40, y: 40 });
        run(w, 1, { S1: idle(Math.PI / 2) });
        seen ||= !!b!.ai!.targetId;
      }
      return { gone: y0 - (b!.y + c!.y) / 2, seen };
    };
    const on = advance(true);
    const off = advance(false);
    expect(off.seen).toBe(true);
    expect(off.gone).toBeGreaterThan(meters(1));
    expect(on.gone).toBeLessThan(off.gone * 0.85);
  });
});

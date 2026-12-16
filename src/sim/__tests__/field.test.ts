/**
 * (2026-12, [D202]) The heat map: each team's danger and opportunity, written by the battle and
 * fading by a share per second. Walls stop a soldier's danger, bullets leave danger by their
 * damage, spotters tell the team, it is the same run after run, and wounded soldiers fall back.
 */
import { describe, expect, it } from 'vitest';
import { arenaStep, createArenaWorld, type ArenaConfig } from '../../gen/arena';
import { cellIndex, dangerAt, fieldOf, noteFoe, oppAt, stepField } from '../ai/field';
import type { BulletEntity } from '../combat/shots';
import { hashState } from '../core/hash';
import type { SquadDef } from '../world/map';
import { arena, soldierAt, world } from './helpers';

const squad: SquadDef = {
  id: 'red',
  members: [{ position: { x: 500, y: 800 } }],
  order: { kind: 'guard' },
};

const T = { ai: { tactics: { enabled: true } } };

describe('heat map ([D202])', () => {
  it('an enemy soldier makes danger where it could hit, none behind a wall', () => {
    const map = arena({ walls: [{ x: 380, y: 440, w: 240, h: 40 }], squads: [squad] });
    const w = world(map, T);
    soldierAt(w, { x: 500, y: 250 });
    stepField(w, []);
    const f = fieldOf(w, 'enemy')!;
    const behind = cellIndex(f, { x: 500, y: 600 });
    const open = cellIndex(f, { x: 220, y: 600 });
    expect(dangerAt(f, behind)).toBe(0);
    expect(dangerAt(f, open)).toBeGreaterThan(0);
    // Where it could be hit from: opportunity follows sight too.
    expect(oppAt(f, 1, open)).toBeGreaterThan(0);
    expect(oppAt(f, 1, behind)).toBe(0);
  });

  it('a trench takes danger off and adds opportunity (bullets pass overhead; brace on the rim)', () => {
    const trench = { id: 't', kind: 'trench' as const, rect: { x: 150, y: 550, w: 150, h: 100 } };
    const w = world(arena({ squads: [squad], concealment: [trench] }), T);
    soldierAt(w, { x: 500, y: 250 });
    stepField(w, []);
    const f = fieldOf(w, 'enemy')!;
    const inside = cellIndex(f, { x: 220, y: 600 });
    const open = cellIndex(f, { x: 780, y: 600 });
    expect(dangerAt(f, inside)).toBeLessThan(dangerAt(f, open));
    expect(oppAt(f, 1, inside)).toBeGreaterThan(oppAt(f, 1, open));
  });

  it('fades by a share each second', () => {
    const w = world(arena({ squads: [squad] }), T);
    soldierAt(w, { x: 500, y: 250 });
    stepField(w, []);
    const at = cellIndex(fieldOf(w, 'enemy')!, { x: 500, y: 400 });
    const now = dangerAt(fieldOf(w, 'enemy')!, at);
    w.state.tick += 60;
    const later = dangerAt(fieldOf(w, 'enemy')!, at);
    const fade = w.tuning.ai.tactics.field.dangerFade;
    expect(now).toBeGreaterThan(0);
    expect(later).toBeCloseTo(now * (1 - fade), 4);
  });

  it('a bullet in flight leaves danger by the damage it would do', () => {
    const shot = (damage: number): BulletEntity => ({
      id: `b${damage}`,
      shot: {
        by: 'S1',
        team: 'player',
        from: { x: 100, y: 700 },
        angle: 0,
        range: 520,
        damage,
        cause: 'rifle',
        speed: 2100,
      },
      x: 400,
      y: 700,
      travelled: 300,
    });
    const danger = (damage: number) => {
      const w = world(arena({ squads: [squad] }), T);
      w.state.tick = 1; // not a presence tick
      w.state.bullets = [shot(damage)];
      stepField(w, []);
      const f = fieldOf(w, 'enemy')!;
      return {
        on: dangerAt(f, cellIndex(f, { x: 390, y: 700 })),
        off: dangerAt(f, cellIndex(f, { x: 390, y: 900 })),
      };
    };
    const one = danger(25);
    expect(one.on).toBeGreaterThan(0);
    expect(one.off).toBe(0);
    expect(danger(50).on).toBeCloseTo(one.on * 2, 5);
  });

  it('a spotter tells its team: danger along the line to what it saw', () => {
    const w = world(arena({ squads: [squad] }), T);
    const red = w.state.soldiers.find((s) => s.ai)!;
    const id = soldierAt(w, { x: 500, y: 250 });
    noteFoe(
      w,
      red,
      w.state.soldiers.find((s) => s.id === id)!,
    );
    const shared = w.state.heat!.teams.enemy!.shared;
    const f = fieldOf(w, 'enemy')!;
    const mid = cellIndex(f, { x: 500, y: 520 });
    expect(shared.v[mid * 4]).toBeGreaterThan(0);
  });

  it('plays the same fight the same way', () => {
    const cfg: ArenaConfig = {
      left: { preset: 'normal', units: { rifleman: 6 } },
      right: { preset: 'normal', units: { rifleman: 6 }, tactics: false },
      barriers: { sandbags: 'both' },
    };
    const play = () => {
      const w = createArenaWorld(cfg, 7);
      for (let i = 0; i < 60 * 20; i++) arenaStep(w);
      return hashState({
        soldiers: w.state.soldiers.map((s) => [s.id, s.alive, s.hp, s.x, s.y, s.ai?.spot ?? null]),
        heat: w.state.heat,
      });
    };
    expect(play()).toBe(play());
  });

  it('wounded riflemen fall back to safe spots', () => {
    const cfg: ArenaConfig = {
      left: { preset: 'normal', units: { rifleman: 6 } },
      right: { preset: 'normal', units: { rifleman: 6 }, tactics: false },
      barriers: {},
    };
    let safe = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = createArenaWorld(cfg, seed);
      for (let i = 0; i < 60 * 40; i++) {
        arenaStep(w);
        for (const s of w.state.soldiers) {
          const sp = s.ai?.spot;
          if (s.alive && s.team !== 'enemy' && sp?.mode === 'safe') safe++;
        }
      }
    }
    expect(safe).toBeGreaterThan(0);
  });
});

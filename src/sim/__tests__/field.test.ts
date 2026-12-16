/**
 * (2026-12, [D202]) The heat map: each team's danger and opportunity, written by the battle and
 * fading by a share per second. Walls stop a soldier's danger, bullets leave danger by their
 * damage, spotters tell the team, it is the same run after run, and wounded soldiers fall back.
 */
import { describe, expect, it } from 'vitest';
import { arenaStep, createArenaWorld, type ArenaConfig } from '../../gen/arena';
import { DEFAULT_TUNING } from '../../content/tuning';
import { cellIndex, dangerAt, fieldOf, idleSpot, noteFoe, oppAt, stepField } from '../ai/field';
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

  it('a spotted heavy gun: danger down its lane, tapering; none for a rifleman', () => {
    const lane = (roleId: 'sniper' | 'rifleman', spotLine: number) => {
      const w = world(arena({ squads: [squad] }), {
        ai: { tactics: { enabled: true, field: { spotLine } } },
      });
      const red = w.state.soldiers.find((s) => s.ai)!;
      const id = soldierAt(w, { x: 150, y: 250 }, { roleId });
      const o = w.state.soldiers.find((s) => s.id === id)!;
      if (roleId === 'sniper') {
        o.settled = 'prone';
        o.arcCenter = 0; // pointing +x
      }
      noteFoe(w, red, o);
      const shared = w.state.heat!.teams.enemy!.shared;
      const f = fieldOf(w, 'enemy')!;
      const at = (x: number, y: number) => shared.v[cellIndex(f, { x, y }) * 4]!;
      return { near: at(350, 250), far: at(800, 250), off: at(150, 700) };
    };
    const on = lane('sniper', 0.2);
    const off = lane('sniper', 0);
    expect(on.near - off.near).toBeGreaterThan(0);
    expect(on.near - off.near).toBeGreaterThan(on.far - off.far);
    expect(on.off - off.off).toBeCloseTo(0, 6);
    const rifle = lane('rifleman', 0.2);
    expect(rifle.near).toBeCloseTo(lane('rifleman', 0).near, 6);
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

  it("a team's map is written by that team's own settings (difficulty, the arena's knobs)", () => {
    const heat = (crowdDanger: number) => {
      const base = DEFAULT_TUNING.ai.tactics.field;
      const rifle = base.auras.rifleman;
      const field = {
        ...base,
        auras: {
          ...base.auras,
          rifleman: { ...rifle, danger: { ...rifle.danger, inner: crowdDanger } },
        },
      };
      const cfg: ArenaConfig = {
        left: { preset: 'normal', units: { rifleman: 3 }, tacticsTuning: { field } },
        right: { preset: 'normal', units: { rifleman: 3 } },
        barriers: {},
      };
      const w = createArenaWorld(cfg, 3);
      for (let i = 0; i < 31; i++) arenaStep(w);
      return {
        player: hashState(w.state.heat!.teams.player),
        enemy: hashState(w.state.heat!.teams.enemy),
      };
    };
    const on = heat(0.6);
    const off = heat(0);
    expect(off.player).not.toBe(on.player);
    expect(off.enemy).toBe(on.enemy);
  });

  it('cover adds opportunity by how much it stops: sandbags more than a fence; some even with no enemy', () => {
    const opp = (material: 'sandbags' | 'fence', enemy: boolean) => {
      const cover = [{ id: 'c', rect: { x: 400, y: 600, w: 200, h: 24 }, material }];
      const w = world(arena({ squads: [squad], cover }), {
        ai: {
          tactics: { enabled: true, field: { opportunityPerCover: 0.15, coverDirectional: false } },
        },
      });
      if (enemy) soldierAt(w, { x: 500, y: 250 });
      stepField(w, []);
      const f = fieldOf(w, 'enemy')!;
      return oppAt(f, 1, cellIndex(f, { x: 500, y: 660 })); // the cell just behind the cover
    };
    expect(opp('sandbags', true)).toBeGreaterThan(opp('fence', true));
    expect(opp('sandbags', false)).toBeGreaterThan(0);
    expect(opp('sandbags', false)).toBeGreaterThan(opp('fence', false));
    const w = world(arena({ squads: [squad] }), T);
    stepField(w, []);
    const f = fieldOf(w, 'enemy')!;
    expect(oppAt(f, 1, cellIndex(f, { x: 500, y: 660 }))).toBe(0);
  });

  it('directional cover: only cover facing foes the team spotted lately counts', () => {
    // The bonus alone: with it at 0.15 less with it at 0 (the enemy's own presence cancels out).
    const bonus = (spotted: boolean, at: { x: number; y: number }) => {
      const read = (opportunityPerCover: number) => {
        const cover = [
          { id: 'c', rect: { x: 400, y: 600, w: 200, h: 24 }, material: 'sandbags' as const },
        ];
        const w = world(arena({ squads: [squad], cover }), {
          ai: { tactics: { enabled: true, field: { opportunityPerCover } } },
        });
        const me = soldierAt(w, { x: 500, y: 250 });
        stepField(w, []);
        const red = w.state.soldiers.find((s) => s.ai)!;
        if (spotted)
          noteFoe(
            w,
            red,
            w.state.soldiers.find((s) => s.id === me)!,
          );
        const f = fieldOf(w, 'enemy')!;
        return oppAt(f, 1, cellIndex(f, at));
      };
      return read(0.15) - read(0);
    };
    const behind = { x: 500, y: 660 }; // the cover between it and the foe
    const front = { x: 500, y: 540 }; // the cover at its back
    expect(bonus(true, behind)).toBeGreaterThan(0);
    expect(bonus(true, front)).toBeCloseTo(0, 6);
    expect(bonus(false, behind)).toBeCloseTo(0, 6); // no foe known: no direction
  });

  it('auras: danger and opportunity round a soldier for its own side, a gradient by role', () => {
    // Opportunity from 4 m (1) to 8 m (0.5); no danger.
    const opportunity = { innerMeters: 4, outerMeters: 8, inner: 1, outer: 0.5 };
    const danger = { innerMeters: 0, outerMeters: 1, inner: 0, outer: 0 };
    const w = world(arena({ squads: [squad] }), {
      ai: { tactics: { enabled: true, field: { auras: { rifleman: { opportunity, danger } } } } },
    });
    stepField(w, []);
    const red = w.state.soldiers.find((s) => s.ai)!;
    const f = fieldOf(w, 'enemy')!;
    const at = (m: number) => oppAt(f, 1, cellIndex(f, { x: red.x + m * 44, y: red.y }));
    expect(at(5)).toBeGreaterThan(at(7)); // fading from inner to outer
    expect(at(7)).toBeGreaterThan(0);
    expect(at(0)).toBe(0);
    expect(at(12)).toBe(0);
    expect(dangerAt(f, cellIndex(f, red))).toBe(0);
    // By default a foot soldier writes a little danger where it stands and no opportunity.
    const plain = world(arena({ squads: [squad] }), T);
    stepField(plain, []);
    const pf = fieldOf(plain, 'enemy')!;
    const pr = plain.state.soldiers.find((s) => s.ai)!;
    expect(oppAt(pf, 1, cellIndex(pf, { x: pr.x + 6 * 44, y: pr.y }))).toBe(0);
    expect(dangerAt(pf, cellIndex(pf, pr))).toBeGreaterThan(0);
  });

  it('cover takes danger off by how much it stops; hiding places add opportunity and take danger off', () => {
    const bush = { id: 'b', kind: 'bush' as const, rect: { x: 200, y: 200, w: 200, h: 200 } };
    const read = (field: object, at: { x: number; y: number }) => {
      const cover = [
        { id: 'c', rect: { x: 600, y: 600, w: 200, h: 24 }, material: 'sandbags' as const },
      ];
      const w = world(arena({ squads: [squad], cover, concealment: [bush] }), {
        ai: { tactics: { enabled: true, field: { coverDirectional: false, ...field } } },
      });
      stepField(w, []);
      // Some danger everywhere (as if under fire), so there's some to take off.
      const h = w.state.heat!;
      for (let i = 0; i < h.cols * h.rows; i++) {
        h.teams.enemy!.world.v[i * 4] = 4;
        h.teams.enemy!.world.t[i] = w.state.tick;
      }
      const f = fieldOf(w, 'enemy')!;
      const i = cellIndex(f, at);
      return { danger: dangerAt(f, i), opp: oppAt(f, 1, i) };
    };
    const byCover = { x: 700, y: 660 };
    const inBush = { x: 300, y: 300 };
    const none = { dangerPerCover: 0, opportunityPerCover: 0 };
    expect(read({ dangerPerCover: 0.5 }, byCover).danger).toBeLessThan(read(none, byCover).danger);
    const hid = { concealment: { bush: { opportunity: 0.5, danger: 0.5 } } };
    const bare = { concealment: { bush: { opportunity: 0, danger: 0 } } };
    expect(read(hid, inBush).danger).toBeLessThan(read(bare, inBush).danger);
    expect(read(hid, inBush).opp).toBeGreaterThan(read(bare, inBush).opp);
  });

  it('out of combat: the spot near a waypoint is behind cover facing the threat', () => {
    const cover = [
      { id: 'c', rect: { x: 400, y: 600, w: 200, h: 24 }, material: 'sandbags' as const },
    ];
    const w = world(arena({ squads: [squad], cover }), T);
    stepField(w, []);
    const red = w.state.soldiers.find((s) => s.ai)!;
    const north = { x: 500, y: 100 };
    const at = idleSpot(w, red, { x: 500, y: 612 }, north, false)!;
    expect(at.y).toBeGreaterThan(624); // south of the cover, the threat to the north
    const south = idleSpot(w, red, { x: 500, y: 612 }, { x: 500, y: 950 }, false)!;
    expect(south.y).toBeLessThan(600);
  });
});

describe('tuning distances', () => {
  it('the Tuning tab shows metres: tactics distances are stored in metres, not world units', () => {
    const tac = DEFAULT_TUNING.ai.tactics as unknown as Record<string, unknown>;
    const field = tac.field as Record<string, unknown>;
    const metres = (k: string) => k.endsWith('Meters') || k === 'hopRadius' || k === 'nestReach';
    for (const obj of [tac, field]) {
      for (const [k, v] of Object.entries(obj)) {
        if (metres(k) && typeof v === 'number') expect(v, k).toBeLessThan(100);
      }
    }
  });
});

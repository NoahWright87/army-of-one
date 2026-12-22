/**
 * (PHASE26, [D222]–[D226]) Fire: it adds up, dies down, spreads to what burns, feeds on objects,
 * hurts whoever stays in it, and is put out by rain, snow and tanks. Plus the Molotov, the
 * Flamethrower, blast embers, oil drums and firelight.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { FIRE_RANGE } from '../../content/maps/fire-range';
import { startAttempt } from '../attempt/attempt';
import { hashState } from '../core/hash';
import { secondsToTicks } from '../core/time';
import { throwGrenade } from '../entities/grenade';
import { playLife } from '../scenarios/lives';
import { getSoldier as findSoldier, getView, spawnSoldier, type World } from '../sim';
import { sideVisibility } from '../world/concealment';
import { addHeat, blastFire, cellAt, flammabilityAt, heatAt, pourFire } from '../world/fire';
import { fireScape } from '../world/fire-view';
import type { MapDef } from '../world/map';
import { castSight, seesGround, sightScene } from '../world/vision';
import { arena, idle, ofKind, run, soldierAt, walk, world } from './helpers';

const T = DEFAULT_TUNING;
const F = T.fire;
const HP = T.soldier.maxHp; // a rifleman's
const getSoldier = (w: World, id: string) => findSoldier(w, id)!;
const seconds = (n: number) => secondsToTicks(n);
const paint = (code: string): Partial<MapDef> => ({
  ground: { cellSize: 100, rows: Array.from({ length: 10 }, () => code.repeat(10)) },
});
const C = { x: 500, y: 500 };
const pool = { radius: 90, heat: 90, edgeShare: 0.5 };
const total = (w: World) =>
  Object.values(w.state.fire?.cells ?? {}).reduce((n, c) => n + c.heat, 0);
const cells = (w: World) => Object.keys(w.state.fire?.cells ?? {}).length;
/** Every cell that ever burnt while `n` ticks pass. */
function everBurnt(w: World, n: number): number {
  const seen = new Set<string>();
  for (let i = 0; i < n; i += 6) {
    run(w, 6);
    for (const k of Object.keys(w.state.fire?.cells ?? {})) seen.add(k);
  }
  return seen.size;
}

describe('heat', () => {
  it('adds up from several sources, to a maximum', () => {
    const w = world(arena());
    addHeat(w, C, 40);
    expect(heatAt(w, C)).toBe(40);
    addHeat(w, C, 40);
    expect(heatAt(w, C)).toBe(80);
    addHeat(w, C, 40);
    expect(heatAt(w, C)).toBe(F.maxHeat);
  });

  it('dies down, faster on road and concrete than on dry ground, and always goes out', () => {
    const left = (code: string) => {
      const w = world(arena(paint(code)));
      pourFire(w, C, pool);
      run(w, seconds(3));
      const l = total(w);
      run(w, seconds(40));
      expect(cells(w), code).toBe(0);
      return l;
    };
    const [road, concrete, sand, grass, dry] = ['R', 'C', 'S', 'G', 'H'].map(left);
    expect(road).toBeLessThan(grass! / 2);
    expect(concrete).toBeLessThan(grass! / 2);
    expect(sand).toBeLessThan(grass! / 2);
    expect(grass).toBeLessThan(dry!);
  });

  it('never burns on walls or water', () => {
    const w = world(arena({ water: [{ x: 400, y: 400, w: 200, h: 200 }] }));
    addHeat(w, C, 90);
    addHeat(w, { x: 5, y: 5 }, 90);
    expect(cells(w)).toBe(0);
    expect(flammabilityAt(w, C)).toBe(-1);
  });
});

describe('spreading', () => {
  it('reaches further the better the ground burns', () => {
    const reach = (code: string) => {
      const w = world(arena(paint(code)));
      pourFire(w, C, pool);
      const start = cells(w);
      return everBurnt(w, seconds(15)) - start;
    };
    const [road, grass, dry] = ['R', 'G', 'H'].map(reach);
    expect(road).toBeLessThanOrEqual(2);
    expect(grass).toBeGreaterThan(road!);
    expect(dry).toBeGreaterThan(grass!);
  });

  it('takes the heat it gives from the cell it came from: bare ground makes no new heat', () => {
    const w = world(arena(paint('H')));
    pourFire(w, C, pool);
    let before = total(w);
    let most = cells(w);
    for (let i = 0; i < seconds(10); i++) {
      run(w, 1);
      expect(total(w)).toBeLessThanOrEqual(before + 1e-6);
      before = total(w);
      most = Math.max(most, cells(w));
    }
    expect(most).toBeGreaterThan(20);
  });

  it('does not cross a wall', () => {
    const wall = { x: 520, y: 0, w: 12, h: 1000 }; // thinner than a cell
    const w = world(arena({ ...paint('H'), walls: [wall] }));
    pourFire(w, { x: 480, y: 500 }, pool);
    for (let i = 0; i < 20; i++) {
      run(w, 30);
      for (const k of Object.keys(w.state.fire!.cells)) {
        const cols = Math.ceil(1000 / F.cell);
        expect((Number(k) % cols) * F.cell).toBeLessThan(532);
      }
    }
  });
});

describe('objects', () => {
  const bush = { id: 'b', kind: 'bush' as const, rect: { x: 416, y: 416, w: 160, h: 160 } };

  it('a spark on a bush grows into a blaze, burns it away, and it hides nobody any more', () => {
    const w = world(arena({ concealment: [bush] }));
    const p = { x: 496, y: 496 };
    addHeat(w, p, 25);
    let peak = 0;
    for (let i = 0; i < 10; i++) {
      run(w, 30);
      peak = Math.max(peak, heatAt(w, p));
    }
    expect(peak).toBeGreaterThan(60);
    run(w, seconds(40));
    const burnt = w.state.fire!.burnt;
    expect(burnt).toContain(cellAt(w, p));
    expect(burnt.length).toBeGreaterThan(12);
    expect(cells(w)).toBe(0);
    const eye = { x: 200, y: 496 };
    const see = (fire: boolean) =>
      sideVisibility(eye, [], p, undefined, w.map.concealment, undefined, undefined, {
        map: w.map,
        tick: w.state.tick,
        ...(fire ? { fire: fireScape(getView(w).fire) } : {}),
      });
    expect(see(false)).toBeLessThan(0.6);
    expect(see(true)).toBeGreaterThan(see(false) + 0.3);
  });

  it('crates burn down; sandbags hold out much longer; a concrete barrier is untouched', () => {
    const hpAfter = (material: 'crate' | 'sandbags' | 'halfWall') => {
      const piece = { id: 'c', material, rect: { x: 480, y: 480, w: 44, h: 44 } };
      const w = world(arena({ ...paint('C'), cover: [piece] }));
      pourFire(w, C, { radius: 60, heat: 90, edgeShare: 0.6 });
      const evs = run(w, seconds(15));
      return ofKind(evs, 'coverDestroyed').length ? 0 : (w.state.coverHp?.c ?? Infinity);
    };
    expect(hpAfter('crate')).toBe(0);
    expect(hpAfter('sandbags')).toBeGreaterThan(0);
    expect(hpAfter('sandbags')).toBeLessThan(T.cover.materials.sandbags.hp);
    expect(hpAfter('halfWall')).toBe(Infinity);
  });

  it('an oil drum cooks off, hurts whoever is near and sets off the drum beside it', () => {
    const drum = (id: string, x: number) => ({
      id,
      material: 'drum' as const,
      rect: { x, y: 485, w: 30, h: 30 },
    });
    const w = world(arena({ ...paint('C'), cover: [drum('d1', 485), drum('d2', 545)] }));
    const near = soldierAt(w, { x: 500, y: 560 });
    pourFire(w, { x: 500, y: 490 }, { radius: 20, heat: 90, edgeShare: 0.5 });
    const evs = run(w, seconds(6), { [near]: idle() });
    const booms = ofKind(evs, 'drumExploded');
    expect(booms.map((b) => b.id)).toEqual(['d1', 'd2']);
    expect(booms[1]!.tick).toBeGreaterThan(booms[0]!.tick);
    expect(getSoldier(w, near).alive).toBe(false);
  });
});

describe('soldiers', () => {
  /** HP share lost crossing (or standing in) a pool. */
  const lost = (move: 'sprint' | 'stand', heat = 90) => {
    const w = world(arena());
    const id = soldierAt(w, { x: move === 'stand' ? 500 : 380, y: 500 });
    pourFire(w, C, { radius: 70, heat, edgeShare: 0.6 });
    const input = move === 'stand' ? idle() : { ...walk(1, 0), sprint: true };
    run(w, seconds(4), { [id]: input });
    const s = getSoldier(w, id);
    return { share: 1 - Math.max(0, s.hp) / HP, alive: s.alive, s };
  };

  it('sprinting through a small fire is fairly safe; standing in a blaze is deadly', () => {
    const run1 = lost('sprint', 40);
    expect(run1.alive).toBe(true);
    expect(run1.share).toBeGreaterThan(0);
    expect(run1.share).toBeLessThan(0.35);
    expect(lost('stand').alive).toBe(false);
  });

  it('catches fire, keeps burning a little after leaving it, then goes out', () => {
    const w = world(arena(paint('C')));
    const id = soldierAt(w, C);
    pourFire(w, C, { radius: 20, heat: 90, edgeShare: 1 });
    run(w, seconds(0.6), { [id]: idle() });
    const lit = getView(w).soldiers[0]!.burning!;
    expect(lit).toBeGreaterThan(0.2);
    w.state.fire!.cells = {};
    const hp = getSoldier(w, id).hp;
    run(w, seconds(4), { [id]: idle() });
    expect(getSoldier(w, id).hp).toBeLessThan(hp);
    expect(getSoldier(w, id).burning).toBeUndefined();
  });
});

describe('putting it out', () => {
  it('rain and snow put a fire out fast', () => {
    const left = (weather?: MapDef['weather']) => {
      const w = world(arena({ ...paint('H'), ...(weather ? { weather } : {}) }));
      pourFire(w, C, pool);
      run(w, seconds(1.2));
      return total(w);
    };
    const dry = left();
    expect(left({ kind: 'rain' } as MapDef['weather'])).toBeLessThan(dry * 0.3);
    expect(left({ kind: 'snow' } as MapDef['weather'])).toBeLessThan(dry * 0.6);
  });

  it('a tank stamps out what it rolls over; a gun truck does not', () => {
    const under = (roleId: 'tank' | 'truck') => {
      const w = world(arena(paint('H')));
      const id = soldierAt(w, C, { roleId });
      pourFire(w, C, pool);
      run(w, 12, { [id]: idle() });
      return heatAt(w, C);
    };
    expect(under('tank')).toBe(0);
    expect(under('truck')).toBeGreaterThan(30);
  });
});

describe('weapons', () => {
  it('a Molotov lights a small spot, and its fire flies outward from there', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'molotov' });
    const throwing = { [id]: { ...idle(), fire: true, aimDistance: 300 } };
    const evs = [];
    while (!ofKind(evs, 'molotovBroke').length && w.state.tick < 120) {
      evs.push(...run(w, 1, throwing));
    }
    const spot = cells(w);
    expect(spot).toBeLessThan(8);
    expect(w.state.fireGlobs).toHaveLength(T.molotov.globs);
    const quarters = new Set(w.state.fireGlobs!.map((g) => Math.floor((g.angle * 2) / Math.PI)));
    expect(quarters.size).toBeGreaterThan(2);
    // Nothing lights up on the way: the first ones have yet to land.
    run(w, 6);
    expect(cells(w)).toBeLessThanOrEqual(spot);
    run(w, seconds(T.molotov.globSeconds));
    expect(w.state.fireGlobs).toHaveLength(0);
    expect(ofKind(evs, 'molotovBroke')).toHaveLength(1);
    expect(ofKind(evs, 'grenadeExploded')).toHaveLength(0);
    expect(cells(w)).toBeGreaterThan(spot + 4);
  });

  it('a flamethrower burns whoever it reaches and leaves the ground alight', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'flamethrower' });
    const near = soldierAt(w, { x: 350, y: 500 });
    const fuelled = getSoldier(w, id).hp;
    const far = soldierAt(w, { x: 700, y: 500 });
    run(w, seconds(1.5), { [id]: { ...idle(), fire: true } });
    expect(getSoldier(w, near).hp).toBeLessThan(HP * 0.6);
    expect(getSoldier(w, near).burning).toBeGreaterThan(0.5);
    expect(getSoldier(w, far).hp).toBe(HP);
    expect(heatAt(w, { x: 350, y: 500 })).toBeGreaterThan(40);
    expect(getSoldier(w, id).hp).toBe(fuelled);
  });

  it('its fuel lands here and there along a thin line, and burns only where it lands', () => {
    const w = world(arena(paint('C')));
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'flamethrower' });
    const spray = { [id]: { ...idle(), fire: true } };
    const { range, shortestShare, halfAngle, flightSeconds } = T.flame;
    run(w, seconds(flightSeconds) - 2, spray);
    expect(w.state.fireGlobs!.length).toBeGreaterThan(4);
    expect(cells(w)).toBe(0); // still in the air
    run(w, seconds(1.5), spray);
    const cols = Math.ceil(1000 / F.cell);
    const at = Object.keys(w.state.fire!.cells).map((k) => ({
      x: ((Number(k) % cols) + 0.5) * F.cell - 200,
      y: (Math.floor(Number(k) / cols) + 0.5) * F.cell - 500,
    }));
    for (const p of at) {
      expect(p.x).toBeGreaterThan(range * shortestShare - F.cell);
      expect(p.x).toBeLessThan(range + F.cell);
      expect(Math.abs(p.y)).toBeLessThan(range * Math.sin(halfAngle) + F.cell * 1.5);
    }
    expect(Math.max(...at.map((p) => p.x)) - Math.min(...at.map((p) => p.x))).toBeGreaterThan(120);
  });

  it('its jet stops at a wall', () => {
    const w = world(arena({ walls: [{ x: 290, y: 0, w: 20, h: 1000 }] }));
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'flamethrower' });
    const behind = soldierAt(w, { x: 350, y: 500 });
    run(w, seconds(1), { [id]: { ...idle(), fire: true } });
    expect(getSoldier(w, behind).hp).toBe(HP);
    expect(heatAt(w, { x: 330, y: 500 })).toBe(0);
    expect(heatAt(w, { x: 280, y: 500 })).toBeGreaterThan(0); // at the foot of it
  });

  it('ordinary blasts leave a little fire, the fire weapons a lot', () => {
    const blast = world(arena());
    blastFire(blast, 'grenade', 'k', C, T.grenade.blastRadius);
    expect(total(blast)).toBeGreaterThan(0);
    const molotov = world(arena());
    const id = soldierAt(molotov, { x: 200, y: 500 }, { roleId: 'molotov' });
    run(molotov, seconds(1.6), { [id]: { ...idle(), fire: true, aimDistance: 300 } });
    expect(total(molotov)).toBeGreaterThan(total(blast) * 6);

    const thrown = world(arena());
    throwGrenade(thrown, 'S9', { x: 300, y: 500 }, 0, 200);
    run(thrown, seconds(T.grenade.fuseSeconds) + 1);
    expect(total(thrown)).toBeGreaterThan(0);
  });
});

describe('fog of war ([D219])', () => {
  it('sees past a bush once it has burnt away', () => {
    const bush = { id: 'b', kind: 'bush' as const, rect: { x: 416, y: 448, w: 96, h: 96 } };
    const w = world(arena({ concealment: [bush] }));
    const eye = { x: 300, y: 496, look: 0, range: 500 };
    const sees = () =>
      seesGround(castSight(sightScene(w.map, T, getView(w)), eye, 1), { x: 660, y: 496 });
    expect(sees()).toBe(false);
    pourFire(w, { x: 464, y: 496 }, pool);
    run(w, seconds(40));
    expect(cells(w)).toBe(0);
    expect(sees()).toBe(true);
  });
});

describe('light', () => {
  it('shows a soldier through fog', () => {
    const fog = { kind: 'fog', density: 1, banks: [{ x: 500, y: 500, radius: 400, vx: 0, vy: 0 }] };
    const map = arena({ weather: fog as unknown as MapDef['weather'] });
    const w = world(map);
    const eye = { x: 200, y: 500 };
    const see = () =>
      sideVisibility(eye, [], C, undefined, undefined, undefined, undefined, {
        map,
        tick: w.state.tick,
        fire: fireScape(getView(w).fire),
      });
    const dark = see();
    expect(dark).toBeLessThan(0.9);
    pourFire(w, { x: 540, y: 540 }, pool);
    expect(see()).toBeGreaterThan(dark + 0.1);
  });
});

describe('determinism', () => {
  it.each([
    ['molotov', 'grenadeThrown'],
    ['flamethrower', 'flameSprayed'],
  ] as const)('an echo of the %s does exactly what the life did', (roleId, kind) => {
    const tuning = { ...T, ai: { ...T.ai, enabled: false } };
    const setup = { map: FIRE_RANGE, tuning, from: { kind: 'start' } as const };
    const live = {
      mode: 'new',
      soldierId: 'S1',
      spawnPointId: 'fr-start',
      entryTick: 0,
      roleId,
    } as const;
    const life = playLife({
      map: FIRE_RANGE,
      tuning,
      records: [],
      attempt: 1,
      live,
      steps: [
        { kind: 'walkStraight', to: { x: 800, y: 1500 } },
        { kind: 'throw', at: { x: 700, y: 1330 }, holdTicks: 40 },
        { kind: 'wait', ticks: 120 },
      ],
    });
    const actions = life.liveSegment!.actions.filter(
      (a) => a.kind === 'shot' || a.kind === 'throw',
    );
    expect(actions.length).toBeGreaterThan(0);
    const replay = () => {
      const a = startAttempt({ ...setup, soldiers: life.records, attempt: 2, live: null });
      let n = 0;
      const fires: unknown[] = [];
      for (let i = 0; i < 700; i++) {
        n += a.step().events.filter((e) => e.kind === kind).length;
        if (i % 100 === 0) fires.push(structuredClone(a.world.state.fire));
      }
      return { n, h: hashState(fires) };
    };
    const one = replay();
    expect(one).toEqual(replay());
    expect(one.n).toBe(actions.length);
  });

  it('the AI fights with both, and the same fight plays out the same', () => {
    const fight = () => {
      const w = world(FIRE_RANGE);
      for (const [i, roleId] of (['molotov', 'flamethrower', 'rifleman'] as const).entries()) {
        spawnSoldier(w, 'fr-start', {
          position: { x: 700 + i * 60, y: 1100 },
          roleId,
          team: 'enemy',
        });
      }
      const target = spawnSoldier(w, 'fr-start', { position: { x: 760, y: 1250 } });
      run(w, seconds(12), { [target]: idle() });
      return hashState(w.state);
    };
    expect(fight()).toBe(fight());
  });
});

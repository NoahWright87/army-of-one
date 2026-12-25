import { describe, expect, it } from 'vitest';
import type { GroundKind } from '../../content/ground';
import type { RoleId } from '../../contracts/mission';
import { Tape, tapeFrame } from '../tape/tape';
import { getView } from '../sim';
import { footingOf, groundCost } from '../world/ground';
import { findPath } from '../world/nav';
import { arena, ofKind, run, soldierAt, walk, world } from './helpers';

function cross(surface: GroundKind, roleId: RoleId, sheltered = false) {
  const map = arena({
    ground: { cellSize: 1000, rows: [surface] },
    ...(sheltered ? { roofs: [{ x: 50, y: 400, w: 800, h: 200 }] } : {}),
  });
  const sim = world(map);
  const id = soldierAt(sim, { x: 100, y: 500 }, { roleId });
  expect(ofKind(run(sim, 10), 'groundTrack')).toEqual([]);
  const marks = ofKind(run(sim, 60, { [id]: walk(1, 0) }), 'groundTrack');
  return { sim, marks, distance: sim.state.soldiers[0]!.x - 100 };
}

describe('ground surfaces', () => {
  it('alternates boots off road and emits paired, sparse vehicle marks on paving', () => {
    const { marks: boots } = cross('M', 'rifleman');
    expect(boots.length).toBeGreaterThan(2);
    expect(boots.every((mark) => mark.style === 'boot' && mark.surface === 'M')).toBe(true);
    expect(boots[0]!.y - 500).toBeCloseTo(500 - boots[1]!.y);
    expect(cross('R', 'rifleman').marks).toEqual([]);

    const road = cross('R', 'truck').marks;
    const grass = cross('G', 'truck').marks;
    expect(road.length).toBeGreaterThanOrEqual(2);
    expect(road.length).toBeLessThan(grass.length / 2);
    expect(road[0]).toMatchObject({ tick: road[1]!.tick, x: road[1]!.x, style: 'tire' });
    expect(road[0]!.y).not.toBe(road[1]!.y);
    expect(cross('N', 'tank').marks[0]).toMatchObject({ style: 'tread', surface: 'N' });
  });

  it('boosts movement on roads and under roofs, with stronger vehicle penalties on soft ground', () => {
    const infantry = cross('G', 'rifleman').distance;
    const truck = cross('G', 'truck').distance;
    expect(cross('R', 'rifleman').distance).toBeGreaterThan(infantry);
    expect(cross('G', 'rifleman', true).distance).toBeGreaterThan(infantry);
    expect(cross('R', 'truck').distance).toBeGreaterThan(truck);
    for (const surface of ['M', 'N', 'O'] as const) {
      const infantryRatio = cross(surface, 'rifleman').distance / infantry;
      const truckRatio = cross(surface, 'truck').distance / truck;
      expect(infantryRatio).toBeLessThan(1);
      expect(truckRatio).toBeLessThan(infantryRatio);
    }
  });

  it('vehicles: road, then grass, then mud, then rocks; a tank minds soft ground less', () => {
    const at = (roleId: RoleId) =>
      (['R', 'G', 'M', 'O'] as const).map((k) => cross(k, roleId).distance);
    for (const role of ['truck', 'tank'] as const) {
      const d = at(role);
      expect([...d].sort((a, b) => b - a)).toEqual(d);
      expect(new Set(d).size).toBe(4);
    }
    const [road, , mud, rocks] = at('truck');
    expect(rocks!).toBeGreaterThan(0);
    expect(rocks! / road!).toBeLessThan(0.25);
    const tank = at('tank');
    expect(tank[2]! / tank[0]!).toBeGreaterThan(mud! / road!);
    expect(tank[3]! / tank[0]!).toBeGreaterThan(rocks! / road!);
    // A kit counts as what it is ([D239]).
    expect(cross('M', 'kit:tank/lightCannon/heavy').distance).toBeGreaterThan(0);
    expect(footingOf('kit:tank/lightCannon/light')).toBe('tracks');
    expect(footingOf('sidecar')).toBe('wheels');
    expect(footingOf('rifleman')).toBe('foot');
  });

  it('vehicles take the road round mud; a short stretch of it is still worth crossing', () => {
    // A 100-unit grid: a road loops over the top of a mud field.
    const rows = Array.from({ length: 10 }, (_, y) =>
      Array.from({ length: 10 }, (_, x) => (x === 1 || x === 8 || y === 2 ? 'R' : 'M')).join(''),
    );
    const w = world(arena({ ground: { cellSize: 100, rows } }));
    const from = { x: 150, y: 500 };
    const to = { x: 850, y: 500 };
    const top = (cost: ReturnType<typeof groundCost>) =>
      Math.min(...findPath(w, from, to, { vehicle: true, ...cost })!.map((p) => p.y));
    expect(top({ extra: () => 0, extraCap: 0, extraFixed: true })).toBe(500);
    expect(top(groundCost(w.map, 'wheels'))).toBeLessThan(310);
    // One strip of mud in the way: straight through.
    const strip = Array.from({ length: 10 }, () => 'GGGGMGGGGG');
    const s = world(arena({ ground: { cellSize: 100, rows: strip } }));
    const path = findPath(s, from, to, { vehicle: true, ...groundCost(s.map, 'wheels') })!;
    expect(path.every((p) => Math.abs(p.y - 500) < 40)).toBe(true);
    // Nothing to choose between: no cost at all, so paths are what they were.
    expect(
      groundCost(arena({ ground: { cellSize: 1000, rows: ['G'] } }), 'wheels'),
    ).toBeUndefined();
    expect(groundCost(arena(), 'wheels')).toBeUndefined();
  });

  it('removes marks from a superseded tape branch', () => {
    const { sim, marks } = cross('G', 'rifleman');
    const view = getView(sim);
    const tape = new Tape([tapeFrame(view, marks)]);
    expect(tape.groundEvents).toEqual(marks);
    tape.splice(view.tick, [tapeFrame(view, [])]);
    expect(tape.groundEvents).toEqual(marks.filter((mark) => mark.tick < view.tick));
    tape.truncateAfter(view.tick - 1);
    expect(tape.groundEvents).toEqual([]);
  });
});

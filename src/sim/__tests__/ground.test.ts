import { describe, expect, it } from 'vitest';
import type { GroundKind } from '../../content/ground';
import type { RoleId } from '../../contracts/mission';
import { Tape, tapeFrame } from '../tape/tape';
import { getView } from '../sim';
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

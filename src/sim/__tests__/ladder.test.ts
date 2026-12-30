import { describe, expect, it } from 'vitest';
import { hashState } from '../core/hash';
import { getSoldier } from '../sim';
import { currentSolids } from '../world/blockers';
import { recordedLadderStep } from '../world/ladder';
import { arena, run, soldierAt, walk, world } from './helpers';

const bottom = { x: 350, y: 500 };
const top = { x: 450, y: 500 };
const ladder = { id: 'fortress-ladder', bottom, top };
const wall = { x: 380, y: 300, w: 40, h: 400 };
const raisedGround = [{ x: 420, y: 300, w: 200, h: 400 }];

describe('ladders', () => {
  it('crosses a solid wall only after sustained movement into the ladder', () => {
    const scenario = () => {
      const w = world(arena({ walls: [wall], raisedGround, ladders: [ladder] }));
      const id = soldierAt(w, bottom);
      const s = getSoldier(w, id)!;
      const east = { [id]: walk(1, 0) };
      run(w, 20, east);
      const speed = (w.tuning.soldier.speed / 60) * w.tuning.concealment.trench.climbSpeed;
      expect(s.x).toBeCloseTo(bottom.x + 20 * speed, 2);
      const before = s.x;
      run(w, 1, east);
      expect(s.x - before).toBeCloseTo(speed, 2);
      expect(s.ladderClimb?.progress).toBeGreaterThan(0);
      run(w, 1);
      expect(s.x).toBeCloseTo(before + speed, 2);
      run(w, 1, { [id]: walk(-1, 0) });
      expect(s.x).toBeCloseTo(before, 2);
      run(w, 150, east);
      expect(s.x).toBeGreaterThanOrEqual(top.x);
      run(w, 230, { [id]: walk(-1, 0) });
      expect(s.x).toBeLessThanOrEqual(bottom.x);
      return hashState(w.state);
    };
    expect(scenario()).toBe(scenario());
  });

  describe('not lined up', () => {
    const start = (x: number, y: number) => {
      const w = world(arena({ walls: [wall], raisedGround, ladders: [ladder] }));
      return { w, id: soldierAt(w, { x, y }) };
    };
    const DIAGONAL = Math.SQRT1_2;

    it.each([-60, -30, 30, 60])('slides over to it when you walk at the wall %i off', (off) => {
      const { w, id } = start(330, 500 + off);
      run(w, 60 * 5, { [id]: walk(1, 0) });
      expect(getSoldier(w, id)!.x).toBeGreaterThanOrEqual(top.x);
      // And back down, just as far off.
      getSoldier(w, id)!.y += off;
      run(w, 60 * 6, { [id]: walk(-1, 0) });
      expect(getSoldier(w, id)!.x).toBeLessThanOrEqual(bottom.x);
    });

    it('climbs at full speed on a diagonal', () => {
      const climb = (x: number, y: number) => {
        const { w, id } = start(bottom.x, bottom.y);
        run(w, 30, { [id]: walk(x, y) });
        return getSoldier(w, id)!.x;
      };
      expect(climb(DIAGONAL, DIAGONAL)).toBeCloseTo(climb(1, 0), 0);
    });

    it('leaves you alone when you are far off, walking past or heading away', () => {
      const far = start(330, 640);
      run(far.w, 120, { [far.id]: walk(1, 0) });
      expect(getSoldier(far.w, far.id)!.y).toBeCloseTo(640, 0);
      const past = start(340, 420);
      run(past.w, 60, { [past.id]: walk(0, 1) });
      expect(getSoldier(past.w, past.id)!.x).toBeCloseTo(340, 0);
      const away = start(330, 550);
      run(away.w, 60, { [away.id]: walk(DIAGONAL, DIAGONAL) });
      expect(getSoldier(away.w, away.id)!.y).toBeGreaterThan(600);
    });

    it('never pulls you toward one that starts up on the other side of the wall', () => {
      const bridge = { id: 'bridge', bottom: { x: 440, y: 520 }, top: { x: 600, y: 520 } };
      const w = world(arena({ walls: [wall], raisedGround, ladders: [bridge] }));
      const id = soldierAt(w, { x: 368, y: 500 });
      run(w, 60, { [id]: walk(1, 0) });
      expect(getSoldier(w, id)!.y).toBeCloseTo(500, 0);
    });
  });

  it('replays gradual ladder steps inside the wall and checks collision at the landing', () => {
    const w = world(arena({ walls: [wall], raisedGround, ladders: [ladder] }));
    const solids = currentSolids(w);
    const radius = w.tuning.soldier.wallRadius;
    const walkPerTick = w.tuning.soldier.speed / 60;
    const previous = { x: 400, y: 500 };
    const target = { x: 400.5, y: 500 };
    const replay = (from: typeof bottom, to: typeof top, actual = from, blockers = solids) =>
      recordedLadderStep([ladder], from, to, actual, walkPerTick, radius, blockers, w.tuning);
    expect(replay(previous, target)?.climb?.id).toBe(ladder.id);
    expect(replay(previous, target, { ...previous, y: 510 })).toBeUndefined();
    expect(replay(bottom, top)).toBeUndefined();
    expect(replay({ ...top, x: top.x - 0.5 }, top)).toEqual({});
    expect(
      replay({ ...top, x: top.x - 0.5 }, top, { ...top, x: top.x - 0.5 }, [
        ...solids,
        { x: 440, y: 490, w: 20, h: 20 },
      ]),
    ).toBeUndefined();
  });
});

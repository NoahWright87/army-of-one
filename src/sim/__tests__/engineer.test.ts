/** (PHASE24) The Engineer's sandbags ([D183], [D189]) and hidden mines ([D183]). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { hashState } from '../core/hash';
import { secondsToTicks } from '../core/time';
import { playLife } from '../scenarios/lives';
import { getSoldier, getView } from '../sim';
import { standingCover } from '../world/cover';
import { currentSolids } from '../world/blockers';
import { arena, idle, ofKind, run, soldierAt, world } from './helpers';

const manual = (aim = 0, extra = {}) => ({ ...idle(aim), autoWeapon: false, ...extra });

describe('Engineer sandbags ([D183], [D189])', () => {
  it('Q swaps to sandbags; fire builds a wall in front that is cover and blocks movement', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 300, y: 500 }, { roleId: 'engineer' });
    run(w, 1, { [id]: manual(0, { swap: true }) });
    expect(getSoldier(w, id)!.building).toBe(true);
    run(w, secondsToTicks(T.stance.swapSeconds) + 2, { [id]: manual(0) });
    const ev = run(w, 1, { [id]: manual(0, { fire: true }) });
    const built = ofKind(ev, 'coverBuilt');
    expect(built).toHaveLength(1);
    expect(built[0]!.x).toBeGreaterThan(300); // in front, to the right
    const piece = w.state.built![0]!;
    expect(piece.rect.h).toBeGreaterThan(piece.rect.w); // across the aim
    expect(standingCover(w).some((c) => c.id === piece.id)).toBe(true);
    expect(currentSolids(w)).toContainEqual(piece.rect);
    expect(getView(w).builtCover?.map((b) => b.id)).toEqual([piece.id]);
    expect(getView(w, id).soldiers.find((s) => s.id === id)?.loadout?.weapon).toBe('sandbags');
  });

  it('recharges like a reload: holding fire builds again only after the cooldown', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 300, y: 500 }, { roleId: 'engineer' });
    run(w, 1, { [id]: manual(0, { swap: true }) });
    const cd = secondsToTicks(T.engineer.sandbagCooldownSeconds);
    // Turn round after the first wall so the second one has room.
    const swap = secondsToTicks(T.stance.swapSeconds) + 2;
    let ev = run(w, swap + 5, { [id]: manual(0, { fire: true }) });
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(1);
    ev = run(w, cd - 10, { [id]: manual(Math.PI, { fire: true }) });
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(0);
    ev = run(w, 20, { [id]: manual(Math.PI, { fire: true }) });
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(1);
  });

  it('does not build into a wall or another soldier (and spends no recharge)', () => {
    const w = world(arena({ walls: [{ x: 320, y: 400, w: 40, h: 200 }] }));
    const id = soldierAt(w, { x: 300, y: 500 }, { roleId: 'engineer' });
    soldierAt(w, { x: 300, y: 450 }, { roleId: 'rifleman' });
    run(w, 1, { [id]: manual(0, { swap: true }) });
    const swap = secondsToTicks(T.stance.swapSeconds) + 2;
    let ev = run(w, swap + 5, { [id]: manual(0, { fire: true }) });
    ev = [...ev, ...run(w, 5, { [id]: manual(-Math.PI / 2, { fire: true }) })];
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(0);
    ev = run(w, 1, { [id]: manual(Math.PI, { fire: true }) });
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(1);
  });

  it('auto weapon (AI, scripts) keeps the gun', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 300, y: 500 }, { roleId: 'engineer' });
    run(w, 5, { [id]: { ...idle(0), swap: true } });
    expect(getSoldier(w, id)!.building).toBeUndefined();
  });

  it('an echo builds the same wall (same world hash)', () => {
    const map = arena();
    const first = playLife({
      map,
      tuning: T,
      records: [],
      attempt: 1,
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0, roleId: 'engineer' },
      steps: [
        { kind: 'build', angle: 0 },
        { kind: 'wait', ticks: 30 },
      ],
    });
    const builds = first.records[0]!.segments[0]!.actions.filter((a) => a.kind === 'build');
    expect(builds).toHaveLength(1);
    const replay = playLife({
      map,
      tuning: T,
      records: first.records,
      attempt: 2,
      live: null,
      maxTick: first.attempt.tick,
    });
    const strip = (x: typeof replay.attempt.world) => ({
      built: x.state.built,
      soldiers: x.state.soldiers.map((s) => ({ x: s.x, y: s.y, hp: s.hp })),
    });
    expect(replay.attempt.world.state.built).toHaveLength(1);
    expect(hashState(strip(replay.attempt.world))).toBe(hashState(strip(first.attempt.world)));
  });
});

describe('hidden mines ([D183])', () => {
  const mined = () => arena({ mines: [{ id: 'mine-1', position: { x: 600, y: 500 } }] });

  it('a mine is hidden until one of ours is about to step on it', () => {
    const w = world(mined());
    const id = soldierAt(w, { x: 200, y: 500 });
    expect(getView(w).mines[0]!.hidden).toBe(true);
    getSoldier(w, id)!.x = 600 - T.mine.warnRadius + 2;
    expect(getView(w).mines[0]!.hidden).toBeUndefined();
    expect(T.mine.warnRadius).toBeGreaterThan(T.mine.triggerRadius);
  });

  it('an enemy close by does not reveal it; tuning can turn hiding off', () => {
    const w = world(mined());
    soldierAt(w, { x: 590, y: 500 }, { team: 'enemy' });
    expect(getView(w).mines[0]!.hidden).toBe(true);
    const open = world(mined(), { mine: { hidden: false } });
    expect(getView(open).mines[0]!.hidden).toBeUndefined();
  });

  it('an Engineer that sees it spots it for good; a wall in between stops that', () => {
    const w = world(mined());
    const eng = soldierAt(w, { x: 400, y: 500 }, { roleId: 'engineer' });
    run(w, 1);
    expect(w.state.mines[0]!.spotted).toBe(true);
    getSoldier(w, eng)!.alive = false;
    expect(getView(w).mines[0]!.hidden).toBeUndefined();

    const walled = world(arena({ ...mined(), walls: [{ x: 480, y: 300, w: 40, h: 400 }] }));
    soldierAt(walled, { x: 400, y: 500 }, { roleId: 'engineer' });
    run(walled, 1);
    expect(walled.state.mines[0]!.spotted).toBeUndefined();
  });

  it('an Engineer too far away, or a Rifleman, does not spot it', () => {
    const reach = T.ai.sightRange * T.engineer.mineSightRange;
    const w = world(arena({ mines: [{ id: 'mine-1', position: { x: 900, y: 500 } }] }));
    soldierAt(w, { x: 900 - reach - 20, y: 500 }, { roleId: 'engineer' });
    soldierAt(w, { x: 800, y: 500 }, { roleId: 'rifleman' });
    run(w, 1);
    expect(w.state.mines[0]!.spotted).toBeUndefined();
  });
});

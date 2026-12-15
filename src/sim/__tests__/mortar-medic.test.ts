/** (PHASE24) The Mortar ([D184], [D190]) and the Medic ([D185], [D191]). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { hashState } from '../core/hash';
import { secondsToTicks } from '../core/time';
import { playLife } from '../scenarios/lives';
import { getSoldier, getView } from '../sim';
import { arena, idle, ofKind, run, soldierAt, world } from './helpers';

const manual = (aim = 0, extra = {}) => ({
  ...idle(aim),
  autoStance: false,
  autoWeapon: false,
  ...extra,
});
const setUp = secondsToTicks(T.mortar.setupSeconds) + 2;

describe('Mortar ([D184], [D190])', () => {
  it('fires its pistol on the move; set up (Z), it lobs a shell over a wall', () => {
    const wall = { x: 400, y: 300, w: 30, h: 400 };
    const w = world(arena({ walls: [wall] }));
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'mortar' });
    const target = soldierAt(w, { x: 700, y: 500 }, { team: 'enemy' });
    let ev = run(w, 1, { [id]: manual(0, { fire: true }) });
    expect(ofKind(ev, 'shotFired')).toHaveLength(1); // the pistol
    run(w, 1, { [id]: manual(0, { stance: true }) });
    run(w, setUp, { [id]: manual(0) });
    expect(getSoldier(w, id)!.settled).toBe('deployed');
    expect(getView(w, id).soldiers.find((s) => s.id === id)?.loadout?.weapon).toBe('mortar');
    ev = run(w, 1, { [id]: manual(0, { fire: true, aimDistance: 500 }) });
    expect(ofKind(ev, 'grenadeThrown')[0]?.mortar).toBe(true);
    ev = run(w, 240, { [id]: manual(0) });
    const boom = ofKind(ev, 'grenadeExploded');
    expect(boom).toHaveLength(1);
    expect(boom[0]!.mortar).toBe(true);
    expect(boom[0]!.x).toBeGreaterThan(wall.x + wall.w); // cleared the wall
    expect(boom[0]!.radius).toBe(T.mortar.blastRadius);
    expect(getSoldier(w, target)!.hp).toBeLessThan(T.soldier.maxHp);
  });

  it('has a minimum range: aiming at its feet lands the shell at least minRange out', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'mortar' });
    run(w, 1, { [id]: manual(0, { stance: true }) });
    run(w, setUp, { [id]: manual(0) });
    const ev = run(w, 1, { [id]: manual(0, { fire: true, aimDistance: 10 }) });
    const d = ofKind(ev, 'grenadeThrown')[0]!.distance;
    expect(d).toBeGreaterThanOrEqual(T.mortar.minRange * (1 - T.mortar.distanceSpread));
  });

  it('moving packs it up again', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: 'mortar' });
    run(w, 1, { [id]: manual(0, { stance: true }) });
    run(w, setUp, { [id]: manual(0) });
    run(w, 2, { [id]: { ...manual(0), move: { x: 1, y: 0 } } });
    expect(getSoldier(w, id)!.settled).toBeUndefined();
  });

  it('an echo lobs the same shell (same world hash)', () => {
    const map = arena();
    const first = playLife({
      map,
      tuning: T,
      records: [],
      attempt: 1,
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0, roleId: 'mortar' },
      steps: [
        { kind: 'lob', at: { x: 600, y: 500 } },
        { kind: 'wait', ticks: 200 },
      ],
    });
    const throws = first.records[0]!.segments[0]!.actions.filter((a) => a.kind === 'throw');
    expect(throws).toHaveLength(1);
    expect(throws[0]).toMatchObject({ mortar: true });
    const replay = playLife({
      map,
      tuning: T,
      records: first.records,
      attempt: 2,
      live: null,
      maxTick: first.attempt.tick,
    });
    const strip = (x: typeof replay.attempt.world) => ({
      smoke: x.state.smoke,
      soldiers: x.state.soldiers.map((s) => ({ x: s.x, y: s.y, hp: s.hp })),
    });
    expect(replay.attempt.world.state.smoke?.length).toBeGreaterThan(0);
    expect(hashState(strip(replay.attempt.world))).toBe(hashState(strip(first.attempt.world)));
  });
});

describe('Medic ([D185], [D191])', () => {
  const hurt = (w: ReturnType<typeof world>, id: string, hp: number) => {
    const s = getSoldier(w, id)!;
    s.hp = hp;
    s.hurtTick = w.state.tick;
  };
  const after = secondsToTicks(T.soldier.regen.delaySeconds) + 60;

  it('soldiers near a Medic regen faster; far away, at the normal rate', () => {
    const w = world(arena());
    const medic = soldierAt(w, { x: 300, y: 500 }, { roleId: 'medic' });
    const near = soldierAt(w, { x: 330, y: 500 });
    const far = soldierAt(w, { x: 900, y: 500 });
    hurt(w, near, 50);
    hurt(w, far, 50);
    run(w, after);
    const gNear = getSoldier(w, near)!.hp - 50;
    const gFar = getSoldier(w, far)!.hp - 50;
    expect(gFar).toBeGreaterThan(0);
    expect(gNear).toBeGreaterThan(gFar * 2);
    expect(getView(w).soldiers.find((s) => s.id === near)?.healing).toBe(true);
    expect(getView(w).soldiers.find((s) => s.id === far)?.healing).toBeUndefined();
    expect(getSoldier(w, medic)!.alive).toBe(true);
  });

  it('heals itself in its aura; alone, a Medic far from others still gets the aura', () => {
    const w = world(arena());
    const medic = soldierAt(w, { x: 300, y: 500 }, { roleId: 'medic' });
    const rifle = soldierAt(w, { x: 900, y: 500 });
    hurt(w, medic, 50);
    hurt(w, rifle, 50);
    run(w, after);
    expect(getSoldier(w, medic)!.hp - 50).toBeGreaterThan(getSoldier(w, rifle)!.hp - 50);
  });

  it('an enemy Medic does not heal us', () => {
    const w = world(arena());
    soldierAt(w, { x: 300, y: 500 }, { roleId: 'medic', team: 'enemy' });
    const near = soldierAt(w, { x: 330, y: 500 });
    const far = soldierAt(w, { x: 900, y: 500 });
    hurt(w, near, 50);
    hurt(w, far, 50);
    run(w, after);
    expect(getSoldier(w, near)!.hp).toBeCloseTo(getSoldier(w, far)!.hp);
  });
});

/**
 * (2026-12, [D198]) A deployed Machine Gunner and a prone Sniper cover a fixed arc; aiming past
 * it turns the mount slowly, and it keeps firing meanwhile.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { getSoldier, getView } from '../sim';
import { arena, idle, ofKind, run, soldierAt, world } from './helpers';

const manual = (aim = 0, extra = {}) => ({
  ...idle(aim),
  autoStance: false,
  autoWeapon: false,
  ...extra,
});
const deg = (r: number) => (r * 180) / Math.PI;

function setUp(roleId: 'gunner' | 'sniper') {
  const w = world(arena());
  const id = soldierAt(w, { x: 300, y: 500 }, { roleId });
  run(w, 1, { [id]: manual(0, { stance: true }) });
  run(w, 240, { [id]: manual(0) });
  return { w, id };
}

describe('set-up gun arcs ([D198])', () => {
  it('a deployed MG fires anywhere in its arc at once', () => {
    const { w, id } = setUp('gunner');
    expect(getSoldier(w, id)!.settled).toBe('deployed');
    const inside = (T.stance.arc.degrees / 2 - 5) * (Math.PI / 180);
    run(w, 1, { [id]: manual(inside) });
    expect(getSoldier(w, id)!.facing).toBeCloseTo(inside, 2);
    expect(getSoldier(w, id)!.arcCenter).toBe(0);
  });

  it('past the edge the mount turns at its rate, and it keeps firing', () => {
    const { w, id } = setUp('gunner');
    const ev = run(w, 60, { [id]: manual(Math.PI / 2, { fire: true }) });
    const s = getSoldier(w, id)!;
    expect(deg(s.arcCenter!)).toBeCloseTo(T.stance.arc.mgTurnDegrees, 0);
    expect(deg(s.facing)).toBeCloseTo(T.stance.arc.mgTurnDegrees + T.stance.arc.degrees / 2, 0);
    expect(ofKind(ev, 'shotFired').length).toBeGreaterThan(0);
    expect(getView(w, id).soldiers.find((x) => x.id === id)?.arc).toBeDefined();
  });

  it('a prone Sniper turns faster; standing up frees the aim', () => {
    const { w, id } = setUp('sniper');
    expect(getSoldier(w, id)!.settled).toBe('prone');
    run(w, 60, { [id]: manual(2.6) });
    expect(deg(getSoldier(w, id)!.arcCenter!)).toBeCloseTo(T.stance.arc.proneTurnDegrees, 0);
    run(w, 1, { [id]: manual(Math.PI / 2, { stance: true }) });
    run(w, 1, { [id]: manual(Math.PI) });
    expect(getSoldier(w, id)!.arcCenter).toBeUndefined();
    expect(getSoldier(w, id)!.facing).toBeCloseTo(Math.PI, 2);
  });
});

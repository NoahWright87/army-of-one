/** (PHASE24) The SMG ([D178]), the Shotgunner's trigger ([D179]), throwing on the run ([D180]). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { getSoldier } from '../sim';
import { arena, idle, ofKind, run, soldierAt, walk, world } from './helpers';

const fireAt = (aim = 0) => ({ ...idle(aim), fire: true });
const sprintFiring = () => ({ ...walk(1, 0), sprint: true, fire: true });

describe('PHASE24 roles', () => {
  it('the SMG fires faster than the rifle, with less reach', () => {
    const shots = (roleId: 'rifleman' | 'smg') => {
      const w = world(arena());
      const id = soldierAt(w, { x: 100, y: 200 }, { roleId });
      return ofKind(run(w, 120, { [id]: fireAt() }), 'shotFired').length;
    };
    expect(shots('smg')).toBeGreaterThan(shots('rifleman') * 2);
    expect(T.smg.range).toBeLessThan(T.rifle.range);
  });

  it("a Shotgunner's trigger ends its sprint and fires that tick; a Rifleman can't", () => {
    const w = world(arena());
    const sg = soldierAt(w, { x: 100, y: 200 }, { roleId: 'shotgun' });
    const rf = soldierAt(w, { x: 100, y: 400 }, { roleId: 'rifleman' });
    const events = run(w, 30, { [sg]: sprintFiring(), [rf]: sprintFiring() });
    const by = (id: string) => ofKind(events, 'shotFired').filter((e) => e.by === id);
    expect(by(sg).length).toBeGreaterThan(0);
    expect(getSoldier(w, sg)!.sprinting).toBe(false);
    expect(by(rf)).toHaveLength(0);
    expect(getSoldier(w, rf)!.sprinting).toBe(true);
  });

  it('a Grenadier throws on the run', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 100, y: 200 }, { roleId: 'grenadier' });
    const events = run(w, 30, { [id]: sprintFiring() });
    expect(getSoldier(w, id)!.sprinting).toBe(true);
    expect(ofKind(events, 'grenadeThrown').length).toBeGreaterThan(0);
  });
});

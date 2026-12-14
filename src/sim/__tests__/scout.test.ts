/** (PHASE24) Concealment piercing ([D188]) and the Scout's team reveal ([D182]). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { getSoldier } from '../sim';
import { perceivedVisibility, pierced } from '../world/concealment';
import type { ConcealmentArea } from '../world/map';
import { arena, soldierAt, world } from './helpers';

const bush: ConcealmentArea = { id: 'b', kind: 'bush', rect: { x: 560, y: 440, w: 120, h: 120 } };

describe('concealment piercing ([D188])', () => {
  it('cuts what concealment hides by the role’s share', () => {
    expect(pierced(0.3, 0)).toBe(0.3);
    expect(pierced(0.3, 0.5)).toBeCloseTo(0.65); // hides 0.35 instead of 0.7
    expect(pierced(1.2, 0.5)).toBe(1.2); // nothing hidden, nothing to pierce
  });

  it('a Sniper sees a bushed target a bit better than a Rifleman, a Scout much better', () => {
    const w = world(arena({ concealment: [bush] }));
    const target = getSoldier(w, soldierAt(w, { x: 620, y: 500 }, { team: 'enemy' }))!;
    const seen = (roleId: 'rifleman' | 'sniper' | 'scout') =>
      perceivedVisibility(w, getSoldier(w, soldierAt(w, { x: 200, y: 500 }, { roleId }))!, target);
    const hidden = 1 - seen('rifleman');
    expect(hidden).toBeGreaterThan(0.3);
    expect(1 - seen('sniper')).toBeCloseTo(hidden * (1 - T.concealment.pierce.sniper!));
    expect(1 - seen('scout')).toBeCloseTo(hidden * (1 - T.concealment.pierce.scout!));
  });
});

describe('the Scout reveals for its team ([D182])', () => {
  it('a Rifleman sees what a nearby Scout on its side sees; an enemy Scout doesn’t help', () => {
    const w = world(arena({ concealment: [bush] }));
    const target = getSoldier(w, soldierAt(w, { x: 620, y: 500 }, { team: 'enemy' }))!;
    const rifle = getSoldier(w, soldierAt(w, { x: 200, y: 300 }))!;
    const alone = perceivedVisibility(w, rifle, target);
    soldierAt(w, { x: 900, y: 500 }, { roleId: 'scout', team: 'enemy' });
    w.state.tick++; // a new tick: the side's Scouts are looked up again
    expect(perceivedVisibility(w, rifle, target)).toBe(alone);
    const scout = getSoldier(w, soldierAt(w, { x: 300, y: 500 }, { roleId: 'scout' }))!;
    w.state.tick++;
    expect(perceivedVisibility(w, rifle, target)).toBeCloseTo(
      perceivedVisibility(w, scout, target),
    );
    expect(perceivedVisibility(w, rifle, target)).toBeGreaterThan(alone);
  });
});

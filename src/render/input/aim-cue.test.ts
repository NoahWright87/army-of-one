/** ([D310]) The red reticle says what the shot would do; its grip slows and follows, never jumps. */
import { describe, expect, it } from 'vitest';
import { AIM_GRIP } from '../../content/aim-assist';
import { DEFAULT_TUNING } from '../../content/tuning';
import { headOf } from '../../sim/entities/head';
import type { SoldierView, WorldView } from '../../sim/view';
import type { MapDef } from '../../sim/world/map';
import { aimCue, aimMarks, gripAim, gripScope, headshotChance, type AimMark } from './aim-cue';

const tuning = DEFAULT_TUNING;
const me = {
  ...{ id: 'S1', x: 0, y: 0, role: 'live', alive: true, gun: 'sniper', facing: 0 },
  ...{ aimSpread: 0.005, maxDamageRange: 900 },
} as unknown as SoldierView;
const foe = (x: number, y: number, more: object = {}) =>
  ({ id: 'E1', x, y, facing: 0, role: 'enemy', alive: true, ...more }) as unknown as SoldierView;
const view = (tick: number, ...soldiers: SoldierView[]) =>
  ({ tick, soldiers: [me, ...soldiers], gates: [] }) as unknown as WorldView;
const map = (walls: object[] = []) => ({ walls }) as unknown as MapDef;
const marks = (v: WorldView, prev: WorldView | null = null, m = map(), seen = true) =>
  aimMarks({ view: v, prev, map: m, tuning, inSight: () => seen }, me);

describe('the red reticle', () => {
  // Facing the same way as `me`: he's drawn a little to the left, to have his gun on the line.
  const head = headOf(tuning, foe(600, 0))!;
  const at = (off: number, shooter = me) =>
    aimCue(marks(view(1, foe(600, 0))), shooter, Math.atan2(off, 600), tuning);

  it('body, head, or nobody', () => {
    expect(head.y).toBeLessThan(-5);
    expect(at(head.y)).toEqual({ id: 'E1', headshot: true });
    expect(at(head.y + 9)).toEqual({ id: 'E1', headshot: false });
    expect(at(head.y - 9)).toEqual({ id: 'E1', headshot: false });
    expect(at(head.y + 14)).toBeNull();
    expect(at(head.y - 14)).toBeNull();
  });

  it('is not bright while the gun is too shaky to land one', () => {
    expect(at(head.y, { ...me, aimSpread: 0.05 })?.headshot).toBe(false);
    expect(headshotChance(0, 10, 5)).toBeCloseTo(0.5);
    expect(headshotChance(20, 10, 5)).toBe(0);
  });

  it('not through walls, out of range, or for someone unseen', () => {
    const wall = map([{ x: 300, y: -50, w: 20, h: 100 }]);
    expect(marks(view(1, foe(600, 0)), null, wall)).toEqual([]);
    expect(marks(view(1, foe(2000, 0)))).toEqual([]);
    expect(marks(view(1, foe(600, 0)), null, map(), false)).toEqual([]);
  });

  it('a runner must be led: red ahead of them, where the bullet meets them', () => {
    const [m] = marks(view(2, foe(800, 6)), view(1, foe(800, 0)));
    expect(m!.y).toBeGreaterThan(30);
    expect(aimCue([m!], me, Math.atan2(6, 800), tuning)).toBeNull();
    expect(
      aimCue([m!], me, Math.atan2(m!.y + m!.head!.y, m!.x + m!.head!.x), tuning)?.headshot,
    ).toBe(true);
  });
});

describe('the grip', () => {
  const mark: AimMark = {
    ...{ id: 'E1', x: 600, y: 0, now: { x: 600, y: 0 }, velocity: { x: 0, y: 2 } },
    ...{ body: { x: 0, y: 0, radius: 11 }, head: { x: 0, y: 0, radius: 6 } },
  };
  const edge = AIM_GRIP.reach / 600;

  it('slows the aim over them, in order, and lets go without a jump', () => {
    let last = -Infinity;
    for (let a = -edge * 1.5; a <= edge * 1.5; a += edge / 50) {
      const out = gripAim(a, me, [mark]);
      expect(out).toBeGreaterThan(last);
      expect(Math.abs(out)).toBeLessThanOrEqual(Math.abs(a) + 1e-12);
      last = out;
    }
    expect(gripAim(edge * 0.999, me, [mark])).toBeCloseTo(edge * 0.999, 4);
    expect(gripAim(0.01, me, [mark])).toBeLessThan(0.008);
    expect(gripAim(edge * 2, me, [mark])).toBe(edge * 2);
  });

  it('goes along with them, but not all the way', () => {
    const moved = { ...mark, y: 10 };
    const by = gripAim(0, me, [moved]) * 600;
    expect(by).toBeGreaterThan(1);
    expect(by).toBeLessThan(10);
  });

  it('in the scope: finer, and drifting along; nothing away from them', () => {
    const grip = gripScope({ x: 610, y: 0 }, [mark])!;
    expect(grip.gain).toBeLessThan(1);
    expect(grip.drift.y).toBeCloseTo(2 * AIM_GRIP.follow);
    expect(gripScope({ x: 700, y: 0 }, [mark])).toBeNull();
  });
});

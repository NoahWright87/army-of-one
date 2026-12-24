import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PackIndex } from '../../content/soldier-pack';
import type { SoldierView } from '../../sim/view';
import { bleed, flight, lumpsOf, messRadius, place, type PieceJoints } from './dismember';

const { sheets } = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;
const joints = Object.fromEntries(
  Object.entries(sheets.pieces_medium!.joints!).map(([set, at]) => [set.replace('piece.', ''), at]),
) as PieceJoints;
const blown = (id: string, havoc: number, force = 150) =>
  ({ id, blastRemains: { tick: 100, direction: 0, force, havoc } }) as SoldierView;
const many = Array.from({ length: 300 }, (_, i) => `s${i}`);
const mean = (of: (id: string) => number): number =>
  many.reduce((sum, id) => sum + of(id), 0) / many.length;
const HOME = { x: 0, y: 0 };
const ALL = 12;

describe('what a blast leaves', () => {
  it('keeps every piece once, in one lump when the blast was weak', () => {
    for (const havoc of [0.05, 0.4, 0.7, 1])
      for (const id of many) {
        const pieces = lumpsOf(blown(id, havoc)).flatMap((l) => l.pieces);
        expect(new Set(pieces).size).toBe(ALL);
        expect(pieces).toHaveLength(ALL);
      }
    for (const id of many) expect(lumpsOf(blown(id, 0.1))).toHaveLength(1);
  });

  it('comes apart more the worse it was, down to about half of him', () => {
    const lumps = (havoc: number) => mean((id) => lumpsOf(blown(id, havoc)).length);
    expect(lumps(0.35)).toBeGreaterThan(1.9);
    expect(lumps(0.35)).toBeLessThan(5);
    expect(lumps(0.65)).toBeGreaterThan(lumps(0.35) + 1.5);
    expect(lumps(1)).toBeGreaterThan(lumps(0.65) + 1.5);
    const seen = (havoc: number) =>
      mean((id) =>
        lumpsOf(blown(id, havoc))
          .filter((l) => !l.gone)
          .reduce((n, l) => n + l.pieces.length, 0),
      ) / ALL;
    expect(seen(0.1)).toBe(1);
    expect(seen(0.4)).toBeGreaterThan(0.85);
    expect(seen(1)).toBeGreaterThan(0.35);
    expect(seen(1)).toBeLessThan(0.65);
    expect(messRadius(blown('a', 0.1))).toBe(0);
  });

  it('leaves an arm or leg hanging together now and then', () => {
    const limbs = many.flatMap((id) => lumpsOf(blown(id, 0.5))).map((l) => l.pieces.join());
    for (const whole of ['upperArm_l,foreArm_l', 'thigh_r,shin_r']) expect(limbs).toContain(whole);
  });

  it('holds on at the joints while it flops, and lies still once down', () => {
    const s = blown('a', 0.1);
    const lump = lumpsOf(s)[0]!;
    const angles = new Set<number>();
    for (const tick of [100, 108, 116, 124]) {
      const at = flight(s, HOME, lump, tick);
      const { pieces, wounds } = place(s, lump, at, tick, joints);
      expect(wounds).toEqual([]);
      const end = (piece: string, joint: string) => {
        const p = pieces.find((o) => o.piece === piece)!;
        const [x, y] = joints[piece]![joint]!;
        const [cos, sin] = [Math.cos(p.turn), Math.sin(p.turn)].map((v) => v * p.size * 0.44);
        return [p.x + x * cos! - y * sin!, p.y + x * sin! + y * cos!];
      };
      for (const [a, b, joint] of [
        ['chest', 'upperArm_l', 'upperarm_l'],
        ['thigh_r', 'shin_r', 'calf_r'],
      ] as const) {
        const [p, q] = [end(a, joint), end(b, joint)];
        expect(Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!)).toBeLessThan(0.01);
      }
      const turn = (id: string) => pieces.find((p) => p.piece === id)!.turn;
      angles.add(Math.round((turn('upperArm_l') - turn('chest')) * 50));
    }
    expect(angles.size).toBeGreaterThan(2);
    const rest = (tick: number) => place(s, lump, flight(s, HOME, lump, tick), tick, joints);
    expect(rest(400)).toEqual(rest(4000));
  });

  it('throws limbs far, farther with more force, and bleeds only while they fly', () => {
    const far = (force: number) =>
      mean((id) => {
        const s = blown(id, 0.8, force);
        const at = flight(s, HOME, lumpsOf(s).at(-1)!, 900);
        return Math.hypot(at.x, at.y);
      });
    expect(far(100)).toBeGreaterThan(130);
    expect(far(300)).toBeGreaterThan(far(100) + 80);
    const s = blown('b', 1);
    for (const lump of lumpsOf(s)) {
      const gore = (tick: number) => bleed(s, HOME, lump, flight(s, HOME, lump, tick), tick);
      expect(gore(110).falling.length).toBeGreaterThan(0);
      expect(gore(900).falling).toEqual([]);
      expect(gore(900).pools.length).toBeGreaterThan(0);
      expect(gore(900)).toEqual(gore(9000));
    }
  });

  it('still reads recordings from before it was measured', () => {
    const old = (severity: 1 | 2 | 3) =>
      ({ id: 'a', blastRemains: { tick: 1, direction: 0, severity } }) as SoldierView;
    expect(lumpsOf(old(1))).toHaveLength(1);
    expect(lumpsOf(old(3)).length).toBeGreaterThan(3);
  });
});

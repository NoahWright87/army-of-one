import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { armsSets, armsSheet, packArms, type PackIndex } from '../../content/soldier-pack';
import { VEHICLES } from '../../content/loadouts';
import { gunSet, vehicleSheet } from '../../content/vehicle-pack';
import { along, barrelOf, behindBarrel, shotSeen } from './barrel';

const { sheets } = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;

describe('barrels', () => {
  it('has the muzzle of every gun, standing, prone and on vehicles', () => {
    for (const { armor, gun } of packArms()) {
      const { muzzles, sets } = sheets[armsSheet(armor, gun)]!;
      for (const move of ['stand', 'fire', 'prone', 'proneFire'] as const) {
        if (!armsSets(gun).includes(move)) continue;
        const set = `weapon.${move}`;
        expect(muzzles![set], `${armor} ${gun} ${move}`).toHaveLength(sets[set]!.length);
        for (const [ahead] of muzzles![set]!) expect(ahead).toBeGreaterThan(30);
      }
    }
    for (const { id, weapons } of VEHICLES)
      for (const w of weapons)
        expect(sheets[vehicleSheet(id)]!.muzzles![gunSet(w)]![0]![0]).toBeGreaterThan(50);
  });

  it('puts the barrel on the aim line, whichever way he faces', () => {
    const barrel = barrelOf({ muzzles: { stand: [[60, 17]], prone: [[90, 9]] } });
    expect(barrel.ahead).toBeCloseTo(26.4);
    for (const facing of [0, 1, 2.5, -2]) {
      const him = behindBarrel({ x: 50, y: 80 }, facing, barrel);
      const muzzle = {
        x: him.x + barrel.ahead * Math.cos(facing) - barrel.right * Math.sin(facing),
        y: him.y + barrel.ahead * Math.sin(facing) + barrel.right * Math.cos(facing),
      };
      const line = along({ x: 50, y: 80 }, facing, barrel.ahead);
      expect(Math.hypot(muzzle.x - line.x, muzzle.y - line.y)).toBeLessThan(1e-9);
    }
  });

  it('shows a shot from the muzzle on, and soon exactly where it is', () => {
    const shot = { from: { x: 0, y: 0 }, muzzle: { x: 30, y: 10 } };
    const reach = Math.hypot(30, 10);
    expect(shotSeen(shot, { x: 20, y: 0 }, 0)).toBeNull();
    const first = shotSeen(shot, { x: reach, y: 0 }, 0)!;
    expect(first.x).toBeCloseTo(30);
    expect(first.y).toBeCloseTo(10);
    expect(shotSeen(shot, { x: 300, y: 0 }, 0)).toEqual({ x: 300, y: 0 });
  });
});

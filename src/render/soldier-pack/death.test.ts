import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOADOUT_ARMORS } from '../../content/soldier-gear';
import { FALLS, FALL_FRAMES, type FallWay } from '../../content/soldier-deaths';
import type { PackIndex } from '../../content/soldier-pack';
import type { SoldierView } from '../../sim/view';
import { fallPictures, gunPictures, piecePictures } from './atlas';
import { droppedGun, fallOf, fallProgress } from './death';

const dead = (id: string, push: number, more: Partial<SoldierView> = {}) =>
  ({
    id,
    x: 100,
    y: 100,
    facing: 1,
    deathDirection: 1 + push,
    deathTick: 50,
    ...more,
  }) as SoldierView;
const many = Array.from({ length: 200 }, (_, i) => `s${i}`);

describe('ways to die', () => {
  it('has every picture in the files', () => {
    const { sheets } = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;
    for (const armor of LOADOUT_ARMORS)
      for (const layers of Object.values({
        ...fallPictures(armor),
        ...piecePictures(armor),
        ...gunPictures(),
      }))
        for (const { sheet, set } of layers ?? []) {
          expect(existsSync(`assets/soldiers/${sheet}.png`)).toBe(true);
          const frames = set.startsWith('fall.') ? FALL_FRAMES : 1;
          expect(sheets[sheet]?.sets[set], `${sheet} ${set}`).toHaveLength(frames);
        }
  });

  it('falls the way the shot pushes him, not always the same way, and mirrored to the left', () => {
    const ways = (push: number) =>
      new Set(many.map((id) => FALLS[fallOf(dead(id, push)).fall].way as FallWay));
    expect(ways(0)).toEqual(new Set(['ahead']));
    expect(ways(Math.PI)).toEqual(new Set(['back', 'ahead', 'side'])); // some crumple or spin
    expect(ways(Math.PI / 2)).toContain('side');
    for (const push of [0, Math.PI])
      expect(new Set(many.map((id) => fallOf(dead(id, push)).fall)).size).toBeGreaterThan(2);
    expect(fallOf(dead('a', Math.PI / 2)).flip).toBe(false);
    expect(fallOf(dead('a', -Math.PI / 2)).flip).toBe(true);
    expect(fallOf(dead('a', 0))).toEqual(fallOf(dead('a', 0)));
  });

  it('plays once, and backwards with time', () => {
    const s = dead('a', 0);
    expect([40, 50, 72.5, 95, 900].map((t) => fallProgress(s, t))).toEqual([0, 0, 0.5, 1, 1]);
    expect(droppedGun(s, 900)).toEqual(droppedGun(s, 5000));
  });
});

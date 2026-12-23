import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PACK_FPS,
  WEAR_SETS,
  armsSets,
  armsSheet,
  packLooks,
  soldierLook,
  wearSheet,
  type PackIndex,
} from '../../content/soldier-pack';
import { CLASSES, SIDEARMS, kitId, legalLoadout } from '../../content/loadouts';
import { ROLES } from '../../content/roles';
import { encodeSheet, type RawFrame } from './encode';
import { SoldierMotion, type Moment } from './motion';

const index = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;

describe('the baked files', () => {
  it('have every picture of every look the game can ask for', () => {
    for (const look of packLooks()) {
      const arms = index.sheets[armsSheet(look)]!;
      const wear = index.sheets[wearSheet(look.armor)]!;
      for (const move of armsSets(look.gun))
        expect(arms.sets[`weapon.${move}`]?.length, `${armsSheet(look)} ${move}`).toBeTruthy();
      for (const [layer, moves] of Object.entries(WEAR_SETS))
        for (const move of moves) expect(wear.sets[`${layer}.${move}`]?.length).toBeTruthy();
    }
    for (const id of Object.keys(index.sheets))
      expect(existsSync(`assets/soldiers/${id}.png`)).toBe(true);
  });

  it('cover every legal loadout and every role', () => {
    const baked = new Set(packLooks().map(armsSheet));
    const missing: string[] = [];
    for (const c of CLASSES)
      for (const weapon of c.weapons)
        for (const armor of c.armor) {
          const loadout = { classId: c.id, weapon, sidearm: SIDEARMS[0]!.id, armor, gear: [] };
          const look = soldierLook(kitId(legalLoadout(loadout)));
          if (!look) missing.push(weapon);
          else expect(baked).toContain(armsSheet(look));
        }
    expect([...new Set(missing)]).toEqual(['mortar']);
    for (const { id } of ROLES) {
      const look = soldierLook(id);
      if (look) expect(baked).toContain(armsSheet(look));
    }
  });

  it('come out even when frames are skipped', () => {
    for (const every of [2, PACK_FPS / 8])
      for (const { sets } of Object.values(index.sheets))
        for (const [name, frames] of Object.entries(sets)) {
          const loops = /walk|jog|sprint/.test(name);
          if (frames.length > 1) expect((frames.length - (loops ? 0 : 1)) % every, name).toBe(0);
        }
  });
});

it('packs frames into numbered colors, and equal frames once', () => {
  const frame = (set: string, color: number[], mask: number[]): RawFrame => ({
    set,
    x: -2,
    y: -1,
    w: 2,
    h: 1,
    bare: Uint8Array.from([...color, 0, 0, 0, 0]),
    mask: Uint8Array.from([...mask, 0, 0, 0, 0]),
  });
  const { info, pixels } = encodeSheet(
    [
      frame('body.stand', [100, 100, 100, 255], [255, 0, 0, 255]),
      frame('body.walk', [100, 100, 100, 255], [0, 255, 0, 255]),
      frame('body.jog', [100, 100, 100, 255], [255, 0, 0, 255]),
    ],
    32,
  );
  expect(info.frames).toHaveLength(2);
  expect(info.sets['body.jog']).toEqual(info.sets['body.stand']);
  const [x, y] = info.frames[info.sets['body.walk']![0]!]!;
  const at = y! * 1024 + x!;
  expect(info.palette[pixels[at]! / 8]).toEqual([100, 100, 100, 255, 0, 255, 0]);
  expect(info.palette[pixels[at + 1]! / 8]).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

describe('what a soldier is doing', () => {
  const PER_METER = 44;
  /** Ticks of moving at `speed` m/s, `toward` radians off his facing. */
  function move(motion: SoldierMotion, speed: number, toward = 0, more: Partial<Moment> = {}) {
    const [vx, vy] = [Math.cos(toward) * speed * PER_METER, Math.sin(toward) * speed * PER_METER];
    return (tick: number) =>
      motion.step({
        tick,
        x: (vx * tick) / 60,
        y: (vy * tick) / 60,
        facing: 0,
        vx,
        vy,
        prone: false,
        ...more,
      });
  }

  it('picks a gait by speed, and stands when he goes sideways', () => {
    const gait = (speed: number, toward = 0) => move(new SoldierMotion(), speed, toward)(1);
    expect(gait(0)).toMatchObject({ legs: { move: 'stand' } });
    expect(gait(1.5)).toMatchObject({ legs: { move: 'walk' } });
    expect(gait(4.3)).toMatchObject({ legs: { move: 'jog' } });
    expect(gait(8)).toMatchObject({ whole: { move: 'sprint' } });
    expect(gait(4.3, Math.PI / 2)).toMatchObject({ legs: { move: 'stand' } });
  });

  it('steps backwards when he backs away', () => {
    const at = (toward: number) => {
      const step = move(new SoldierMotion(), 2, toward);
      step(0);
      const shown = step(6);
      return 'legs' in shown ? shown.legs.at : NaN;
    };
    expect(at(0)).toBeGreaterThan(0);
    expect(at(0)).toBeLessThan(0.5);
    expect(at(Math.PI)).toBeCloseTo(1 - at(0));
  });

  it('fires and reloads on the move, and a shot shows over a reload', () => {
    const motion = new SoldierMotion();
    motion.reloads(0);
    expect(move(motion, 4)(30)).toMatchObject({ legs: { move: 'jog' }, arms: { move: 'reload' } });
    motion.fired(31);
    expect(move(motion, 4)(32)).toMatchObject({ arms: { move: 'fire' } });
    expect(move(motion, 4)(90)).toMatchObject({ arms: { move: 'stand' } });
  });

  it('takes time to lie down and to get up, also when time runs backwards', () => {
    const motion = new SoldierMotion();
    const lie = move(motion, 0, 0, { prone: true });
    move(motion, 0)(100);
    expect(lie(110)).toMatchObject({ whole: { move: 'drop' } });
    expect(lie(160)).toMatchObject({ whole: { move: 'prone' }, over: null });
    motion.fired(161);
    expect(lie(163)).toMatchObject({ over: { move: 'proneFire' } });
    expect(move(motion, 0)(153)).toMatchObject({ whole: { move: 'drop' } });
    expect(move(motion, 0)(100)).toMatchObject({ legs: { move: 'stand' } });
  });
});

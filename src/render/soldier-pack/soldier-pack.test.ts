import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PACK_FPS,
  WEAR_SETS,
  WORN_SHEET,
  armsSets,
  armsSheet,
  packArms,
  soldierLook,
  wearSheet,
  wornSet,
  wornSets,
  type PackIndex,
} from '../../content/soldier-pack';
import { vehicleSets, vehicleSheet } from '../../content/vehicle-pack';
import {
  CLASSES,
  VEHICLES,
  gearFor,
  kitId,
  legalLoadout,
  sidearmsFor,
} from '../../content/loadouts';
import { LOADOUT_ARMORS, WORN_IDS } from '../../content/soldier-gear';
import type { RoleId } from '../../contracts/mission';
import { ROLES } from '../../content/roles';
import { armsPictures, legsPictures } from './atlas';
import { encodeSheet, type RawFrame } from './encode';
import { SoldierMotion, type Moment } from './motion';

const index = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;

describe('the baked files', () => {
  it('have every picture the game can ask for', () => {
    for (const { armor, gun } of packArms())
      for (const move of armsSets(gun))
        expect(index.sheets[armsSheet(armor, gun)]?.sets[`weapon.${move}`]?.length).toBeTruthy();
    for (const armor of LOADOUT_ARMORS)
      for (const [layer, moves] of Object.entries(WEAR_SETS))
        for (const move of moves)
          expect(index.sheets[wearSheet(armor)]!.sets[`${layer}.${move}`]?.length).toBeTruthy();
    for (const id of WORN_IDS)
      for (const move of wornSets(id))
        expect(index.sheets[WORN_SHEET]!.sets[wornSet(id, move)]?.length).toBeTruthy();
    for (const { id } of VEHICLES)
      for (const { set, frames } of vehicleSets(id))
        expect(index.sheets[vehicleSheet(id)]!.sets[set], set).toHaveLength(frames);
    for (const id of Object.keys(index.sheets))
      expect(existsSync(`assets/soldiers/${id}.png`)).toBe(true);
  });

  it('cover every legal loadout and every role', () => {
    const baked = new Set(packArms().map(({ armor, gun }) => armsSheet(armor, gun)));
    const check = (id: RoleId): void => {
      const look = soldierLook(id);
      if (!look) return;
      expect(baked).toContain(armsSheet(look.armor, look.gun));
      if (look.sidearm) expect(baked).toContain(armsSheet(look.armor, look.sidearm));
      // Every set a stacked picture is made of has to be in the files.
      for (const gun of [look.gun, look.sidearm])
        if (gun)
          for (const layers of Object.values({ ...legsPictures(look), ...armsPictures(look, gun) }))
            for (const { sheet, set } of layers ?? [])
              expect(index.sheets[sheet]?.sets[set]?.length, `${id}: ${set}`).toBeTruthy();
    };
    for (const c of CLASSES)
      for (const weapon of c.weapons)
        for (const armor of c.armor)
          for (const { id: sidearm } of sidearmsFor(c.id)) {
            const gear = gearFor(c.id, weapon).map((g) => g.id);
            const id = kitId(legalLoadout({ classId: c.id, weapon, sidearm, armor, gear }));
            expect(soldierLook(id)).not.toBeNull();
            check(id);
          }
    for (const { id, vehicle } of ROLES) {
      check(id);
      expect(soldierLook(id) === null, id).toBe(!!vehicle);
    }
  });

  it('come out even when frames are skipped', () => {
    for (const every of [2, PACK_FPS / 8])
      for (const { sets } of Object.values(index.sheets))
        for (const [name, frames] of Object.entries(sets)) {
          const loops = /walk|jog|sprint|crawl|hull/.test(name);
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

  it('throws what is in his hand', () => {
    const motion = new SoldierMotion();
    motion.threw(10);
    expect(move(motion, 4)(20)).toMatchObject({ legs: { move: 'jog' }, arms: { move: 'throw' } });
    expect(move(motion, 4)(70)).toMatchObject({ arms: { move: 'stand' } });
  });

  it('takes time to lie down and to get up, also when time runs backwards', () => {
    const motion = new SoldierMotion();
    const lie = move(motion, 0, 0, { prone: true });
    move(motion, 0)(100);
    expect(lie(110)).toMatchObject({ whole: { move: 'drop' } });
    expect(lie(160)).toMatchObject({ whole: { move: 'prone' }, over: null });
    const crawl = move(motion, 1, 0, { prone: true });
    expect(crawl(160)).toMatchObject({ whole: { move: 'crawl' } });
    motion.fired(161);
    expect(lie(163)).toMatchObject({ over: { move: 'proneFire' } });
    expect(move(motion, 0)(153)).toMatchObject({ whole: { move: 'drop' } });
    expect(move(motion, 0)(100)).toMatchObject({ legs: { move: 'stand' } });
  });

  it('climbs with all of him, whatever else he was doing', () => {
    const motion = new SoldierMotion();
    motion.fired(100);
    const over = move(motion, 2, 0, { climbing: 0.4, kneeling: true })(102);
    expect(over).toEqual({ whole: { move: 'climb', at: 0.4 }, over: null });
  });

  it('goes down on one knee behind cover, shoots from there, and is up again when he walks off', () => {
    const motion = new SoldierMotion();
    const brace = move(motion, 0, 0, { kneeling: true });
    move(motion, 0)(100);
    const down = brace(106);
    expect(down).toMatchObject({ legs: { move: 'kneel' }, arms: { move: 'stand' } });
    expect('legs' in down && down.legs.at).toBeGreaterThan(0);
    expect('legs' in down && down.legs.at).toBeLessThan(1);
    expect(brace(130)).toMatchObject({ legs: { move: 'kneel', at: 1 } });
    motion.fired(131);
    expect(brace(133)).toMatchObject({ legs: { move: 'kneel', at: 1 }, arms: { move: 'fire' } });
    expect(move(motion, 0)(136)).toMatchObject({ legs: { move: 'kneel' } });
    expect(move(motion, 4)(137)).toMatchObject({ legs: { move: 'jog' } });
    expect(move(motion, 0)(170)).toMatchObject({ legs: { move: 'stand' } });
  });
});

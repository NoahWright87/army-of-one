import { describe, expect, it } from 'vitest';
import { BRITISH_AIRBORNE, US_AIRBORNE, US_ARMY, US_ARMY_OMAHA } from './army-loadouts';
import { CLASSES, isLegalKit, parseKit } from './loadouts';
import { MISSION_BRECOURT } from './maps/brecourt';
import { MISSION_OMAHA } from './maps/omaha';
import { MISSION_PEGASUS } from './maps/pegasus';

describe('preset loadouts of the historical missions', () => {
  it('each mission brings its army', () => {
    expect(MISSION_PEGASUS.roles).toBe(BRITISH_AIRBORNE);
    expect(MISSION_BRECOURT.roles).toBe(US_AIRBORNE);
    expect(MISSION_OMAHA.roles).toBe(US_ARMY_OMAHA);
  });

  it('no vehicles come by glider or parachute', () => {
    expect(BRITISH_AIRBORNE.every((r) => parseKit(r))).toBe(true);
    expect(US_AIRBORNE.every((r) => parseKit(r))).toBe(true);
    expect(US_ARMY.some((r) => !parseKit(r))).toBe(true);
  });

  it.each([
    ['British airborne', BRITISH_AIRBORNE, 'bazooka'],
    ['US airborne', US_AIRBORNE, 'bazooka'],
    ['US Army', US_ARMY, 'bazooka'],
    ['US Army at Omaha', US_ARMY_OMAHA, 'flamethrower'],
  ])(
    '%s: every class, legal, and only Demolitions has the special weapon',
    (_, roster, special) => {
      const kits = roster.map(parseKit).filter((k) => k !== null);
      expect(kits.map((k) => k.classId)).toEqual(CLASSES.map((c) => c.id));
      expect(roster.filter((r) => parseKit(r)).every(isLegalKit)).toBe(true);
      expect(kits.find((k) => k.classId === 'demolitions')!.weapon).toBe(special);
      expect(
        kits.filter((k) => k.weapon === 'flamethrower' || k.weapon === 'bazooka'),
      ).toHaveLength(1);
      expect(kits.some((k) => k.gear.includes('molotov'))).toBe(false);
    },
  );
});

import { describe, expect, it } from 'vitest';
import { BRITISH_AIRBORNE, US_ARMY } from './army-loadouts';
import { CLASSES, isLegalKit, parseKit } from './loadouts';
import { MISSION_NORMANDY } from './maps/normandy';
import { MISSION_OMAHA } from './maps/omaha';
import { MISSION_PEGASUS } from './maps/pegasus';

describe('preset loadouts of the historical missions ([D297])', () => {
  it('each mission brings its army', () => {
    expect(MISSION_PEGASUS.roles).toBe(BRITISH_AIRBORNE);
    expect(MISSION_NORMANDY.roles).toBe(US_ARMY);
    expect(MISSION_OMAHA.roles).toBe(US_ARMY);
  });

  it.each([
    ['British airborne', BRITISH_AIRBORNE],
    ['US Army', US_ARMY],
  ])('%s: every class, legal, with a bazooka and nothing that burns', (_, roster) => {
    const kits = roster.map(parseKit).filter((k) => k !== null);
    expect(kits.map((k) => k.classId)).toEqual(CLASSES.map((c) => c.id));
    expect(roster.filter((r) => parseKit(r)).every(isLegalKit)).toBe(true);
    expect(kits.find((k) => k.classId === 'demolitions')!.weapon).toBe('bazooka');
    expect(kits.some((k) => k.weapon === 'flamethrower' || k.gear.includes('molotov'))).toBe(false);
  });
});

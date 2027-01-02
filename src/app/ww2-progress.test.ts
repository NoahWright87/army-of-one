import { expect, it } from 'vitest';
import { kitId, startLoadout } from '../content/loadouts';
import { EMPTY_ROSTER } from '../timeline/veterans';
import { countsForWw2, readWw2Roster, readWw2Won, restartWw2, winWw2Mission } from './ww2-progress';

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

it('counts earlier wins, and restarting clears them but keeps the best times', async () => {
  const s = memory();
  s.setItem('aoo:bests:omaha', '{"fastestTicks":3600}');
  expect(readWw2Won(s)).toEqual(['omaha']);
  winWw2Mission('pegasus', s);
  winWw2Mission('pegasus', s);
  winWw2Mission('mission-03', s); // a skirmish isn't part of it
  expect(readWw2Won(s)).toEqual(['omaha', 'pegasus']);
  await restartWw2(s);
  expect(readWw2Won(s)).toEqual([]);
  expect(s.getItem('aoo:bests:omaha')).not.toBeNull();
});

it('keeps the veterans of the first win only, until the campaign is restarted', async () => {
  const s = memory();
  const kit = kitId(startLoadout('infantry'));
  const roster = { next: 2, soldiers: [{ serial: 1, kit, name: 1, rank: 0, xp: 50 }] };
  expect(readWw2Roster(s)).toEqual(EMPTY_ROSTER);
  winWw2Mission('omaha', s, roster);
  expect(readWw2Roster(s)).toEqual(roster);
  expect(countsForWw2('omaha', s)).toBe(false);
  winWw2Mission('omaha', s, EMPTY_ROSTER);
  winWw2Mission('pegasus', s);
  expect(readWw2Roster(s)).toEqual(roster);
  await restartWw2(s);
  expect(readWw2Roster(s)).toEqual(EMPTY_ROSTER);
});

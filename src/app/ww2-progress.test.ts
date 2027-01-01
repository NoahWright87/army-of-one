import { expect, it } from 'vitest';
import { readWw2Won, restartWw2, winWw2Mission } from './ww2-progress';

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

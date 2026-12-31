import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, SKIRMISHES, WW2_CAMPAIGN } from '../../content/campaigns';
import { MISSIONS } from '../../content/maps';
import { fitBox, warMapModel } from './war-map-model';

const none = () => undefined;

describe('campaign map', () => {
  it('offers every playable mission exactly once', () => {
    const ids = [...CAMPAIGNS.flatMap((c) => c.missions), ...SKIRMISHES].map((m) => m.id);
    expect([...ids].sort()).toEqual(MISSIONS.map((m) => m.id).sort());
  });

  it('keeps every pin on screen', () => {
    for (const { view, missions } of CAMPAIGNS)
      for (const { at } of missions) {
        expect(at[0]).toBeGreaterThan(view[0]);
        expect(at[0]).toBeLessThan(view[2]);
        expect(at[1]).toBeGreaterThan(view[1]);
        expect(at[1]).toBeLessThan(view[3]);
      }
  });

  it('points at the run in progress, else the first battle not won yet', () => {
    const [a, b] = WW2_CAMPAIGN.missions;
    expect(warMapModel(WW2_CAMPAIGN, none, []).first).toBe(a!.id);
    const won = (id: string) => (id === a!.id ? 3600 : undefined);
    expect(warMapModel(WW2_CAMPAIGN, won, []).first).toBe(b!.id);
    // A random mission has no place on the map.
    const m = warMapModel(WW2_CAMPAIGN, won, ['gen-7', 'mission-03']);
    expect(m.first).toBe('mission-03');
    expect(m.skirmishes.find((s) => s.id === 'mission-03')!.running).toBe(true);
  });

  it('fills a screen of any shape without losing part of the map', () => {
    const box = { x: 10, y: 20, w: 100, h: 50 };
    for (const aspect of [0.5, 2, 3]) {
      const f = fitBox(box, aspect);
      expect(f.w / f.h).toBeCloseTo(aspect);
      expect(f.x).toBeLessThanOrEqual(box.x);
      expect(f.y).toBeLessThanOrEqual(box.y);
      expect(f.x + f.w).toBeGreaterThanOrEqual(box.x + box.w);
      expect(f.y + f.h).toBeGreaterThanOrEqual(box.y + box.h);
    }
  });
});

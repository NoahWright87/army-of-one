import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, SKIRMISHES, WW2_CAMPAIGN } from '../../content/campaigns';
import { MISSIONS } from '../../content/maps';
import { warMapModel } from './war-map-model';

const none = () => undefined;

describe('campaign map', () => {
  it('offers every playable mission exactly once', () => {
    const ids = [...CAMPAIGNS.flatMap((c) => c.missions), ...SKIRMISHES].map((m) => m.id);
    expect([...ids].sort()).toEqual(MISSIONS.map((m) => m.id).sort());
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
});

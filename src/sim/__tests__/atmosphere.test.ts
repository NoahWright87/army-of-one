import { describe, expect, it } from 'vitest';
import { fireShot } from '../combat/shots';
import {
  atmosphericTransmission,
  fogBanksAt,
  lightningAge,
  lightningLight,
} from '../world/atmosphere';
import { addSmoke, perceivedVisibility, visibilityFrom } from '../world/concealment';
import { getSoldier } from '../sim';
import { arena, soldierAt, world } from './helpers';

describe('atmospheric concealment', () => {
  it('scales with distance and stacks layers and temporary smoke', () => {
    const mist = { x: 200, y: 400, w: 150, h: 200 };
    const from = { x: 100, y: 500 };
    const target = { x: 450, y: 500 };
    const w = world(arena({ mist: [mist] }), { bullets: { enabled: false } });
    const id = soldierAt(w, target);
    const s = getSoldier(w, id)!;
    const single = perceivedVisibility(w, from, s);
    expect(single).toBeCloseTo(Math.exp(-150 * w.tuning.concealment.mistAttenuation));
    w.map.mist!.push(mist);
    expect(perceivedVisibility(w, from, s)).toBeCloseTo(single ** 2);
    const inside = { x: 250, y: 500 };
    const close = { x: 260, y: 500 };
    const t = w.tuning.concealment;
    expect(
      atmosphericTransmission(
        inside,
        close,
        { map: w.map, tick: 0 },
        t.mistAttenuation,
        t.fogAttenuation,
      ),
    ).toBeGreaterThan(0.9);
    addSmoke(w, 'smoke', { x: 325, y: 500 }, 45);
    expect(perceivedVisibility(w, from, s)).toBeLessThan(single ** 2);
    const hit = fireShot(w, {
      by: 'test',
      from,
      angle: 0,
      range: 500,
      team: 'enemy',
      damage: 10,
      cause: 'rifle',
    });
    expect(hit.hitId).toBe(id);
  });

  it('uses battle time to drift fog, which obscures long shots more than nearby targets', () => {
    const weather = { kind: 'fog' as const, banks: [{ x: 350, y: 500, radius: 310 }] };
    expect(fogBanksAt(weather, 60)).not.toEqual(fogBanksAt(weather, 0));
    expect(fogBanksAt(structuredClone(weather), 60)).toEqual(fogBanksAt(weather, 60));
    const map = arena({ weather });
    const context = { map, tick: 60 };
    const from = { x: 130, y: 500 };
    const fog = (x: number) => atmosphericTransmission(from, { x, y: 500 }, context, 0, 0.002);
    expect(fog(160)).toBeGreaterThan(0.9);
    expect(fog(750)).toBeLessThan(0.45);
  });

  it('reduces sight in rain and briefly restores it beyond clear-weather visibility in a storm', () => {
    const from = { x: 130, y: 500 };
    const to = { x: 750, y: 500 };
    const storm = { kind: 'thunderstorm', seed: 'test' } as const;
    const rain = { kind: 'rain' } as const;
    const fog = { kind: 'fog', banks: [{ x: 430, y: 500, radius: 310 }] } as const;
    const strikeTimes = (weather: typeof storm) =>
      Array.from({ length: 60 * 45 }, (_, tick) => tick).filter(
        (tick) => lightningAge(weather, tick) === 0,
      );
    const strikes = strikeTimes(storm);
    expect(strikes.length).toBeGreaterThan(2);
    expect(strikeTimes(structuredClone(storm))).toEqual(strikes);
    const strike = strikes[0]!;
    const visible = (weather: Parameters<typeof lightningAge>[0], tick = 0) =>
      visibilityFrom(from, to, 1, undefined, undefined, undefined, { map: { weather }, tick });
    expect(visible(rain)).toBeLessThan(visible(undefined));
    expect(visible(rain)).toBeGreaterThan(visible({ ...fog, banks: [...fog.banks] }));
    expect(visible(storm, strike - 1)).toBe(visible(rain));
    expect(visible(storm, strike)).toBeGreaterThan(visible(undefined));
    expect(lightningLight(storm, strike + 60)).toBe(0);
    expect(visible(storm, strike + 60)).toBe(visible(rain));
  });
});

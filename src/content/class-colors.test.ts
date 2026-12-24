import { describe, expect, it } from 'vitest';
import { ARMY_PRESETS } from './army-colors';
import { DEFAULT_COLORS, classOf, parseClassColors, sameColors } from './class-colors';
import { ROSTER_KEYS, kitId, rigId, startLoadout, startRig } from './loadouts';

describe('class colors', () => {
  it('keeps good picks and replaces damaged ones, class by class', () => {
    const custom = { primary: 0x123456, secondary: 0, tertiary: 0xffffff };
    const read = parseClassColors(
      JSON.parse(
        JSON.stringify({
          recon: custom,
          heavy: { ...custom, primary: 'red' },
          support: { primary: 1, secondary: 2 },
          engineer: { ...custom, tertiary: 0x1000000 },
        }),
      ),
    );
    expect(read.recon).toEqual(custom);
    for (const id of ['heavy', 'support', 'engineer', 'infantry'] as const)
      expect(read[id]).toEqual(DEFAULT_COLORS);
  });

  it('survives nonsense', () => {
    for (const junk of [null, 3, 'x', []])
      expect(Object.keys(parseClassColors(junk))).toEqual(ROSTER_KEYS);
  });

  it("goes by a soldier's class, and Infantry without one", () => {
    expect(classOf(kitId(startLoadout('recon')))).toBe('recon');
    expect(classOf('gunner')).toBe('infantry');
    expect(classOf(undefined)).toBe('infantry');
  });

  it('gives each kind of vehicle its own, however it is fitted', () => {
    expect(classOf('tank')).toBe('tank');
    expect(classOf(rigId({ ...startRig('truck'), body: 'heavy' }))).toBe('truck');
  });

  it('compares by color', () => {
    expect(sameColors(ARMY_PRESETS.olive, { ...ARMY_PRESETS.olive })).toBe(true);
    expect(sameColors(ARMY_PRESETS.olive, ARMY_PRESETS.navy)).toBe(false);
  });
});

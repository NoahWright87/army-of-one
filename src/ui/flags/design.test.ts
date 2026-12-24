import { describe, it, expect } from 'vitest';
import { parseFlag, starter, styles, usedColors } from './design';
describe('army flags', () => {
  it('round trips every style with independent area and main badges', () => {
    for (const [style, layout] of styles.entries()) {
      const f = starter();
      f.style = style;
      layout.regions.forEach((_, i) => {
        f.fields[i]!.mark = i + 2;
      });
      expect(parseFlag(JSON.parse(JSON.stringify(f)))).toEqual(f);
    }
  });
  it('offers only visible colors, once each', () => {
    const f = starter();
    f.fields[1]!.mark = 2;
    expect(usedColors(f)).toEqual([0, 13, 4, 5]);
    f.style = 0;
    expect(usedColors(f)).toEqual([0, 5]);
  });
  it('rejects invalid stored or remote designs', () => {
    const f = starter();
    for (const v of [
      null,
      {},
      { ...f, style: -1 },
      { ...f, style: 1.5 },
      { ...f, fields: [] },
      { ...f, fields: [null, null, null, null] },
      { ...f, badge: { mark: '⭐', ink: 0 } },
      { ...f, badge: { mark: 0, ink: 20 } },
    ])
      expect(parseFlag(v)).toBeNull();
  });
});

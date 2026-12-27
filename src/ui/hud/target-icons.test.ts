/** ([D272]) Icons for whoever has to die. */
import { describe, expect, it } from 'vitest';
import { targetIcons } from './hud-model';

describe('target icons', () => {
  it('one per target: still coming, or stopped', () => {
    expect(targetIcons()).toEqual([]);
    expect(
      targetIcons([
        { id: 'E1', vehicle: true, dead: true },
        { id: 'E2', vehicle: false, dead: false },
      ]).map((i) => [i.state, i.target]),
    ).toEqual([
      ['ours', 'vehicle'],
      ['theirs', 'soldier'],
    ]);
  });

  it('with a lot of them, the first dead ones go; nobody alive does', () => {
    const t = (n: number, dead: boolean) => ({ id: `E${n}`, vehicle: true, dead });
    const many = Array.from({ length: 12 }, (_, i) => t(i, i < 8));
    expect(targetIcons(many).map((i) => i.state)).toEqual([
      ...Array<string>(2).fill('ours'),
      ...Array<string>(4).fill('theirs'),
    ]);
    expect(targetIcons(many.map((x) => ({ ...x, dead: false })))).toHaveLength(12);
  });
});

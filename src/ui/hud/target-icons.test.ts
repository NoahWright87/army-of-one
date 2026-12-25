/** ([D258]) Icons for whoever has to die. */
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
});

import { describe, expect, it } from 'vitest';
import { nearestInReach } from './interact-hint';

describe('the switch the hint is for ([D262])', () => {
  const at = (id: string, x: number) => ({ id, x, y: 0 });
  it('is the nearest in reach, ties by id like the sim', () => {
    const me = { x: 0, y: 0 };
    expect(nearestInReach(me, [at('a', 40), at('b', 20)], 50)?.id).toBe('b');
    expect(nearestInReach(me, [at('b', 20), at('a', -20)], 50)?.id).toBe('a');
    expect(nearestInReach(me, [at('a', 60)], 50)).toBeNull();
  });
});

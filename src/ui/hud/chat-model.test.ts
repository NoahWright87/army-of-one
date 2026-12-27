import { describe, expect, it } from 'vitest';
import { CHAT_DEAD_ZONE, CHAT_FAN, CHAT_OPTIONS, CHAT_RING, pickOption } from './chat-model';

describe('chat radial ([D264])', () => {
  it.each([
    ['fan', CHAT_FAN],
    ['ring', CHAT_RING],
  ] as const)('%s: a slide toward a line picks it, near or far', (_, spots) => {
    expect(spots).toHaveLength(CHAT_OPTIONS.length);
    spots.forEach((p, i) => {
      const d = Math.hypot(p.x, p.y);
      for (const reach of [CHAT_DEAD_ZONE + 4, d, d * 2]) {
        expect(pickOption({ x: (p.x / d) * reach, y: (p.y / d) * reach }, spots)).toBe(i);
      }
    });
  });

  it('the middle picks nothing, nor does sliding down off the fan', () => {
    expect(pickOption({ x: 0, y: 0 }, CHAT_FAN)).toBeNull();
    expect(pickOption({ x: 10, y: -20 }, CHAT_FAN)).toBeNull();
    expect(pickOption({ x: 0, y: 60 }, CHAT_FAN)).toBeNull();
  });

  it('lines on a narrow phone neither overlap nor leave the screen', () => {
    const w = 104; // the widest line, about
    const h = 40;
    for (const spots of [CHAT_FAN, CHAT_RING]) {
      spots.forEach((a, i) => {
        expect(Math.abs(a.x) + w / 2).toBeLessThan(360 / 2);
        for (const b of spots.slice(i + 1)) {
          expect(Math.abs(a.x - b.x) >= w || Math.abs(a.y - b.y) >= h).toBe(true);
        }
      });
    }
  });
});

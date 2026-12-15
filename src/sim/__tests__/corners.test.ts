/**
 * (2026-12, [D194]) Corners: one standing at a wall's corner shoots, sees and throws round it;
 * anyone else's shot at it is stopped by the corner most of the time; sight goes round.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { castRay, hasLineOfSight } from '../combat/shots';
import { stepGrenades, throwGrenade } from '../entities/grenade';
import { arena, world } from './helpers';

// A block with its bottom-right corner at (500, 500).
const wall = { x: 400, y: 300, w: 100, h: 200 };
const atCorner = { x: 480, y: 508 }; // just below the bottom face, 20 short of the corner
const deepBehind = { x: 440, y: 512 }; // further along the face: the wall is in the way
const enemy = { x: 900, y: 300 };
const angleTo = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.atan2(b.y - a.y, b.x - a.x);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(b.x - a.x, b.y - a.y);

describe('corners ([D194])', () => {
  it('one at the corner fires past it', () => {
    const w = world(arena({ walls: [wall] }));
    const hit = castRay(w, atCorner, angleTo(atCorner, enemy), dist(atCorner, enemy), 'player', {
      coverKey: 'S1@1',
    });
    expect(hit.target).toBeNull();
  });

  it('a shot at one at the corner is stopped about 80 % of the time, the same shots every time', () => {
    const shoot = () => {
      const w = world(arena({ walls: [wall] }));
      let stopped = 0;
      for (let i = 0; i < 400; i++) {
        const hit = castRay(
          w,
          enemy,
          angleTo(enemy, atCorner),
          dist(enemy, atCorner) - 12,
          'enemy',
          {
            coverKey: `E1@${i}`,
          },
        );
        if (hit.target?.kind === 'wall') stopped++;
      }
      return stopped;
    };
    const n = shoot();
    const want = DEFAULT_TUNING.cover.corner.bullet * 400;
    expect(n).toBeGreaterThan(want - 40);
    expect(n).toBeLessThan(want + 40);
    expect(shoot()).toBe(n);
  });

  it('sight goes round the corner both ways', () => {
    const w = world(arena({ walls: [wall] }));
    expect(hasLineOfSight(w, atCorner, enemy, 'player')).toBe(true);
    expect(hasLineOfSight(w, enemy, atCorner, 'enemy')).toBe(true);
  });

  it('further along the wall, it is solid', () => {
    const w = world(arena({ walls: [wall] }));
    const hit = castRay(
      w,
      deepBehind,
      angleTo(deepBehind, enemy),
      dist(deepBehind, enemy),
      'player',
      {
        coverKey: 'S1@2',
      },
    );
    expect(hit.target?.kind).toBe('wall');
    expect(hasLineOfSight(w, deepBehind, enemy, 'player')).toBe(false);
  });

  it('a grenade thrown from the corner goes round it; from further back it bounces off', () => {
    const throwFrom = (from: { x: number; y: number }) => {
      const w = world(arena({ walls: [wall] }));
      const target = { x: 600, y: 420 };
      const g = throwGrenade(w, 'S1', from, angleTo(from, target), dist(from, target));
      for (let i = 0; i < 40; i++) stepGrenades(w);
      return g;
    };
    // Round it: ends up beside the wall's right face, near the target.
    const round = throwFrom(atCorner);
    expect(round.x).toBeGreaterThan(560);
    expect(round.y).toBeLessThan(450);
    // Bounced: still below the wall's bottom face.
    expect(throwFrom({ x: 430, y: 530 }).y).toBeGreaterThan(500);
  });
});

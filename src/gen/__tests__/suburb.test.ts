/** The suburb: houses traced from real floor plans must be playable, room by room. */
import { describe, expect, it } from 'vitest';
import { missionOrDefault } from '../../content/maps';
import { SUBURB, SUBURB_DOC } from '../../content/maps/suburb';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createWorld } from '../../sim/sim';
import { findPath, isWalkable } from '../../sim/world/nav';
import { validateBlock } from '../block';

/** A spot in every room, in tiles. */
const ROOMS: Record<string, [number, number]> = {
  'A living': [5.8, 34],
  'A kitchen': [4.6, 28],
  'A mud room': [7.9, 28.4],
  'A powder room': [7.6, 31.2],
  'A bathroom': [9.4, 31.5],
  'A walk-in closet': [9.6, 27.6],
  'A bedroom': [8.9, 34.2],
  'B dining': [17.5, 24.6],
  'B living': [20.3, 28],
  'B laundry': [16.6, 30.9],
  'B powder room': [18.8, 31.2],
  'B garage': [15.6, 35.6],
  'B foyer': [20.6, 33.4],
  'B guest room': [23.4, 34],
  'B bathroom': [23, 38],
  'C family': [8.5, 9.8],
  'C kitchen': [7, 4.8],
  'C bathroom': [11, 5],
  'C bedroom 2': [14, 4.5],
  'C bedroom 3': [15.4, 7.5],
  'C foyer': [15, 10.3],
  'C master bedroom': [5.2, 13],
  'C master bath': [8.2, 14.2],
  'C mud room': [13.2, 12.6],
  'C garage': [20.5, 15.8],
};

describe('suburb', () => {
  it('is playable by id and valid in the editor', () => {
    expect(missionOrDefault('suburb').id).toBe('suburb');
    expect(validateBlock(SUBURB_DOC)).toEqual([]);
  });

  const w = createWorld(SUBURB, DEFAULT_TUNING);
  const start = SUBURB.spawnPoints.find((s) => s.id === 'centre')!.position;
  const reaches = (to: { x: number; y: number }) => {
    const end = findPath(w, start, to)?.at(-1);
    return !!end && Math.hypot(end.x - to.x, end.y - to.y) < 24;
  };

  it.each(Object.entries(ROOMS))('you can walk into %s', (_, [x, y]) => {
    expect(reaches({ x: x * 64, y: y * 64 })).toBe(true);
  });

  it('every enemy, spawn and flag stands on open ground you can reach', () => {
    const spots = [
      ...SUBURB.squads!.flatMap((s) => s.members.map((m, i) => [`${s.id}#${i}`, m.position])),
      ...SUBURB.spawnPoints.map((s) => [s.id, s.position]),
      ...SUBURB.capturePoints!.map((c) => [c.id, c.position]),
    ] as [string, { x: number; y: number }][];
    const bad = spots.filter(([, p]) => !isWalkable(w, p) || !reaches(p)).map(([id]) => id);
    expect(bad).toEqual([]);
  });
});

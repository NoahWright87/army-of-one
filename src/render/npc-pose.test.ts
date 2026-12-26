import { describe, expect, it } from 'vitest';
import { NPC_LIFE } from '../content/tuning';
import { npcPose } from './npc-pose';

const at = { x: 100, y: 100 };
describe('HQ NPC poses', () => {
  it('a clerk stays put, facing where they were placed', () => {
    const p = npcPose({ id: 'a', npc: 'desk_clerk', at, facing: 1 }, 12345);
    expect(p).toEqual({ x: 100, y: 100, facing: 1, shot: null });
  });

  it('a jogger runs there and back along the road, facing the way they go', () => {
    const n = { id: 'j', npc: 'jogger', at, to: { x: 100, y: 1100 }, facing: 0 };
    const lapMs = ((2 * 1000) / NPC_LIFE.jogSpeed) * 1000;
    const seen = Array.from({ length: 40 }, (_, i) => npcPose(n, (i * lapMs) / 40));
    for (const p of seen) {
      expect(p.x).toBe(100);
      expect(p.y).toBeGreaterThanOrEqual(100 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(1100 + 1e-6);
    }
    const down = seen.filter((p) => Math.abs(p.facing - Math.PI / 2) < 1e-6).length;
    const up = seen.filter((p) => Math.abs(p.facing + Math.PI / 2 - 2 * Math.PI) < 1e-6).length;
    expect(down).toBeGreaterThan(10);
    expect(up).toBeGreaterThan(10);
  });

  it('a shooter aims at their target and fires now and then', () => {
    const n = { id: 's', npc: 'shooter', at, to: { x: 100, y: -900 }, facing: 0 };
    const poses = Array.from({ length: 200 }, (_, i) => npcPose(n, i * 20));
    expect(poses.every((p) => Math.abs(p.facing + Math.PI / 2) < 1e-6)).toBe(true);
    const shots = poses.filter((p) => p.shot).length;
    expect(shots).toBeGreaterThan(0);
    expect(shots).toBeLessThan(poses.length / 4);
  });
});

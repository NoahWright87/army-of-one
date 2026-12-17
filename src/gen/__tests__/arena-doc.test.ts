/**
 * (2026-12, [D209]) Arena maps in the editor: every built-in layout converts to an arena map that
 * builds the same battlefield, loads back, and fights.
 */
import { describe, expect, it } from 'vitest';
import { arenaMap, parseArenaConfig, runArena, ARENA_TERRAINS, type ArenaConfig } from '../arena';
import { terrainDoc } from '../arena-doc';
import { blockToJson, parseBlock, validateBlock } from '../block';
import { secondsToTicks } from '../../sim/core/time';

const base: ArenaConfig = {
  left: { preset: 'normal', units: { rifleman: 3 } },
  right: { preset: 'normal', units: { rifleman: 3 } },
  barriers: {},
};

const sorted = (rs: { x: number; y: number; w: number; h: number }[]) =>
  rs.map((r) => [r.x, r.y, r.w, r.h].map((v) => Math.round(v)).join(',')).sort();

describe('arena maps ([D209])', () => {
  it.each(ARENA_TERRAINS)('%s converts to an arena map with the same pieces', (terrain) => {
    const doc = terrainDoc(terrain, `arena-${terrain}`, terrain);
    expect(validateBlock(doc)).toEqual([]);
    const back = parseBlock(blockToJson(doc));
    expect(back.ok && back.block.kind).toBe('arena');
    const built = arenaMap({ ...base, terrain });
    const drawn = arenaMap({ ...base, map: doc });
    expect([drawn.width, drawn.height]).toEqual([built.width, built.height]);
    expect(sorted(drawn.walls)).toEqual(sorted(built.walls));
    expect(sorted((drawn.cover ?? []).map((c) => c.rect))).toEqual(
      sorted((built.cover ?? []).map((c) => c.rect)),
    );
    expect(sorted((drawn.concealment ?? []).map((c) => c.rect))).toEqual(
      sorted((built.concealment ?? []).map((c) => c.rect)),
    );
    expect(sorted(drawn.roofs ?? [])).toEqual(sorted(built.roofs ?? []));
  });

  it('a drawn map survives the stored setup and plays a fight', () => {
    const doc = terrainDoc('woods', 'my-woods', 'My woods');
    const cfg = parseArenaConfig(JSON.parse(JSON.stringify({ ...base, map: doc })), base);
    expect(cfg.map?.id).toBe('my-woods');
    // Not an arena map: ignored.
    const other = parseArenaConfig({ ...base, map: { ...doc, kind: 'scenario' } }, base);
    expect(other.map).toBeUndefined();
    const r = runArena(cfg, 3, secondsToTicks(90));
    expect(r.tick).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { BLOCK_CELLS } from '../../content/ground';
import { createRng } from '../../sim/core/rng';
import { validateMap } from '../../sim/world/map';
import { sliceBlock } from '../big';
import { blockSlots, newBlock, validateBlock, type BlockDef } from '../block';
import { growBoard, Palette, type GrownCell } from '../grow';
import { generateLevel } from '../level';
import { ORIENTATIONS, orientBlock } from '../transform';
import { generateWorld } from '../world';

const n = BLOCK_CELLS;

/**
 * A 2 × 2 grass base: a squad whose rally points sit in two slices, a lever in one slice for a
 * gate in another, and a wall across the middle seam.
 */
function base(id = 'big-base', maxCount?: number): BlockDef {
  const b = newBlock(id, 'Big base', 2 * n, 2 * n);
  b.items.push(
    { id: 'rally-a', priority: 0, kind: 'rally', at: [5, 5], group: 'garrison' },
    { id: 'rally-b', priority: 0, kind: 'rally', at: [25, 25], group: 'garrison' },
    { id: 'gate', priority: 0, kind: 'gate', rect: [20, 5, 3, 0.5] },
    { id: 'lever', priority: 0, kind: 'lever', at: [5, 20], target: 'gate' },
    { id: 'seam-wall', priority: 0, kind: 'wall', rect: [13, 10, 4, 0.5] },
    { id: 'in', priority: 0, kind: 'entrance', at: [15, 29.5] },
  );
  b.groups.push({
    id: 'garrison',
    units: [
      { role: 'rifleman', priority: 1 },
      { role: 'rifleman', priority: 1 },
    ],
  });
  return maxCount === undefined ? b : { ...b, maxCount };
}

/** A 2 × 1 grass strip: a long block. */
function strip(id = 'strip', maxCount?: number): BlockDef {
  const b = newBlock(id, 'Strip', 2 * n, n);
  b.ground[7] = 'R'.repeat(2 * n);
  b.ground[7] = 'G' + b.ground[7]!.slice(1, -1) + 'G';
  return maxCount === undefined ? b : { ...b, maxCount };
}

describe('big blocks (PHASE22)', () => {
  it('validate as whole level slots, 1 to 4 each way', () => {
    expect(validateBlock(base())).toEqual([]);
    expect(validateBlock(newBlock('x', 'x', 5 * n, n)).map((p) => p.key)).toContain(
      'editor.problem.groundSize',
    );
    expect(validateBlock(newBlock('x', 'x', 20, n)).map((p) => p.key)).toContain(
      'editor.problem.groundSize',
    );
    expect(validateBlock({ ...base(), maxCount: 0 }).map((p) => p.key)).toContain(
      'editor.problem.maxCount',
    );
  });

  it('turn and flip like small ones: quarter turns swap width and height ([D165])', () => {
    const b = strip();
    b.ground[0] = 'W' + b.ground[0]!.slice(1); // north-west corner
    for (const o of ORIENTATIONS) {
      const t = orientBlock(b, o);
      const { w, h } = blockSlots(t);
      expect([w, h]).toEqual(o % 2 ? [1, 2] : [2, 1]);
      expect(t.ground.join('').split('W')).toHaveLength(2);
    }
    // A quarter turn clockwise: the north-west corner goes north-east.
    expect(orientBlock(b, 1).ground[0]!.at(-1)).toBe('W');
    let t = b;
    for (let i = 0; i < 4; i++) t = orientBlock(t, 1);
    expect(t.ground).toEqual(b.ground);
    expect(orientBlock(orientBlock(b, 4), 4).ground).toEqual(b.ground);
  });

  it('slice into slots without cutting anything in half', () => {
    const s = sliceBlock(base());
    expect(s).toHaveLength(2);
    expect(s.every((row) => row.length === 2)).toBe(true);
    expect(s.flat().every((x) => x.ground.length === n && x.ground[0]!.length === n)).toBe(true);
    const where = (id: string) => {
      for (const [r, row] of s.entries())
        for (const [c, x] of row.entries()) if (x.items.some((i) => i.id === id)) return [r, c];
      return null;
    };
    // The squad and both its rally points live in the first point's slice.
    expect(where('rally-a')).toEqual([0, 0]);
    expect(where('rally-b')).toEqual([0, 0]);
    expect(s[0]![0]!.groups.map((g) => g.id)).toEqual(['garrison']);
    expect(s.flat().filter((x) => x.groups.length)).toHaveLength(1);
    // The lever goes with its gate.
    expect(where('lever')).toEqual(where('gate'));
    // The seam wall keeps its full length, hanging over the next slice.
    const wall = s
      .flat()
      .flatMap((x) => x.items)
      .find((i) => i.id === 'seam-wall');
    expect(wall && 'rect' in wall && wall.rect[2]).toBe(4);
    expect(s.flat().flatMap((x) => x.items)).toHaveLength(base().items.length);
  });

  it('are placed before the 1 × 1 fill, never overlap, and keep to max copies ([D166], [D167])', () => {
    const pool = [...OFFICIAL_BLOCKS, base('big-base', 2), strip('strip', 3)];
    for (let seed = 1; seed <= 4; seed++) {
      const { grid } = growBoard(new Palette(pool), { rows: 12, cols: 6 }, createRng(seed));
      const placements = new Map<number, GrownCell[]>();
      for (const row of grid) {
        for (const cell of row) {
          expect(cell).toBeTruthy();
          if (cell.big) placements.set(cell.big.id, [...(placements.get(cell.big.id) ?? []), cell]);
        }
      }
      expect(placements.size, `seed ${seed}`).toBeGreaterThan(0);
      const count = (id: string) =>
        [...placements.values()].filter((cells) => cells[0]!.block.id === id).length;
      expect(count('big-base')).toBeLessThanOrEqual(2);
      expect(count('strip')).toBeLessThanOrEqual(3);
      for (const cells of placements.values()) {
        const b = cells[0]!.big!;
        expect(cells).toHaveLength(b.w * b.h);
        for (const c of cells) {
          expect(grid[b.r + c.big!.sr]![b.c + c.big!.sc]).toBe(c);
          // Inside a big block nothing is judged loose.
        }
      }
    }
  });

  it('a unique block (max copies 1) appears once per board', () => {
    const pool = [...OFFICIAL_BLOCKS, base('unique', 1)];
    for (let seed = 1; seed <= 3; seed++) {
      const { grid } = growBoard(new Palette(pool), { rows: 16, cols: 8 }, createRng(seed));
      const ids = new Set(grid.flat().flatMap((c) => (c.block.id === 'unique' ? [c.big!.id] : [])));
      expect(ids.size).toBe(1);
    }
  });

  it('grows the same board from the same seed', () => {
    const pool = [...OFFICIAL_BLOCKS, base(), strip()];
    const key = (seed: number) =>
      JSON.stringify(
        growBoard(new Palette(pool), { rows: 10, cols: 5 }, createRng(seed)).grid.map((r) =>
          r.map((g) => [g.block.id, g.o, g.big?.id ?? 0]),
        ),
      );
    expect(key(7)).toBe(key(7));
  });

  it('stay in one level of a campaign world ([D168])', () => {
    const pool = [...OFFICIAL_BLOCKS, base('big-base', 4), strip('strip', 4)];
    for (const seed of [3, 8]) {
      const w = generateWorld(pool, { seed });
      const seen = new Set<number>();
      let checked = 0;
      for (const row of w.grid) {
        for (const cell of row) {
          const b = cell.big;
          if (!b || seen.has(b.id)) continue;
          seen.add(b.id);
          const levels = new Set<number>();
          for (let y = b.r * n; y < (b.r + b.h) * n; y++)
            for (let x = b.c * n; x < (b.c + b.w) * n; x++) {
              const o = w.owner[y * w.tiles.w + x]!;
              if (o >= 0) levels.add(o);
            }
          expect(levels.size, `seed ${seed} block ${cell.block.id}`).toBeLessThanOrEqual(1);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  }, 30_000); // two whole boards

  it('play as one block in a random level: one squad, the lever still opens its gate', () => {
    const level = generateLevel([...OFFICIAL_BLOCKS, base('big-base', 1)], {
      id: 'gen-test',
      nameKey: 'map.generated.name',
      seed: 5,
      budget: 10_000,
    });
    const map = level.map;
    expect(() => validateMap(map)).not.toThrow();
    const used = level.cells.flat().some((c) => c.blockId === 'big-base');
    if (!used) return; // nowhere it fit on this little board
    const gates = new Set((map.gates ?? []).map((g) => g.id));
    for (const lever of map.levers ?? []) expect(gates.has(lever.targetId)).toBe(true);
    const garrisons = (map.squads ?? []).filter((q) => q.id.endsWith('sq-garrison'));
    expect(garrisons).toHaveLength(1);
    expect(garrisons[0]!.members).toHaveLength(2);
  });
});

it('a big block plays on its own at full size (the editor’s Play)', async () => {
  const { blockToPreviewMap } = await import('../preview');
  const b = newBlock('big', 'Big', 2 * n, n);
  b.items.push(
    { id: 'gate', priority: 0, kind: 'gate', rect: [20, 5, 3, 0.5] },
    { id: 'lever', priority: 0, kind: 'lever', at: [5, 8], target: 'gate' },
  );
  const map = blockToPreviewMap(b, { id: 'p', nameKey: 'p' });
  expect(() => validateMap(map)).not.toThrow();
  expect(map.ground!.rows[0]).toHaveLength(2 * n);
  expect(map.levers).toEqual([expect.objectContaining({ targetId: 'gate' })]);
});

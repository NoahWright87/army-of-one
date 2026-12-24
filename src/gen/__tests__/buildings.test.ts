/** ([D248], [D249]) Houses, the warehouse and the depot chunks as campaign blocks. */
import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createWorld } from '../../sim/sim';
import { createRng } from '../../sim/core/rng';
import { cellCenter, isWalkable } from '../../sim/world/nav';
import { edgesMatch, sideProfiles, SIDE_LIST } from '../edges';
import { generateWorld, worldLevelMap } from '../world';
import { growBoard, Palette } from '../grow';
import { scenarioContent } from '../scenario';
import { ORIENTATIONS, orientBlock } from '../transform';
import type { BlockDef } from '../block';

const BUILDINGS = OFFICIAL_BLOCKS.filter((b) => /house|depot|street-/.test(b.id));
const HALL = /^GXC{11}XG$/;
const BASE_HALL = /^CXC{11}XC$/;

/** Nav cells of a block played alone: which are open, and which you can walk to from outside. */
function walk(block: BlockDef) {
  const map = scenarioContent({ ...block, kind: 'scenario' }, block.id);
  const w = createWorld({ ...map, squads: [], spawnPoints: [] }, DEFAULT_TUNING);
  const { cols, rows, cellSize } = w.nav;
  const open = Array.from({ length: cols * rows }, (_, i) =>
    isWalkable(w, cellCenter(w.nav, i % cols, Math.floor(i / cols))),
  );
  const index = (x: number, y: number) =>
    Math.floor((y * 64) / cellSize) * cols + Math.floor((x * 64) / cellSize);
  const door = block.items.find((i) => i.kind === 'entrance');
  const [ex, ey] = door && 'at' in door ? door.at : [0, 0];
  const clampIn = (v: number, max: number) => Math.min(Math.max(v, 0.8), max - 0.8);
  const start = index(clampIn(ex, map.width / 64), clampIn(ey, map.height / 64));
  const seen = new Set([start]);
  for (const i of seen) {
    for (const j of [i - 1, i + 1, i - cols, i + cols]) if (open[j]) seen.add(j);
  }
  // The block's outer tiles open onto its neighbours, so they never count as cut off.
  const rim = (i: number) => {
    const p = cellCenter(w.nav, i % cols, Math.floor(i / cols));
    return Math.min(p.x, p.y, map.width - p.x, map.height - p.y) < 64;
  };
  return { map, open, seen, index, rim };
}

describe('building blocks', () => {
  it('there are houses, streets, a warehouse and depot chunks', () => {
    expect(BUILDINGS.length).toBe(25);
  });

  it.each(BUILDINGS.map((b) => [b.id, b] as const))('%s: every room can be walked to', (_, b) => {
    const { open, seen, index, rim } = walk(b);
    const cut = open.filter((o, i) => o && !seen.has(i) && !rim(i)).length;
    expect(cut, 'open cells nobody can reach').toBe(0);
    for (const it of b.items) {
      if (it.kind === 'rally' || it.kind === 'capture')
        expect(seen.has(index(...it.at)), it.id).toBe(true);
    }
  });

  it.each(BUILDINGS.map((b) => [b.id, b] as const))(
    '%s: forward spawns are clear whichever way it is turned',
    (_, b) => {
      for (const o of ORIENTATIONS) {
        const turned = orientBlock(b, o);
        const { seen, index } = walk(turned);
        const spawns = scenarioContent({ ...turned, kind: 'scenario' }, b.id).spawnPoints;
        for (const s of spawns)
          expect(seen.has(index(s.position.x / 64, s.position.y / 64)), `${s.id} o${o}`).toBe(true);
      }
    },
  );

  it('an open hall end only ever meets another hall', () => {
    const sides = OFFICIAL_BLOCKS.filter((b) => b.ground.length === 15).flatMap((b) =>
      SIDE_LIST.map((s) => sideProfiles(b)[s]),
    );
    for (const hall of [HALL, BASE_HALL]) {
      const mine = sides.filter((p) => hall.test(p));
      expect(mine.length).toBeGreaterThan(5);
      for (const p of sides) expect(edgesMatch(mine[0]!, p)).toBe(hall.test(p));
    }
  });

  it('grown halls are closed at every end', () => {
    for (const seed of [1, 2, 3]) {
      const { grid } = growBoard(
        new Palette(OFFICIAL_BLOCKS),
        { rows: 24, cols: 8 },
        createRng(seed),
      );
      let halls = 0;
      let gaps = 0;
      grid.forEach((row, r) =>
        row.forEach((c, x) => {
          for (const [side, other] of [
            ['e', row[x + 1]?.edges.w],
            ['s', grid[r + 1]?.[x]?.edges.n],
          ] as const) {
            const open = HALL.test(c.edges[side]) || BASE_HALL.test(c.edges[side]);
            const back = !!other && (HALL.test(other) || BASE_HALL.test(other));
            if (!other || (!open && !back)) continue;
            halls++;
            if (!edgesMatch(c.edges[side], other)) gaps++;
          }
        }),
      );
      expect(halls, `seed ${seed}`).toBeGreaterThan(0);
      expect(gaps, `seed ${seed}`).toBe(0);
    }
  });

  it('a lot only fits beside another lot, and a hedged side beside another hedge ([D250])', () => {
    const sides = OFFICIAL_BLOCKS.filter((b) => b.ground.length === 15).flatMap((b) =>
      SIDE_LIST.map((s) => sideProfiles(b)[s]),
    );
    const plain = /^G{13}RR$|^RRG{13}$/;
    const hedge = /^GU{9}GGGRR$|^RRGGGU{9}G$/;
    for (const kind of [plain, hedge]) {
      const mine = sides.filter((p) => kind.test(p));
      expect(mine.length).toBeGreaterThan(3);
      for (const a of mine) for (const p of sides) if (edgesMatch(a, p)) expect(p).toMatch(kind);
    }
  });

  it('houses string together along streets with no rule for it', () => {
    let longest = 0;
    for (const seed of [1, 2, 3, 4]) {
      const { grid } = growBoard(
        new Palette(OFFICIAL_BLOCKS),
        { rows: 24, cols: 8 },
        createRng(seed),
      );
      // Lots joined side by side or across the road.
      const todo = new Set(grid.flat().filter((c) => /^(house|street)-/.test(c.block.id)));
      const at = new Map(grid.flatMap((row, r) => row.map((c, x) => [c, [r, x]] as const)));
      while (todo.size) {
        const homes = new Set<number | (typeof grid)[0][0]>();
        const stack = [[...todo][0]!];
        while (stack.length) {
          const c = stack.pop()!;
          if (!todo.delete(c)) continue;
          if (c.block.id.startsWith('house')) homes.add(c.big?.id ?? c);
          const [r, x] = at.get(c)!;
          for (const [side, n] of [
            ['n', grid[r - 1]?.[x]],
            ['s', grid[r + 1]?.[x]],
            ['w', grid[r]![x - 1]],
            ['e', grid[r]![x + 1]],
          ] as const) {
            if (n && (/^RR|RR$/.test(c.edges[side]) || (c.big && n.big?.id === c.big.id)))
              stack.push(n);
          }
        }
        longest = Math.max(longest, homes.size);
      }
    }
    expect(longest).toBeGreaterThanOrEqual(5);
  });

  it('campaigns have houses, and their ways in and out are clear of walls', () => {
    let houses = 0;
    // Seeds 1, 5, 8: ways in that landed in a hall's wall, or on an island off the start edge.
    for (const seed of [1, 5, 8]) {
      const world = generateWorld(OFFICIAL_BLOCKS, { seed });
      houses += world.grid.flat().filter((c) => c.block.id.startsWith('house')).length;
      for (const lv of world.levels) {
        const { map, reachable } = worldLevelMap(world, lv.index, { id: 'x', nameKey: 'x' });
        expect(reachable, `seed ${seed} level ${lv.index}`).toBe(true);
        const w = createWorld({ ...map, squads: [] }, DEFAULT_TUNING);
        for (const s of map.spawnPoints)
          expect(isWalkable(w, s.position), `seed ${seed} level ${lv.index} ${s.id}`).toBe(true);
      }
    }
    expect(houses).toBeGreaterThan(10);
  }, 30_000); // whole worlds: slower on CI

  it('levels keep the walls and cover of their blocks', () => {
    const world = generateWorld(OFFICIAL_BLOCKS, { seed: 2 });
    const kept = new Set<string>();
    for (const lv of world.levels) {
      const { map } = worldLevelMap(world, lv.index, { id: 'x', nameKey: 'x' });
      for (const c of map.cover ?? []) kept.add(c.id);
    }
    const free = world.grid
      .flat()
      .flatMap((g) => g.placed.items.filter((i) => i.kind === 'cover' && i.priority === 0));
    expect(free.length).toBeGreaterThan(500);
    expect(kept.size).toBeGreaterThan(free.length * 0.95);
  }, 20_000);
});

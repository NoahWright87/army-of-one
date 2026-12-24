import { describe, expect, it } from 'vitest';
import { CLASSES, isLegalKit, kitId, startLoadout } from '../../content/loadouts';
import { draftOf, kitLine, pick, rowsOf, type LoadoutDraft } from './loadout-model';

const ids = (d: LoadoutDraft) => rowsOf(d).map((r) => r.id);
const on = (d: LoadoutDraft, row: string) =>
  rowsOf(d)
    .find((r) => r.id === row)
    ?.tiles.find((t) => t.on)?.id;

describe('loadout rows', () => {
  it('the sidearm row comes and goes with the weapon', () => {
    let d = draftOf(startLoadout('support'));
    expect(ids(d)).toEqual(['weapon', 'sidearm', 'armor', 'gear0', 'gear1']);
    d = pick(d, 'weapon', 'smg');
    expect(ids(d)).toEqual(['weapon', 'armor', 'gear0', 'gear1']);
    expect(d.loadout.sidearm).toBeNull();
  });

  it('one gear row per slot; hidden rows take nothing along, and come back', () => {
    let d = draftOf(startLoadout('infantry'));
    d = pick(d, 'armor', 'light');
    expect(ids(d).filter((r) => r.startsWith('gear'))).toHaveLength(3);
    expect(rowsOf(d).at(-1)!.blurbKey).toBeNull(); // the new row is empty, and says so
    d = pick(d, 'gear2', 'boots');
    expect(d.loadout.gear).toHaveLength(3);
    d = pick(d, 'armor', 'heavy');
    expect(d.loadout.gear).toEqual(['frag']);
    expect(ids(d).filter((r) => r.startsWith('gear'))).toHaveLength(1);
    d = pick(d, 'armor', 'light');
    expect(d.loadout.gear).toEqual(['frag', 'bandolier', 'boots']);
  });

  it('gear from another row swaps with it; the picked one again empties the row', () => {
    let d = draftOf(startLoadout('infantry'));
    expect([on(d, 'gear0'), on(d, 'gear1')]).toEqual(['frag', 'bandolier']);
    d = pick(d, 'gear0', 'bandolier');
    expect([on(d, 'gear0'), on(d, 'gear1')]).toEqual(['bandolier', 'frag']);
    d = pick(d, 'gear0', 'bandolier');
    expect(on(d, 'gear0')).toBeUndefined();
    expect(d.loadout.gear).toEqual(['frag']);
  });

  it('no run of taps can make an illegal kit', () => {
    let n = 7;
    const next = (k: number) => (n = (n * 1103515245 + 12345) % 2147483648) % k;
    for (const c of CLASSES) {
      let d = draftOf(startLoadout(c.id));
      for (let i = 0; i < 300; i++) {
        const rows = rowsOf(d);
        const row = rows[next(rows.length)]!;
        d = pick(d, row.id, row.tiles[next(row.tiles.length)]!.id);
        expect(isLegalKit(kitId(d.loadout))).toBe(true);
      }
      const before = kitId(d.loadout);
      expect(kitId(pick(d, 'gear9', 'boots').loadout)).toBe(before);
      expect(kitId(pick(d, 'gear0', 'stickyBomb').loadout)).toBe(before);
    }
  });

  it('kitLine sums a kit up; other roles have none', () => {
    expect(kitLine(kitId(startLoadout('engineer')))).toBe(
      'Shotgun · Medium · Sandbags, Mine detector',
    );
    expect(kitLine('gunner')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { newBlock, parseBlock, blockToJson } from '../../gen/block';
import { blockToPreviewMap } from '../../gen/preview';
import { orientBlock } from '../../gen/transform';
import { propArtLayout } from '../../render/cover-art';
import { EditorModel } from './editor-model';

describe('EditorModel', () => {
  it('paints any tile, edges included ([D101]: edges are just tiles)', () => {
    const m = new EditorModel(newBlock());
    m.paintKind = 'D';
    expect(m.paint(7, 7)).toBe(true);
    expect(m.block.ground[7]![7]).toBe('D');
    expect(m.paint(7, 0)).toBe(true);
    expect(m.paint(7, 0)).toBe(false); // already dirt
  });

  it('painting over a bush or trench piece replaces it; other pieces stay', () => {
    const doc = newBlock();
    const m = new EditorModel({
      ...doc,
      items: [
        { id: 'b', kind: 'bush', rect: [3.2, 3, 2.6, 2], priority: 0 },
        { id: 'w', kind: 'wall', rect: [3, 3, 3, 0.5], priority: 0 },
      ],
    });
    m.select('b');
    m.paintKind = 'G';
    m.paint(8, 8);
    expect(m.item('b')).toBeDefined();
    // The ground there may already be grass: the bush goes all the same.
    expect(m.paint(4, 3)).toBe(true);
    expect(m.item('b')).toBeUndefined();
    expect(m.item('w')).toBeDefined();
    expect(m.selected).toBeNull();
    m.undo();
    expect(m.item('b')).toBeDefined();
  });

  it('duplicates the selected thing with its settings, in a row, then wherever there is room', () => {
    const m = new EditorModel({
      ...newBlock(),
      items: [
        { id: 't-near', kind: 'target', rect: [11, 14, 1, 1], priority: 0, hp: 75, bunker: true },
        {
          id: 'c',
          kind: 'cue',
          rect: [1, 1, 2, 2],
          on: 'enter',
          say: [],
          stand: [4, 4],
          priority: 0,
        },
      ],
    });
    expect(m.duplicateSelected()).toBeNull();
    m.select('t-near');
    const made = [1, 2, 3, 4].map(() => m.duplicateSelected()!);
    expect(made.map((i) => i.id)).toEqual(['t-near-2', 't-near-3', 't-near-4', 't-near-5']);
    // Three to the east edge, then (the south edge being right there) back past the first.
    expect(made.map((i) => 'rect' in i && i.rect[0])).toEqual([12, 13, 14, 10]);
    for (const i of made) expect(i).toMatchObject({ kind: 'target', hp: 75, bunker: true });
    expect(m.selected).toBe('t-near-5');
    m.undo();
    expect(m.item('t-near-5')).toBeUndefined();
    m.select('c');
    expect(m.duplicateSelected()).toMatchObject({ rect: [3, 1, 2, 2], stand: [6, 4] });
    expect(m.item('c')).toMatchObject({ rect: [1, 1, 2, 2], stand: [4, 4] });
  });

  it('an edge preset paints that side, read clockwise', () => {
    const m = new EditorModel(newBlock());
    m.applyEdgePreset('n', 'RGGGGGGGGGGGGGW');
    expect(m.block.ground[0]).toBe('RGGGGGGGGGGGGGW');
    // The south edge reads east→west, so the same preset comes out reversed on the row.
    m.applyEdgePreset('s', 'RGGGGGGGGGGGGGW');
    expect(m.block.ground[14]).toBe('WGGGGGGGGGGGGGR');
  });

  it('places with defaults, snaps moves, renames levers along', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'gate';
    const gate = m.place(7.6, 5.1);
    m.placeKind = 'lever';
    const lever = m.place(4, 6);
    expect(lever.kind === 'lever' && lever.target).toBe(gate.id);
    m.renameItem(gate.id, 'main-gate');
    const l = m.item(lever.id);
    expect(l?.kind === 'lever' && l.target).toBe('main-gate');
    m.moveItemTo(lever.id, 3.3, 9.8);
    expect(m.item(lever.id)).toMatchObject({ at: [3.5, 10] });
  });

  it('preserves bushes and trenches when saving, previewing and rotating a block', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'bush';
    const bush = m.place(5, 5);
    m.placeKind = 'trench';
    const trench = m.place(10, 10);
    const parsed = parseBlock(blockToJson(m.block));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const preview = blockToPreviewMap(parsed.block, {
      id: 'preview',
      nameKey: 'preview',
      budget: 0,
    });
    expect(preview.concealment).toMatchObject([
      { id: bush.id, kind: 'bush' },
      { id: trench.id, kind: 'trench' },
    ]);
  });

  it('paints trenches as ground and stacks mist once per stroke', () => {
    const m = new EditorModel(newBlock());
    m.paintKind = 'T';
    m.paint(4, 6);
    m.paint(5, 6);
    m.paintKind = 'mist';
    m.beginGesture();
    m.paint(4, 6);
    m.paint(5, 6);
    m.paint(4, 6);
    m.endGesture();
    m.paint(4, 6);
    expect(m.block.ground[6]?.slice(4, 6)).toBe('TT');
    expect(m.block.mist?.[6]?.slice(4, 6)).toBe('21');
    m.undo();
    expect(m.block.mist?.[6]?.slice(4, 6)).toBe('11');
    m.redo();
    const parsed = parseBlock(blockToJson(m.block));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const oriented = orientBlock(parsed.block, 1);
    expect(oriented.mist?.[4]?.[8]).toBe('2');
    const preview = blockToPreviewMap(oriented, { id: 'preview', nameKey: 'preview', budget: 0 });
    expect(preview.concealment).toMatchObject([{ kind: 'trench', painted: true }]);
    expect(preview.mist).toHaveLength(2);
    m.paintKind = 'eraseMist';
    m.paint(4, 6);
    expect(m.block.mist?.[6]?.slice(4, 6)).toBe('01');
    expect(m.block.ground[6]?.slice(4, 6)).toBe('TT');
  });

  it('a drag is one undo step; undo/redo walk history', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'rally';
    const s = m.place(5, 5); // also starts a squad: one undo step with the point
    m.beginGesture();
    m.moveItemTo(s.id, 6, 5);
    m.moveItemTo(s.id, 7, 5);
    m.moveItemTo(s.id, 8, 5);
    m.endGesture();
    expect(m.item(s.id)).toMatchObject({ at: [8, 5] });
    m.undo();
    expect(m.item(s.id)).toMatchObject({ at: [5, 5] });
    m.undo();
    expect(m.item(s.id)).toBeUndefined();
    expect(m.block.groups).toEqual([]);
    expect(m.selected).toBeNull();
    m.redo();
    m.redo();
    expect(m.item(s.id)).toMatchObject({ at: [8, 5] });
  });

  it('hit-tests points over rects and rotates the selection', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'wall';
    const wall = m.place(7, 7);
    m.placeKind = 'turret';
    const t = m.place(7, 7);
    expect(m.hitTest(7.1, 7.1)?.id).toBe(t.id);
    expect(m.hitTest(6.2, 7)?.id).toBe(wall.id);
    m.select(wall.id);
    m.rotateSelected();
    expect(m.item(wall.id)).toMatchObject({ rect: [6.75, 6.25, 0.5, 2] });
    m.select(t.id);
    m.rotateSelected();
    expect(m.item(t.id)).toMatchObject({ facing: 135 });
  });

  it('turns the meeting table and its footprint together without stretching the art', () => {
    const m = new EditorModel(newBlock());
    const table = m.addItem({
      kind: 'cover',
      material: 'furniture',
      prop: 'meeting_table',
      facing: 90,
      rect: [4, 6, 3, 1],
    });
    for (const facing of [180, 270, 0, 90]) {
      m.rotateSelected();
      const it = m.item(table.id);
      if (it?.kind !== 'cover' || !it.prop) throw new Error('Missing table');
      expect(it.facing).toBe(facing);
      const [x, y, w, h] = it.rect;
      expect(propArtLayout({ prop: it.prop, rect: { x, y, w, h }, facing })).toMatchObject({
        x: 5.5,
        y: 6.5,
        width: 3,
        height: 1,
      });
    }
    expect(m.item(table.id)).toEqual(table);
    m.undo();
    expect(m.item(table.id)).toMatchObject({ rect: [5, 5, 1, 3], facing: 0 });
  });

  it('turns solid props from the facing implied by the original rectangle', () => {
    const m = new EditorModel(newBlock());
    const stairs = m.addItem({ kind: 'wall', prop: 'stairs', rect: [4, 6, 3, 1] });
    m.rotateSelected();
    expect(m.item(stairs.id)).toMatchObject({ rect: [5, 5, 1, 3], facing: 90 });
  });

  it('the budget slider decides what spawns, cached per block and budget', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'rally';
    m.place(3, 3); // a new squad: two riflemen (priorities 1 and 2)
    m.placeKind = 'turret';
    const t = m.place(9, 3);
    const g = m.block.groups[0]!.id;
    expect(m.spend().spawned.has(`${g}#0`)).toBe(true);
    m.budget = 0;
    expect([...m.spend().spawned].some((id) => id.includes('#') || id === t.id)).toBe(false);
    expect(m.spend()).toBe(m.spend());
    m.budget = m.totalCost();
    expect(m.spend().spawned.has(t.id)).toBe(true);
    expect(m.spend().spawned.has(`${g}#1`)).toBe(true);
  });

  it('squads: rally points join the active squad; rename and delete carry their points', () => {
    const m = new EditorModel(newBlock());
    m.placeKind = 'rally';
    const a = m.place(3, 3);
    const b = m.place(6, 3);
    expect(m.block.groups).toHaveLength(1);
    expect(a.group).toBe(b.group);
    m.renameGroup(a.group!, 'nest');
    expect(m.item(a.id)?.group).toBe('nest');
    m.addGroup();
    const c = m.place(10, 3);
    expect(c.group).not.toBe('nest');
    m.deleteGroup('nest');
    expect(m.item(a.id)).toBeUndefined();
    expect(m.item(c.id)).toBeDefined();
  });
});

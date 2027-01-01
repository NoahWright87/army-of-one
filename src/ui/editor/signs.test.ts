import { describe, expect, it } from 'vitest';
import { blockToJson, newBlock, parseBlock, type BlockItem } from '../../gen/block';
import { blockToPreviewMap } from '../../gen/preview';
import { scenarioMap } from '../../gen/scenario';
import { EditorModel } from './editor-model';
import { toggleTag } from './sign-markup';

const scenario = () => {
  const m = new EditorModel({ ...newBlock('s', 'S', 12, 12), kind: 'scenario' });
  m.placeKind = 'spawn';
  m.place(1.5, 10.5);
  return m;
};

describe('signs', () => {
  it('keep their text and frame through save, move, undo and Play', () => {
    const m = scenario();
    const a = m.addItem({ kind: 'prop', rect: [2, 2, 1, 1], image: 'sign_post_wood' });
    m.updateItem(a.id, { sign: { text: '[gold]Halt![/]' } });
    const b = m.addItem({
      kind: 'prop',
      rect: [6, 2, 1, 1],
      image: 'sign_plate',
      sign: { text: 'Mess hall', frame: 'clipboard' },
    });
    m.addItem({ kind: 'prop', rect: [8, 2, 1, 1], image: 'sign_post_plain' });
    m.moveItemTo(b.id, 4, 4);
    m.undo();
    const res = parseBlock(blockToJson(m.block));
    if (!res.ok) throw new Error(res.key);
    expect(res.block).toEqual(m.block);
    const map = scenarioMap(res.block, 'draft')!;
    const cs = map.ground!.cellSize;
    expect(map.scenery).toHaveLength(3);
    expect(map.signs).toMatchObject([
      { kind: 'wood', text: '[gold]Halt![/]', x: 2.5 * cs, y: 2.5 * cs },
      { kind: 'plate', text: 'Mess hall', frame: 'clipboard', x: 6.5 * cs, y: 2.5 * cs },
    ]);
  });

  it('say nothing in a level block', () => {
    const block = newBlock();
    block.items.push({
      id: 'x',
      priority: 0,
      kind: 'prop',
      rect: [2, 2, 1, 1],
      image: 'sign_post_wood',
      sign: { text: 'Hi' },
    });
    expect(blockToPreviewMap(block, { id: 'p', nameKey: 'p' }).signs).toBeUndefined();
  });

  it('are refused when the file is wrong', () => {
    const ok = (sign: unknown) => {
      const m = scenario();
      const item = { id: 'x', priority: 0, kind: 'prop', rect: [2, 2, 1, 1] };
      m.block.items.push({ ...item, image: 'sign_plate', sign } as BlockItem);
      return parseBlock(blockToJson(m.block)).ok;
    };
    expect(ok({ text: 'Hi' })).toBe(true);
    expect(ok({ text: 3 })).toBe(false);
    expect(ok({ text: 'Hi', frame: 'gilded' })).toBe(false);
  });

  it('the size and color buttons put a tag on and take it off', () => {
    const on = toggleTag('go left now', 3, 7, 'red');
    expect(on.text).toBe('go [red]left[/red] now');
    expect(toggleTag(on.text, on.from, on.to, 'red')).toEqual({
      text: 'go left now',
      from: 3,
      to: 7,
    });
    const all = toggleTag('go', 2, 2, 'big');
    expect(all.text).toBe('[big]go[/big]');
    expect(toggleTag(all.text, 0, 0, 'big').text).toBe('go');
  });
});

/** ([D314]) The editor's Height layer: painted, saved, and working in the battle. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { blockToJson, newBlock, parseBlock, type BlockDef } from '../../gen/block';
import { scenarioContent, scenarioCellSize } from '../../gen/scenario';
import { heightAt } from '../../sim/world/elevation';
import { cliffsOf } from '../../sim/world/height-map';
import { EditorModel } from './editor-model';

const scenario = (): BlockDef => ({ ...newBlock('hills', 'Hills', 16, 12), kind: 'scenario' });

describe('painting heights', () => {
  it('a hill and a pit are in the map, at the height painted', () => {
    const m = new EditorModel(scenario());
    m.paintSteps = 3;
    expect(m.paintHeight(4, 5)).toBe(true);
    expect(m.paintHeight(4, 5)).toBe(false); // already
    m.paintSteps = -1.5;
    m.paintHeight(9, 5);
    expect(m.paintHeight(-1, 0)).toBe(false);
    const map = scenarioContent(m.block, 'x');
    const cs = scenarioCellSize(m.block);
    const at = (c: number, r: number) =>
      heightAt(map, DEFAULT_TUNING.elevation, { x: (c + 0.5) * cs, y: (r + 0.5) * cs });
    expect(at(4, 5)).toBeCloseTo(3 * DEFAULT_TUNING.elevation.step);
    expect(at(9, 5)).toBeCloseTo(-1.5 * DEFAULT_TUNING.elevation.step);
    expect(at(0, 0)).toBe(0);
    expect(cliffsOf(map.heights).walls.length).toBeGreaterThan(0);
  });

  it('can be undone, saved, loaded and resized; level again, nothing is left of it', () => {
    const m = new EditorModel(scenario());
    m.paintSteps = 2;
    m.paintHeight(1, 1);
    const saved = parseBlock(blockToJson(m.block));
    expect(saved.ok && saved.block.heights).toEqual(m.block.heights);
    m.resize(m.cols + 3, m.rows + 2);
    expect(m.block.heights!.length).toBe(m.rows);
    expect(m.block.heights!.every((r) => r.length === m.cols)).toBe(true);
    expect(m.block.heights![1]![1]).toBe('4');
    m.paintSteps = 0;
    m.paintHeight(1, 1);
    expect(m.block.heights).toBeUndefined();
    m.undo();
    expect(m.block.heights![1]![1]).toBe('4');
  });

  it('a file with a wrong size or unknown heights is refused', () => {
    const b = scenario();
    const rows = b.ground.map((r) => '.'.repeat(r.length));
    const load = (heights: string[]) => parseBlock(blockToJson({ ...b, heights })).ok;
    expect(load(rows)).toBe(true);
    expect(load(rows.slice(1))).toBe(false);
    expect(load(rows.map((r) => r.replace('.', 'z')))).toBe(false);
  });
});

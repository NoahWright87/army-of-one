import { describe, expect, it } from 'vitest';
import { namedStamps, propStamp, stampRect } from './piece-shapes';
import { propImage } from '../../content/props';
import baked from '../../content/baked-props.json';
import { BLOCK_CELLS } from '../../content/ground';
import { BLOCK_TUNING, DEFAULT_TUNING, withTuning } from '../../content/tuning';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { createWorld, spawnSoldier, step } from '../../sim/sim';
import { validateMap } from '../../sim/world/map';
import { EditorModel } from './editor-model';
import { blockToJson, newBlock, parseBlock, validateBlock, type BlockDef } from '../../gen/block';
import { blockToPreviewMap } from '../../gen/preview';
import { scenarioMap } from '../../gen/scenario';
import { layoutToBlock, scenarioPreviewMap } from '../../gen/scenario-layout';
import { scenarioTemplate } from '../../gen/scenario-templates';
import { orientBlock } from '../../gen/transform';

const keys = (b: BlockDef) => validateBlock(b).map((p) => p.key);

describe('blocks and scenarios share one document', () => {
  it('offers the baked props and keeps cover and solid footprints through save and play', () => {
    expect([...namedStamps].sort()).toEqual([...baked].sort());
    const m = new EditorModel({ ...newBlock('s', 'S', 15, 15), kind: 'scenario', cellSize: 48 });
    m.placeKind = 'spawn';
    m.place(1.5, 1.5);
    for (const key of ['sofa', 'stairs'] as const) {
      const image = propImage(key);
      const rect = stampRect(image, { x: key === 'sofa' ? 5 : 10, y: 7 }, 48, { x: 15, y: 15 });
      m.addItem(propStamp(image, rect));
    }
    const res = parseBlock(blockToJson(m.block));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const map = scenarioMap(res.block, 'draft')!;
    expect(map.cover).toContainEqual(
      expect.objectContaining({
        prop: 'sofa',
        material: 'furniture',
        facing: 90,
        rect: { x: 184, y: 316, w: 112, h: 40 },
      }),
    );
    const stairs = { x: 450, y: 240, w: 60, h: 192 };
    expect(map.props).toContainEqual({ prop: 'stairs', rect: stairs, facing: 90 });
    expect(map.walls).toContainEqual(stairs);
    expect(() => validateMap(map)).not.toThrow();
  });

  it('only blocks must be the level size; scenarios need a spawn instead', () => {
    const odd = newBlock('odd', 'Odd', 20, 9);
    expect(keys(odd)).toContain('editor.problem.groundSize');
    const scenario: BlockDef = { ...odd, kind: 'scenario' };
    expect(keys(scenario)).toEqual(['editor.problem.noSpawn']);
    scenario.items.push({ id: 'spawn-1', priority: 0, kind: 'spawn', at: [3.5, 4.5] });
    expect(keys(scenario)).toEqual([]);
    scenario.ground = scenario.ground.map((r, y) => (y === 4 ? 'WWWWW' + r.slice(5) : r));
    expect(keys(scenario)).toEqual(['editor.problem.spawnBlocked']);
  });

  it('a scenario of any size round-trips through JSON and plays as is', () => {
    const m = new EditorModel({ ...newBlock('s', 'S', 7, 5), kind: 'scenario' });
    m.placeKind = 'spawn';
    m.place(1.5, 3.5);
    m.addItem({ kind: 'raised', rect: [3, 0, 2, 2] });
    m.addItem({ kind: 'hill', rect: [0, 0, 3, 2] });
    m.addItem({ kind: 'prop', rect: [5, 3, 1, 1], image: 'hub_banner' });
    m.addItem({ kind: 'ladder', rect: [3, 2, 1, 1], bottom: [0.5, 0.9], top: [0.5, 0.1] });
    m.placeKind = 'turret';
    m.place(6, 1);
    const res = parseBlock(blockToJson(m.block));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.block).toEqual(m.block);
    const map = scenarioMap(res.block, 'draft')!;
    const cs = BLOCK_TUNING.cellSize;
    expect(() => validateMap(map)).not.toThrow();
    expect([map.width, map.height]).toEqual([7 * cs, 5 * cs]);
    expect(map.spawnPoints[0]!.position).toEqual({ x: 1.5 * cs, y: 3.5 * cs });
    expect(map.raisedGround).toEqual([{ x: 3 * cs, y: 0, w: 2 * cs, h: 2 * cs }]);
    expect(map.hills).toEqual([{ rect: { x: 0, y: 0, w: 3 * cs, h: 2 * cs } }]);
    expect(map.scenery).toHaveLength(1);
    expect(map.ladders).toHaveLength(1);
    // No budget: a priority-1 turret spawns anyway.
    expect(map.turrets).toHaveLength(1);
  });

  it('(#37) a mission’s pieces work in Play: lever and gate, target, squad, flag with a spawn', () => {
    const m = new EditorModel({ ...newBlock('m', 'M', 12, 12), kind: 'scenario' });
    m.placeKind = 'spawn';
    m.place(2.5, 10.5);
    m.placeKind = 'gate';
    const gate = m.place(6, 6);
    m.placeKind = 'lever';
    const lever = m.place(2.5, 10.5);
    m.placeKind = 'capture';
    const flag = m.place(9, 3);
    m.addItem({ kind: 'target', rect: [9, 9, 1, 1], hp: 50 });
    m.placeKind = 'rally';
    m.place(2, 2);
    expect(keys(m.block)).toEqual([]);

    // Saving keeps every id and the lever's link.
    const res = parseBlock(blockToJson(m.block));
    expect(res.ok && res.block).toEqual(m.block);

    const map = scenarioMap(m.block, 'draft')!;
    expect(() => validateMap(map)).not.toThrow();
    expect(map.objectives?.some((o) => o.target)).toBe(true);
    expect(map.squads?.[0]?.members.length).toBeGreaterThan(0);
    const point = map.capturePoints!.find((c) => c.id.endsWith(flag.id))!;
    expect(map.spawnPoints.some((s) => s.capturePointId === point.id)).toBe(true);

    // Play it: the player spawns by the lever and pulls it.
    const w = createWorld(map, withTuning(DEFAULT_TUNING, { ai: { enabled: false } }));
    const id = spawnSoldier(w, map.spawnPoints[0]!.id);
    const gateOpen = () => w.state.gates.find((g) => g.id.endsWith(gate.id))!.open;
    expect(gateOpen()).toBe(false);
    step(w, new Map([[id, { ...IDLE_INPUT, interact: true }]]));
    for (let i = 0; i < 120; i++) step(w, new Map([[id, IDLE_INPUT]]));
    expect(gateOpen()).toBe(true);

    // Without its gate the lever is flagged; undo brings the gate back.
    m.selected = gate.id;
    m.deleteSelected();
    expect(validateBlock(m.block)).toMatchObject([
      { key: 'editor.problem.leverTarget', itemId: lever.id },
    ]);
    m.undo();
    expect(keys(m.block)).toEqual([]);
  });

  it.each(['hq', 'basic-training'] as const)(
    'the %s template plays the same map in the new format',
    (name) => {
      const layout = scenarioTemplate(name);
      const res = parseBlock(blockToJson(layoutToBlock(layout, name, name)));
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(validateBlock(res.block)).toEqual([]);
      expect(scenarioMap(res.block, 'draft')).toEqual(scenarioPreviewMap(layout, 'draft'));
    },
  );

  it('blocks can use the scenario pieces too, and they turn with the block', () => {
    const b = newBlock();
    b.items.push(
      { id: 'deck', priority: 0, kind: 'raised', rect: [4, 4, 3, 2] },
      {
        id: 'ladder',
        priority: 0,
        kind: 'ladder',
        rect: [7, 4, 1, 2],
        bottom: [0.5, 1],
        top: [0.5, 0],
      },
      { id: 'sign', priority: 0, kind: 'prop', rect: [2, 2, 1, 1], image: 'hub_banner' },
      { id: 'in', priority: 0, kind: 'entrance', at: [7.5, 14.5] },
    );
    expect(validateBlock(b)).toEqual([]);
    const map = blockToPreviewMap(b, { id: 'p', nameKey: 'p' });
    expect(() => validateMap(map)).not.toThrow();
    expect(map.raisedGround).toHaveLength(1);
    const cs = BLOCK_TUNING.cellSize;
    expect(map.ladders).toEqual([
      { id: 'ladder', bottom: { x: 7.5 * cs, y: 6 * cs }, top: { x: 7.5 * cs, y: 4 * cs } },
    ]);
    // A quarter turn: the ladder's ends turn with it (its bottom was south, now west).
    const turned = orientBlock(b, 1).items.find((i) => i.id === 'ladder');
    expect(turned).toMatchObject({
      rect: [BLOCK_CELLS - 6, 7, 2, 1],
      bottom: [0, 0.5],
      top: [1, 0.5],
    });
  });

  it('resizing keeps the corner and refuses to cut things off', () => {
    const m = new EditorModel({ ...newBlock('s', 'S', 6, 6), kind: 'scenario' });
    m.addItem({ kind: 'wall', rect: [4, 4, 2, 1] });
    expect(m.resize(5, 8)).toBe(false);
    expect(m.resize(10, 8)).toBe(true);
    expect([m.cols, m.rows]).toEqual([10, 8]);
    expect(m.block.ground[7]).toBe('G'.repeat(10));
    m.undo();
    expect([m.cols, m.rows]).toEqual([6, 6]);
  });
});

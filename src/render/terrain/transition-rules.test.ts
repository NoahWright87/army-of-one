import { describe, expect, it } from 'vitest';
import {
  canonicalMask,
  TRANSITION_MASKS,
  terrainEdges,
  terrainSurfaceRows,
  transitionDistance,
  isPaintedRect,
  N,
  E,
  S,
  W,
  NW,
  NE,
  SW,
  SE,
} from './transition-rules';
describe('automatic terrain transitions', () => {
  it('reduces all eight-neighbour layouts to 47 reusable edge/corner shapes', () => {
    expect(TRANSITION_MASKS).toHaveLength(47);
    expect(canonicalMask(N | NW | NE)).toBe(N);
    expect(canonicalMask(NW | SE)).toBe(NW | SE);
    for (let mask = 0; mask < 256; mask++)
      expect(canonicalMask(canonicalMask(mask))).toBe(canonicalMask(mask));
  });
  it('has no seam inside a single material or at an unknown map boundary', () => {
    const rows = Object.freeze(['GGG', 'GGG', 'GGG']);
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) expect(terrainEdges(rows, x, y)).toEqual([]);
    expect(terrainEdges(rows, -1, 0)).toEqual([]);
  });
  it('selects actual neighbouring materials in a stable order at multi-terrain junctions', () => {
    const rows = Object.freeze(['GXC', 'GRC', 'GGG']);
    expect(terrainEdges(rows, 1, 1)).toEqual([
      { kind: 'G', mask: S | W, style: 'surface-spill' },
      { kind: 'C', mask: E, style: 'paving-joint' },
      { kind: 'X', mask: N, style: 'wall' },
    ]);
    expect(rows).toEqual(['GXC', 'GRC', 'GGG']);
  });
  it('gives an isolated diagonal a rounded outer corner and a paired edge an inner corner', () => {
    expect(transitionDistance(NW, 0.04, 0.04, 'natural')).toBeGreaterThan(0);
    expect(transitionDistance(NW, 0.18, 0.18, 'natural')).toBeLessThan(0);
    expect(transitionDistance(N | W, 0.2, 0.2, 'natural')).toBeGreaterThan(0);
    for (const style of ['natural', 'shore', 'hard', 'rock'] as const)
      for (const mask of TRANSITION_MASKS) {
        expect(transitionDistance(mask, 0.5, 0.5, style)).toBeLessThan(0);
        expect(Number.isFinite(transitionDistance(mask, 0, 0, style))).toBe(true);
      }
  });
  it('uses banks on water, straight built edges and rock rims without changing tile kinds', () => {
    expect(terrainEdges(['GGG', 'GWG', 'GGG'], 1, 1)).toEqual([
      { kind: 'G', mask: N | E | S | W, style: 'shore' },
    ]);
    expect(terrainEdges(['KKK', 'KGK', 'KKK'], 1, 1)[0]?.style).toBe('rock');
    expect(terrainEdges(['BBB', 'BWB', 'BBB'], 1, 1)[0]?.style).toBe('hard');
  });
  it('keeps pavement shorelines square and gives both materials a waterline', () => {
    for (const kind of ['C', 'R']) {
      expect(terrainEdges([kind.repeat(2), 'WW'], 0, 1)).toEqual([
        { kind, mask: N, style: 'paved-shore' },
      ]);
    }
    expect(transitionDistance(N | W, 0.09, 0.09, 'paved-shore')).toBe(
      transitionDistance(N | W, 0.09, 0.09, 'hard'),
    );
  });
  it('feathers soil onto pavement without painting pavement back over the soil', () => {
    for (const soil of ['S', 'D', 'G'])
      for (const pavement of ['R', 'C']) {
        const rows = [soil.repeat(2), pavement.repeat(2)];
        expect(terrainEdges(rows, 0, 0)).toEqual([]);
        expect(terrainEdges(rows, 0, 1)).toEqual([{ kind: soil, mask: N, style: 'surface-spill' }]);
      }
    expect(transitionDistance(N, 0.5, 0.24, 'surface-spill')).toBeGreaterThan(0);
    expect(transitionDistance(N, 0.5, 0.5, 'surface-spill')).toBeLessThan(0);
  });
  it('feathers winter and desert ground and gives ice a frost rim on open water', () => {
    expect(terrainEdges(['II', 'WW'], 0, 1)).toEqual([{ kind: 'I', mask: N, style: 'ice-bank' }]);
    expect(terrainEdges(['NN', 'II'], 0, 1)).toEqual([
      { kind: 'N', mask: N, style: 'surface-spill' },
    ]);
    expect(terrainEdges(['SS', 'HH'], 0, 1)).toEqual([
      { kind: 'S', mask: N, style: 'surface-spill' },
    ]);
    expect(terrainEdges(['HH', 'RR'], 0, 1)).toEqual([
      { kind: 'H', mask: N, style: 'surface-spill' },
    ]);
    expect(terrainEdges(['NN', 'RR'], 0, 1)).toEqual([
      { kind: 'N', mask: N, style: 'surface-spill' },
    ]);
    expect(terrainSurfaceRows(['NOON', 'HOOH'])).toEqual(['NNNN', 'HHHH']);
  });
  it('draws a square raised wall edge over flat and built ground', () => {
    for (const ground of ['C', 'R', 'B', 'T', 'W'])
      expect(terrainEdges(['XX', ground.repeat(2)], 0, 1)).toEqual([
        { kind: 'X', mask: N, style: 'wall' },
      ]);
    expect(transitionDistance(N | W, 0.18, 0.18, 'wall')).toBeLessThan(0);
    expect(transitionDistance(N, 0.5, 0.09, 'wall')).toBeGreaterThan(0);
    expect(transitionDistance(N, 0.5, 0.09, 'hard')).toBeLessThan(0);
  });
  it('selects a natural bank on every side and around a diagonal corner', () => {
    expect(terrainEdges(['GGG', 'GWG', 'GGG'], 1, 1)).toEqual([
      { kind: 'G', mask: N | E | S | W, style: 'shore' },
    ]);
    expect(terrainEdges(['GWW', 'WWW', 'WWW'], 1, 1)).toEqual([
      { kind: 'G', mask: NW, style: 'shore' },
    ]);
  });
  it('infers dirt and sand through connected bushes without changing painted cells', () => {
    const rows = Object.freeze(['DUUUUS', 'DUUUUS', 'DUUUUS']);
    expect(terrainSurfaceRows(rows)).toEqual(['DDDSSS', 'DDDSSS', 'DDDSSS']);
    expect(rows[1]).toBe('DUUUUS');
    expect(terrainSurfaceRows(['WUW'])).toEqual(['WGW']);
    const dirt = terrainSurfaceRows(['DDD', 'DUD', 'DDD']);
    expect(terrainEdges(dirt, 1, 0)).toEqual([]);
  });
  it('only suppresses duplicate terrain rectangles when the entire rect is painted', () => {
    const ground = { cellSize: 64, rows: ['WWGG', 'WWKX'] };
    expect(isPaintedRect(ground, { x: 0, y: 0, w: 128, h: 128 }, ['W'])).toBe(true);
    expect(isPaintedRect(ground, { x: 128, y: 64, w: 128, h: 64 }, ['K', 'X'])).toBe(true);
    expect(isPaintedRect(ground, { x: 0, y: 0, w: 192, h: 128 }, ['W'])).toBe(false);
    expect(isPaintedRect(ground, { x: 1, y: 0, w: 64, h: 64 }, ['W'])).toBe(false);
    expect(isPaintedRect(undefined, { x: 0, y: 0, w: 64, h: 64 }, ['W'])).toBe(false);
  });
  it('has smooth periodic straight-edge joins between consecutive cells', () => {
    for (const style of ['natural', 'shore', 'rock'] as const)
      for (const t of [0.05, 0.15, 0.25, 0.4]) {
        expect(transitionDistance(N, 0, t, style)).toBeCloseTo(
          transitionDistance(N, 1, t, style),
          10,
        );
        expect(transitionDistance(W, t, 0, style)).toBeCloseTo(
          transitionDistance(W, t, 1, style),
          10,
        );
      }
    expect(canonicalMask(SW | S)).toBe(S);
  });
});

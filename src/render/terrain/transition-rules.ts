/** Neighbour-aware terrain edges. Presentation only: no map/collision data is changed. */
import { isGroundKind, type GroundKind } from '../../content/ground';

/** Water under land; built surfaces and obstacles over natural ground. */
export const TERRAIN_LAYERS: readonly GroundKind[] = [
  'W',
  'I',
  'H',
  'S',
  'D',
  'M',
  'G',
  'N',
  'R',
  'C',
  'K',
  'B',
  'T',
  'U',
  'O',
  'X',
];
const rank = (kind: GroundKind) => TERRAIN_LAYERS.indexOf(kind);
export const NEIGHBOURS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;
export const N = 1,
  E = 2,
  S = 4,
  W = 8,
  NW = 16,
  NE = 32,
  SE = 64,
  SW = 128;
const CORNERS = [
  [NW, N, W],
  [NE, N, E],
  [SE, S, E],
  [SW, S, W],
] as const;
export type EdgeStyle =
  | 'natural'
  | 'shore'
  | 'hard'
  | 'rock'
  | 'paved-shore'
  | 'wall'
  | 'surface-spill'
  | 'paving-joint'
  | 'ice-bank';

/** A diagonal contributes only when neither adjoining edge already covers that corner. */
export function canonicalMask(mask: number): number {
  let result = mask & 15;
  for (const [diagonal, a, b] of CORNERS)
    if (mask & diagonal && !(mask & (a | b))) result |= diagonal;
  return result;
}
export const TRANSITION_MASKS = [
  ...new Set(Array.from({ length: 256 }, (_, mask) => canonicalMask(mask))),
].sort((a, b) => a - b);
export function kindAt(rows: readonly string[], x: number, y: number): GroundKind | null {
  const kind = rows[y]?.[x];
  return kind !== undefined && isGroundKind(kind) ? kind : null;
}
export function isPaintedSurfaceFeature(kind: string | undefined): kind is 'U' | 'O' {
  return kind === 'U' || kind === 'O';
}

/** Infer the soil beneath surface details from the nearest natural ground. */
export function terrainSurfaceRows(rows: readonly string[]): readonly string[] {
  if (!rows.some((row) => /[UO]/.test(row))) return rows;

  const surfaces = rows.map((row) => [...row]);
  const queue: [number, number, string][] = [];
  const cardinal = NEIGHBOURS.slice(0, 4);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!isPaintedSurfaceFeature(row[x])) continue;
      for (const [dx, dy] of cardinal) {
        const soil = rows[y + dy]?.[x + dx];
        if (!isNaturalGround(soil)) continue;
        surfaces[y]![x] = soil;
        queue.push([x, y, soil]);
        break;
      }
    }
  });
  // Visit each feature cell once, in order of distance to a natural surface.
  for (let i = 0; i < queue.length; i++) {
    const [x, y, soil] = queue[i]!;
    for (const [dx, dy] of cardinal) {
      const row = surfaces[y + dy];
      if (!row || !isPaintedSurfaceFeature(row[x + dx])) continue;
      row[x + dx] = soil;
      queue.push([x + dx, y + dy, soil]);
    }
  }
  return surfaces.map((row) => row.join('').replace(/[UO]/g, 'G'));
}

function isPavement(kind: GroundKind): boolean {
  return kind === 'R' || kind === 'C';
}

export function isNaturalGround(
  kind: string | undefined,
): kind is 'G' | 'D' | 'M' | 'S' | 'H' | 'N' {
  return (
    kind === 'G' || kind === 'D' || kind === 'M' || kind === 'S' || kind === 'H' || kind === 'N'
  );
}

export function edgeStyle(kind: GroundKind, under: GroundKind): EdgeStyle | undefined {
  // Loose soil overlaps pavement. Drawing a reciprocal strip of pavement would leave
  // a straight line between the loose soil and the soil texture in the next cell.
  if (
    (isNaturalGround(kind) && isPavement(under)) ||
    (kind === 'S' && under === 'H') ||
    (kind === 'N' && under === 'I')
  )
    return 'surface-spill';
  if (rank(kind) <= rank(under) || (isPavement(kind) && isNaturalGround(under))) return undefined;
  if ((kind === 'I' || kind === 'N') && under === 'W') return 'ice-bank';
  if (isPavement(kind) && under === 'W') return 'paved-shore';
  if ((kind === 'C' && under === 'R') || (kind === 'B' && isPavement(under))) return 'paving-joint';
  if (kind === 'X') return 'wall';
  if (isPavement(kind) || kind === 'B') return 'hard';
  if (kind === 'K') return 'rock';
  return under === 'W' ? 'shore' : 'natural';
}
export interface TerrainEdge {
  kind: GroundKind;
  mask: number;
  style: EdgeStyle;
}
export function terrainEdges(rows: readonly string[], x: number, y: number): TerrainEdge[] {
  const under = kindAt(rows, x, y);
  if (!under) return [];
  const edges = new Map<GroundKind, TerrainEdge>();
  NEIGHBOURS.forEach(([dx, dy], i) => {
    const kind = kindAt(rows, x + dx, y + dy);
    if (!kind) return;
    const style = edgeStyle(kind, under);
    if (!style) return;
    const edge = edges.get(kind);
    if (edge) edge.mask |= 1 << i;
    else edges.set(kind, { kind, mask: 1 << i, style });
  });
  return [...edges.values()]
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .map((edge) => ({ ...edge, mask: canonicalMask(edge.mask) }));
}

/** Signed distance inside the foreground fringe, in cell units. The atlas uses this to
 * composite neighbouring textures and place surface details. */
export function transitionDistance(mask: number, x: number, y: number, style: EdgeStyle): number {
  const wall = style === 'wall';
  const joint = style === 'paving-joint';
  const hard = wall || joint || style === 'hard' || style === 'paved-shore';
  const width =
    style === 'surface-spill'
      ? 0.3
      : wall || style === 'rock'
        ? 0.14
        : joint
          ? 0.07
          : hard
            ? 0.045
            : 0.19;
  const rough = hard
    ? 0
    : (Math.sin(x * Math.PI * 10) * Math.sin(y * Math.PI * 6) +
        Math.sin((x * 11 - y * 9) * Math.PI * 2) * 0.35) *
      0.012;
  const t = width + rough;
  let d = -1;
  if (mask & N) d = Math.max(d, t - y);
  if (mask & E) d = Math.max(d, t - (1 - x));
  if (mask & S) d = Math.max(d, t - (1 - y));
  if (mask & W) d = Math.max(d, t - x);
  for (const [diagonal, a, b] of CORNERS) {
    const cx = b === W ? x : 1 - x,
      cy = a === N ? y : 1 - y;
    if (mask & diagonal) d = Math.max(d, hard ? Math.min(t - cx, t - cy) : t - Math.hypot(cx, cy));
    if (!hard && mask & a && mask & b) {
      const r = width * 0.8;
      d = Math.max(d, Math.min(t + r - cx, t + r - cy, Math.hypot(cx - t - r, cy - t - r) - r));
    }
  }
  return d;
}

/** Terrain-derived collision rectangles are already drawn by the ground layer. Explicit
 * authored geometry still uses its own visual, even if only partly aligned to the grid. */
export function isPaintedRect(
  ground: { cellSize: number; rows: readonly string[] } | undefined,
  rect: { x: number; y: number; w: number; h: number },
  kinds: readonly GroundKind[],
): boolean {
  if (!ground) return false;
  const { cellSize: cs, rows } = ground;
  if (
    ![rect.x, rect.y, rect.w, rect.h].every((n) => Number.isInteger(n / cs)) ||
    rect.w <= 0 ||
    rect.h <= 0
  )
    return false;
  for (let y = rect.y / cs; y < (rect.y + rect.h) / cs; y++)
    for (let x = rect.x / cs; x < (rect.x + rect.w) / cs; x++) {
      const kind = kindAt(rows, x, y);
      if (!kind || !kinds.includes(kind)) return false;
    }
  return true;
}

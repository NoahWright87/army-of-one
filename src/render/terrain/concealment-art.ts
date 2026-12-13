import { hash01 } from '../../sim/core/hash';
import type { ConcealmentArea } from '../../sim/world/map';
import { isPaintedSurfaceFeature, NEIGHBOURS } from './transition-rules';

const CARDINAL = NEIGHBOURS.slice(0, 4);

export interface ConcealmentPainter {
  fillRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    alpha: number,
    radius?: number,
  ): void;
  outlineRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    width: number,
    radius: number,
  ): void;
  circle(x: number, y: number, radius: number, color: number, alpha: number): void;
  polygon(points: readonly { x: number; y: number }[], color: number, alpha: number): void;
  line(ax: number, ay: number, bx: number, by: number, color: number, width: number): void;
}

/** World-space artwork shared by the battle renderer and the scenario editor. */
export function drawConcealment(painter: ConcealmentPainter, area: ConcealmentArea): void {
  const {
    id,
    kind,
    painted,
    rect: { x, y, w, h },
  } = area;
  if (kind === 'outcrop') return; // The ground grid supplies the rocks.
  if (painted) {
    painter.fillRect(x, y, w, h, 0x3f3028, 0.9);
  } else if (kind === 'trench') {
    painter.fillRect(x - 3, y - 3, w + 6, h + 6, 0x7c6348, 1, 6);
    painter.fillRect(x, y, w, h, 0x3f3028, 1, 4);
    if (w > 10 && h > 10) painter.outlineRect(x + 5, y + 5, w - 10, h - 10, 0x9b7652, 2, 4);
  } else {
    painter.fillRect(x, y, w, h, 0x293f28, 1, Math.min(12, w / 2, h / 2));
    const colors = [0x779250, 0x537141, 0x395a36];
    const count = Math.ceil((w * h) / 440);
    for (let i = 0; i < count; i++) {
      painter.circle(
        x + w * hash01(`${id}:${i}:x`),
        y + h * hash01(`${id}:${i}:y`),
        7 + (i % 9),
        colors[i % colors.length]!,
        0.8,
      );
    }
  }
}

export function drawTrenchRims(
  painter: ConcealmentPainter,
  rows: readonly string[],
  size: number,
  bounds = { left: 0, top: 0, right: rows[0]?.length ?? 0, bottom: rows.length },
): void {
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    painter.line(ax, ay, bx, by, 0x7c6348, 7);
    painter.line(ax, ay, bx, by, 0x9b7652, 2);
  };
  for (let y = bounds.top; y < bounds.bottom; y++) {
    const row = rows[y]!;
    for (let x = bounds.left; x < Math.min(row.length, bounds.right); x++) {
      if (row[x] !== 'T') continue;
      const left = x * size;
      const top = y * size;
      const right = left + size;
      const bottom = top + size;
      if (row[x - 1] !== 'T') edge(left, top, left, bottom);
      if (row[x + 1] !== 'T') edge(right, top, right, bottom);
      if (rows[y - 1]?.[x] !== 'T') edge(left, top, right, top);
      if (rows[y + 1]?.[x] !== 'T') edge(left, bottom, right, bottom);
    }
  }
}

function drawStone(
  painter: ConcealmentPainter,
  x: number,
  y: number,
  radius: number,
  seed: string,
): void {
  const rotation = hash01(seed) * Math.PI * 2;
  const edge = Array.from({ length: 5 }, (_, i) => {
    const angle = rotation + (i * Math.PI * 2) / 5;
    const size = radius * (0.8 + hash01(`${seed}:corner:${i}`) * 0.26);
    return { x: x + Math.cos(angle) * size, y: y + Math.sin(angle) * size * 0.81 };
  });
  const apex = { x: x - radius * 0.15, y: y - radius * 0.33 };
  painter.polygon(
    edge.map((point) => ({ x: point.x + radius * 0.15, y: point.y + radius * 0.27 })),
    0x272724,
    0.56,
  );
  painter.polygon(edge, 0x504f48, 1);
  edge.forEach((a, i) => {
    const b = edge[(i + 1) % edge.length]!;
    const light = a.y + b.y < 2 * y;
    painter.polygon([apex, a, b], light ? 0xa5a291 : 0x716f62, 1);
  });
}

/** Paint foliage and scattered stones over the soil, with open gaps at the edges. */
export function drawPaintedFeatures(
  painter: ConcealmentPainter,
  rows: readonly string[],
  size: number,
  bounds = { left: 0, top: 0, right: rows[0]?.length ?? 0, bottom: rows.length },
): void {
  const foliage = (x: number, y: number, radius: number, seed: string) => {
    const angle = hash01(seed) * Math.PI * 2;
    const dx = Math.cos(angle) * radius;
    const dy = Math.sin(angle) * radius;
    painter.circle(x + radius * 0.24, y + radius * 0.34, radius * 1.03, 0x18261b, 0.42);
    painter.circle(x, y, radius, 0x31482b, 0.98);
    painter.circle(x + dx * 0.45, y + dy * 0.45, radius * 0.66, 0x4b6535, 1);
    painter.circle(x - dx * 0.48, y - dy * 0.48, radius * 0.54, 0x587641, 1);
    painter.circle(x - dx * 0.48, y - dy * 0.48 - radius * 0.22, radius * 0.29, 0x799351, 0.85);
  };
  // One cell of padding lets foliage cross a scenario editor cache chunk boundary.
  for (let y = Math.max(0, bounds.top - 1); y < Math.min(rows.length, bounds.bottom + 1); y++) {
    const row = rows[y]!;
    for (let x = Math.max(0, bounds.left - 1); x < Math.min(row.length, bounds.right + 1); x++) {
      const kind = row[x];
      if (!isPaintedSurfaceFeature(kind)) continue;
      const rocky = kind === 'O';
      const clump = rocky
        ? (cx: number, cy: number, radius: number, seed: string) =>
            drawStone(painter, cx, cy, radius, seed)
        : foliage;
      const seed = `${rocky ? 'outcrop' : 'bush'}:${x}:${y}`;
      const cx = x + 0.43 + hash01(`${seed}:x`) * 0.14;
      const cy = y + 0.43 + hash01(`${seed}:y`) * 0.14;
      clump(cx * size, cy * size, size * 0.25, seed);
      if (
        !rocky &&
        row[x + 1] === kind &&
        rows[y + 1]?.[x] === kind &&
        rows[y + 1]?.[x + 1] === kind
      )
        clump((x + 1) * size, (y + 1) * size, size * 0.23, `${seed}:junction`);
      const count = rocky ? 3 : 5;
      for (let i = 0; i < count; i++) {
        const angle = ((i + hash01(`${seed}:${i}:angle`) * 0.65) * Math.PI * 2) / count;
        const offset = 0.2 + hash01(`${seed}:${i}:offset`) * 0.095;
        const radius = (0.13 + hash01(`${seed}:${i}:radius`) * 0.055) * size;
        clump(
          (cx + Math.cos(angle) * offset) * size,
          (cy + Math.sin(angle) * offset) * size,
          radius,
          `${seed}:${i}`,
        );
      }
      for (const [dx, dy] of CARDINAL) {
        const neighbour = rows[y + dy]?.[x + dx];
        const edgeSeed = `${seed}:${dx}:${dy}`;
        const tangent = (hash01(edgeSeed) - 0.5) * 0.48;
        if (neighbour === kind) {
          if (!rocky && dx + dy > 0)
            clump((x + 0.5 + dx * 0.5) * size, (y + 0.5 + dy * 0.5) * size, size * 0.18, edgeSeed);
        } else if (neighbour === 'G' || neighbour === 'D' || neighbour === 'S') {
          clump(
            (x + 0.5 + dx * 0.48 + dy * tangent) * size,
            (y + 0.5 + dy * 0.48 + dx * tangent) * size,
            size * 0.09,
            edgeSeed,
          );
          if (hash01(`${edgeSeed}:leaf`) > 0.35)
            clump(
              (x + 0.5 + dx * 0.57 + dy * tangent * 1.4) * size,
              (y + 0.5 + dy * 0.57 + dx * tangent * 1.4) * size,
              size * 0.042,
              `${edgeSeed}:leaf`,
            );
        }
      }
    }
  }
}

/**
 * Cuts a campaign map's coastline out of Natural Earth's land outlines (public domain):
 *   npx tsx tools/gen-coast.ts <ne_10m_land.geojson> > src/content/coasts/normandy.json
 * The file: https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_land.geojson
 */
import { readFileSync } from 'node:fs';
import { project } from '../src/content/coasts/projection';

/** Wider than what the campaign shows, so any screen shape is filled. West, south, east, north. */
const BOUNDS = [-6, 46.8, 4.5, 51.8] as const;

type Pt = [number, number];
interface Land {
  features: {
    geometry:
      { type: 'Polygon'; coordinates: Pt[][] } | { type: 'MultiPolygon'; coordinates: Pt[][][] };
  }[];
}

/** Sutherland–Hodgman against one side of the box. */
function clip(ring: Pt[], axis: 0 | 1, limit: number, keepAbove: boolean): Pt[] {
  const inside = (p: Pt) => (keepAbove ? p[axis] >= limit : p[axis] <= limit);
  return ring.flatMap((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length]!;
    const t = (limit - q[axis]) / (p[axis] - q[axis]);
    const cross: Pt = [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t];
    return [...(inside(p) !== inside(q) ? [cross] : []), ...(inside(p) ? [p] : [])];
  });
}

const land = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Land;
const rings = land.features.flatMap(({ geometry: g }) =>
  g.type === 'Polygon' ? g.coordinates : g.coordinates.flat(),
);
const [w, s, e, n] = BOUNDS;
const path = rings
  .map((r) => clip(clip(clip(clip(r, 0, w, true), 0, e, false), 1, s, true), 1, n, false))
  .filter((r) => r.length > 2)
  .map((r) => {
    const pts = r.map(([lon, lat]) => {
      const p = project(lon, lat);
      return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    });
    return `M${pts.filter((p, i) => p !== pts[i - 1]).join('L')}Z`;
  })
  .join('');
process.stdout.write(`${JSON.stringify({ path }, null, 2)}\n`);

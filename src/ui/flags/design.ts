/** Coordinates in a 150 × 100 field. Each region has a fixed emblem slot. */
type Region = [path: string, x: number, y: number, size: number];
interface Style {
  center: number;
  regions: Region[];
}
export const styles: Style[] = [
  { center: 75, regions: [['M0 0H150V100H0Z', 28, 25, 34]] },
  {
    center: 75,
    regions: [
      ['M0 0H75V100H0Z', 24, 50, 35],
      ['M75 0H150V100H75Z', 126, 50, 35],
    ],
  },
  {
    center: 75,
    regions: [
      ['M0 0H75V50H0Z', 28, 25, 36],
      ['M75 0H150V50H75Z', 122, 25, 36],
      ['M0 50H75V100H0Z', 28, 75, 36],
      ['M75 50H150V100H75Z', 122, 75, 36],
    ],
  },
  {
    center: 64,
    regions: [
      ['M0 0H150L112 50H0Z', 23, 25, 32],
      ['M0 50H112L150 100H0Z', 23, 75, 32],
    ],
  },
  { center: 51, regions: [['M0 0L150 50L0 100Z', 16, 50, 20]] },
  {
    center: 75,
    regions: [
      ['M0 0H50V80L0 100Z', 20, 44, 30],
      ['M50 0H100V80L75 100L50 80Z', 75, 13, 20],
      ['M100 0H150V100L100 80Z', 130, 44, 30],
    ],
  },
  {
    center: 75,
    regions: [
      ['M0 0H150L0 100Z', 28, 26, 36],
      ['M150 0V100H0Z', 122, 74, 36],
    ],
  },
];
export const marks = [
  '',
  '★',
  '◆',
  '⚡︎',
  '☠︎',
  '♜',
  '♛',
  '✦',
  '⚔︎',
  '☀︎',
  '☾',
  '♞',
  '⚓︎',
  '✚',
  '♥',
  '♠',
];
export const paints = [
  '#162437',
  '#205886',
  '#368fd4',
  '#70d5e5',
  '#fff7dc',
  '#ffca46',
  '#ed8334',
  '#ad293d',
  '#ed5161',
  '#ff9eb8',
  '#823da2',
  '#bd91ee',
  '#163e36',
  '#218563',
  '#92bf55',
  '#b5ab77',
  '#915739',
  '#101015',
  '#606978',
  '#c1ccd0',
];
export interface Badge {
  mark: number;
  ink: number;
}
export interface Flag {
  style: number;
  badge: Badge;
  fields: (Badge & { fill: number })[];
}
export function starter(): Flag {
  return {
    style: 2,
    badge: { mark: 1, ink: 5 },
    fields: [0, 13, 13, 0].map((fill) => ({ fill, mark: 0, ink: 4 })),
  };
}
function index(n: unknown, list: unknown[]): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < list.length;
}
function badge(value: unknown): Badge | null {
  const b = value as Badge;
  return index(b?.mark, marks) && index(b?.ink, paints) ? { mark: b.mark, ink: b.ink } : null;
}
/** Both storage and remote messages are untrusted. Only copy known palette indices. */
export function parseFlag(value: unknown): Flag | null {
  const f = value as Flag;
  const main = badge(f?.badge);
  if (!main || !index(f?.style, styles) || !Array.isArray(f.fields) || f.fields.length !== 4)
    return null;
  const fields: Flag['fields'] = [];
  for (const field of f.fields) {
    const b = badge(field);
    if (!b || !index(field.fill, paints)) return null;
    fields.push({ ...b, fill: field.fill });
  }
  return { style: f.style, badge: main, fields };
}
export function usedColors(f: Flag) {
  const colors = new Set<number>();
  for (const field of f.fields.slice(0, styles[f.style]!.regions.length)) {
    colors.add(field.fill);
    if (field.mark) colors.add(field.ink);
  }
  if (f.badge.mark) colors.add(f.badge.ink);
  return [...colors];
}

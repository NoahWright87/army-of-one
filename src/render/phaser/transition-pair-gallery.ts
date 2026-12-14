import { GROUND, GROUND_KINDS, type GroundKind } from '../../content/ground';
import { str, strDynamic, type StringKey } from '../../content/strings';
import {
  addPaintedBushes,
  addPaintedOutcrops,
  addPaintedTrenches,
  maskRects,
} from '../../gen/assemble';
import type { MapDef } from '../../sim/world/map';

const CELL = 64;
const COLS = 6;
const ROWS = 5;
export const TRANSITION_PAIRS_PER_PAGE = 4;

type Sample = { rows: readonly string[]; label: string };

export const TRANSITION_PAIRS = GROUND_KINDS.flatMap((first, i) =>
  GROUND_KINDS.slice(i + 1).map((second) => [first, second] as const),
);
export const TRANSITION_PAIR_PAGES = Math.ceil(TRANSITION_PAIRS.length / TRANSITION_PAIRS_PER_PAGE);

const names = (kind: GroundKind) => strDynamic(GROUND[kind].nameKey);

function pairSample([first, second]: readonly [GroundKind, GroundKind]): Sample {
  return {
    label: `${names(first)} / ${names(second)}`,
    rows: [
      first.repeat(6),
      first.repeat(6),
      second.repeat(3) + first.repeat(3),
      second.repeat(6),
      second.repeat(6),
    ],
  };
}

const concreteShowcase: readonly Sample[] = [
  pairSample(['C', 'W']),
  {
    label: str('gallery.transition.junction'),
    rows: ['GGCCCC', 'GGCCCC', 'GGCWWW', 'GWWWWW', 'WWWWWW'],
  },
  {
    label: str('gallery.transition.wallFloor'),
    rows: ['CCCCCC', 'CXXXCC', 'CCCXCC', 'CCCXCC', 'CCCCCC'],
  },
  {
    label: str('gallery.transition.crossing'),
    rows: ['GWWWWG', 'GWWWWG', 'RBBBBR', 'GWWWWG', 'GWWWWG'],
  },
];

const bushSample = (soil: 'G' | 'D', label: StringKey): Sample => ({
  label: str(label),
  rows: [
    soil.repeat(6),
    `${soil}UUU${soil.repeat(2)}`,
    `${soil}UUUU${soil}`,
    `${soil.repeat(2)}UU${soil.repeat(2)}`,
    soil.repeat(6),
  ],
});

const naturalShowcase: readonly Sample[] = [
  {
    label: str('gallery.transition.grassIsland'),
    rows: ['WWWWWW', 'WWGGWW', 'WWGGGW', 'WGGWWW', 'WWWWWW'],
  },
  {
    label: str('gallery.transition.grassBay'),
    rows: ['GGGGGG', 'GGWWGG', 'GGWWWG', 'GWWWWG', 'GWWWWG'],
  },
  bushSample('G', 'gallery.transition.bushGrass'),
  bushSample('D', 'gallery.transition.bushDirt'),
];

const rockShowcase: readonly Sample[] = [
  {
    label: str('gallery.transition.outcropGrass'),
    rows: ['GGGGGG', 'GOOGGG', 'GOOOGG', 'GGOOOG', 'GGGGGG'],
  },
  {
    label: str('gallery.transition.outcropSand'),
    rows: ['SSSSSS', 'SOOSSS', 'SOOOSS', 'SSOOOS', 'SSSSSS'],
  },
  {
    label: str('gallery.transition.outcropBush'),
    rows: ['GGGGGG', 'GUUOGG', 'GUUOOG', 'GGUOGG', 'GGGGGG'],
  },
  {
    label: str('gallery.transition.outcropWall'),
    rows: ['DDDDDD', 'DKKODD', 'DKOODD', 'DDOOOD', 'DDDDDD'],
  },
];

const pavementShowcase: readonly Sample[] = [
  {
    label: str('gallery.transition.sandConcrete'),
    rows: ['SSSSSS', 'SSSSSS', 'CCCSSS', 'CCCCCC', 'CCCCCC'],
  },
  {
    label: str('gallery.transition.sandRoad'),
    rows: ['RRRRRR', 'RRRRRR', 'SSSRRR', 'SSSSSS', 'SSSSSS'],
  },
  {
    label: str('gallery.transition.roadVerge'),
    rows: ['GGRRGG', 'GGRRGG', 'GGRRRG', 'DDDRRG', 'DDDRRG'],
  },
  {
    label: str('gallery.transition.pavingJoint'),
    rows: ['CCCRRR', 'CCCRRR', 'CCCCRR', 'WWWWWW', 'WWWWWW'],
  },
];

const desertShowcase: readonly Sample[] = [
  {
    label: str('gallery.transition.drySand'),
    rows: ['HHHHHH', 'HHHHHH', 'SSSHHH', 'SSSSSH', 'SSSSSS'],
  },
  {
    label: str('gallery.transition.desertTrack'),
    rows: ['SHRRHH', 'SHRRHH', 'SHRRRH', 'SSHRRH', 'SSHRRH'],
  },
  {
    label: str('gallery.transition.desertRocks'),
    rows: ['SSHHHH', 'SHOOKK', 'HHOOHK', 'HHOOHH', 'HHHHHH'],
  },
  {
    label: str('gallery.transition.desertWater'),
    rows: ['HHHHHH', 'HHSSHH', 'HSSSSH', 'SSWWSS', 'WWWWWW'],
  },
];

const winterShowcase: readonly Sample[] = [
  {
    label: str('gallery.transition.snowRoad'),
    rows: ['NNRRNN', 'NNRRNN', 'NNRRRN', 'NNNRRN', 'NNNRRN'],
  },
  {
    label: str('gallery.transition.snowIce'),
    rows: ['NNNNNN', 'NNNNNN', 'IIINNN', 'IIIIIN', 'IIIIII'],
  },
  {
    label: str('gallery.transition.frozenWater'),
    rows: ['NNIINN', 'NIIIIN', 'WIIIIW', 'WIIIWW', 'WWWWWW'],
  },
  {
    label: str('gallery.transition.snowRock'),
    rows: ['NNNNNN', 'NOOKNN', 'NOOKKN', 'NNKKKN', 'NNNNNN'],
  },
];

export const OUTCROP_GALLERY_PAGE = 2;
export const PAVEMENT_GALLERY_PAGE = 3;
export const DESERT_GALLERY_PAGE = 4;
export const WINTER_GALLERY_PAGE = 5;
const FEATURED_SAMPLES = [
  naturalShowcase,
  concreteShowcase,
  rockShowcase,
  pavementShowcase,
  desertShowcase,
  winterShowcase,
] as const;
export const TRANSITION_FEATURE_PAGES = FEATURED_SAMPLES.length;

export function transitionPairGallery(page: number) {
  const start = (page - TRANSITION_FEATURE_PAGES) * TRANSITION_PAIRS_PER_PAGE;
  const samples =
    FEATURED_SAMPLES[page] ??
    TRANSITION_PAIRS.slice(start, start + TRANSITION_PAIRS_PER_PAGE).map(pairSample);
  const pitchX = COLS + 1;
  const pitchY = ROWS + 1;
  const width = pitchX * 2 - 1;
  const height = pitchY * 2;
  const cells = Array.from({ length: height }, () => Array<string>(width).fill(' '));
  const captions = samples.map(({ rows, label }, i) => {
    const x = (i % 2) * pitchX;
    const y = Math.floor(i / 2) * pitchY;
    rows.forEach((row, dy) => {
      cells[y + dy]!.splice(x, COLS, ...row);
    });
    return { x: (x + COLS / 2) * CELL, y: (y + ROWS) * CELL + 8, text: label };
  });
  const concealment: NonNullable<MapDef['concealment']> = [];
  const rects = (kind: GroundKind) =>
    maskRects(width, height, CELL, (x, y) => cells[y]?.[x] === kind);
  addPaintedBushes(rects('U'), concealment);
  addPaintedOutcrops(rects('O'), concealment);
  addPaintedTrenches(rects('T'), concealment);
  const map: MapDef = {
    id: 'transition-pair-gallery',
    nameKey: 'map.gallery.name',
    width: width * CELL,
    height: height * CELL,
    spawnPoints: [],
    walls: [],
    water: [],
    concealment,
    ground: { cellSize: CELL, rows: cells.map((row) => row.join('')) },
  };
  return { map, captions };
}

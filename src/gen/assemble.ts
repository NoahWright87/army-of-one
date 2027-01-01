/**
 * Builds a playable `MapDef` from blocks laid out on a grid: the editor's Play map
 * (one block) and generated levels (many) both go through here.
 *
 * Layout: `cols` × `rows` blocks, row 0 at the top (north), over a grass staging strip where
 * the player's three spawns are. Each placed block contributes the things that spawned
 * (`spawned`); ids get the block's `prefix` so blocks never clash. Soldiers in one group form one
 * enemy squad (holding the group's capture point, if any); a block's ungrouped soldiers share a
 * squad. Capture points get a forward spawn just south of them. One flag objective goes at
 * `objective` (world units): capture it to win.
 */
import { defaultFacing, type PropKey } from '../content/props';
import { repairCaptureArrivals } from '../sim/world/spawn-points';
import { BLOCK_CELLS, GROUND, isGroundKind, type GroundKind } from '../content/ground';
import { BLOCK_TUNING } from '../content/tuning';
import type { Vec2 } from '../sim/core/vec';
import {
  borderWalls,
  type CapturePointDef,
  type CourseCue,
  type CoverDef,
  type PropPicture,
  type ConcealmentArea,
  type GateDef,
  type LadderDef,
  type LeverDef,
  type HillDef,
  type MapDef,
  type MapTrigger,
  type ObjectiveDef,
  type MineDef,
  type Rect,
  type SpawnArrival,
  type SpawnPointDef,
  type SquadDef,
  type TurretDef,
  type WallDef,
} from '../sim/world/map';
import type { ImageKey } from '../content/assets';
import { signpostOf, type SignDef } from '../content/sign-styles';
import { hash01 } from '../sim/core/hash';
import {
  type Side,
  MAX_MIST_COATS,
  isScenario,
  unitId,
  type BlockDef,
  type GateRule,
  type BlockItem,
  type CellPoint,
  type CellRect,
} from './block';

export interface PlacedBlock {
  /** Already oriented. */
  block: BlockDef;
  col: number;
  row: number;
  spawned: ReadonlySet<string>;
  /** Prepended to every id from this block ('' for a lone block). */
  prefix: string;
}

export interface AssembleOptions {
  id: string;
  nameKey: string;
  cols: number;
  rows: number;
  placed: readonly PlacedBlock[];
  objective: Vec2;
  /**
   * Where the player deploys: blocks' entrances, in world units. Empty or
   * missing: three spawns on the grass strip south of the blocks.
   */
  entrances?: readonly { position: Vec2; facing: number; arrival?: SpawnArrival }[];
}

export function assembleMap(opts: AssembleOptions): MapDef {
  const cs = BLOCK_TUNING.cellSize;
  const n = BLOCK_CELLS;
  const staging = BLOCK_TUNING.stagingCells;
  const width = opts.cols * n * cs;
  const height = (opts.rows * n + staging) * cs;

  // Ground: the blocks' rows side by side, then the staging strip.
  const groundRows: string[] = [];
  for (let br = 0; br < opts.rows; br++) {
    for (let r = 0; r < n; r++) {
      let line = '';
      for (let bc = 0; bc < opts.cols; bc++) {
        const pb = opts.placed.find((p) => p.row === br && p.col === bc);
        line += pb ? pb.block.ground[r]! : 'G'.repeat(n);
      }
      groundRows.push(line);
    }
  }
  for (let i = 0; i < staging; i++) groundRows.push('G'.repeat(opts.cols * n));

  const walls: Rect[] = [
    ...borderWalls(width, height, BLOCK_TUNING.borderThickness),
    // Rock and wall tiles are solid.
    ...solidRects(groundRows, cs),
  ];
  const cover: CoverDef[] = [];
  const concealment: ConcealmentArea[] = [];
  const gates: GateDef[] = [];
  const levers: LeverDef[] = [];
  const turrets: TurretDef[] = [];
  const mines: MineDef[] = [];
  const squads: SquadDef[] = [];
  const capturePoints: CapturePointDef[] = [];
  const spawnPoints: SpawnPointDef[] = opts.entrances?.length
    ? opts.entrances.map((e, i) => ({
        id: `entrance-${i}`,
        nameKey: 'spawn.block.entrance',
        position: e.position,
        facing: e.facing,
        kind: 'initial' as const,
        ...(e.arrival ? { arrival: e.arrival } : {}),
      }))
    : (['west', 'centre', 'east'] as const).map((k, i) => ({
        id: `spawn-${k}`,
        nameKey: `spawn.block.${k}`,
        position: { x: (width * (i + 1)) / 4, y: (opts.rows * n + staging / 2) * cs },
        facing: -Math.PI / 2,
        kind: 'initial' as const,
      }));

  const acc: Content = {
    ...emptyContent(),
    walls,
    cover,
    concealment,
    gates,
    levers,
    turrets,
    mines,
    squads,
    capturePoints,
    spawnPoints,
  };
  for (const pb of opts.placed) addBlockContent(pb, pb.col * n, pb.row * n, acc);
  addPaintedBushes(
    tileRects(groundRows, cs, (kind) => kind === 'U'),
    concealment,
  );
  addPaintedOutcrops(
    tileRects(groundRows, cs, (kind) => kind === 'O'),
    concealment,
  );
  addPaintedTrenches(
    tileRects(groundRows, cs, (kind) => kind === 'T'),
    concealment,
  );
  const mistBlocks = new Map(
    opts.placed
      .filter(({ block }) => block.mist)
      .map(({ col, row, block }) => [row * opts.cols + col, block.mist!]),
  );
  const mist = mistBlocks.size
    ? paintedMist(
        opts.cols * n,
        opts.rows * n,
        cs,
        (x, y) =>
          mistBlocks.get(Math.floor(y / n) * opts.cols + Math.floor(x / n))?.[y % n]?.[x % n],
      )
    : [];
  // The strip you start on is as high as the edge it leads to.
  const heights = Array.from({ length: opts.rows * n + staging }, (_, y) => {
    const row = Math.min(y, opts.rows * n - 1);
    let line = '';
    for (let bc = 0; bc < opts.cols; bc++) {
      const pb = opts.placed.find((p) => p.row === Math.floor(row / n) && p.col === bc);
      line += pb?.block.heights?.[row % n] ?? '.'.repeat(n);
    }
    return line;
  });
  capturePoints.push({
    id: 'blk-objective',
    nameKey: 'capture.block.objective',
    position: opts.objective,
    objective: true,
  });

  return repairCaptureArrivals({
    id: opts.id,
    nameKey: opts.nameKey,
    width,
    height,
    ground: { cellSize: cs, rows: groundRows },
    ...(heights.some((r) => /[^.]/.test(r)) ? { heights: { cellSize: cs, rows: heights } } : {}),
    rev: GENERATED_MAP_REV,
    ...(mist.length ? { mist } : {}),
    walls,
    water: [...waterRects(groundRows, cs), ...acc.water],
    ...extraContent(acc),
    cover,
    concealment,
    gates,
    levers,
    turrets,
    mines,
    spawnPoints,
    capturePoints,
    squads,
  });
}

/** Facing (radians) for walking into a block from its `side`. */
export const INWARD: Readonly<Record<Side, number>> = {
  n: Math.PI / 2,
  s: -Math.PI / 2,
  w: 0,
  e: Math.PI,
};

/**
 * Generated maps' layout revision (`MapDef.rev`): saved battles from another revision are
 * dropped, not replayed onto different ground. 1: roofs. 2–3: entrances, spaced capture points. 5: buildings, and cover kept in campaign levels.
 */
export const GENERATED_MAP_REV = 6;

/** Everything a map collects from its blocks. */
export interface Content {
  roofs: Rect[];
  walls: WallDef[];
  cover: CoverDef[];
  concealment: ConcealmentArea[];
  gates: GateDef[];
  levers: LeverDef[];
  turrets: TurretDef[];
  mines: MineDef[];
  squads: SquadDef[];
  capturePoints: CapturePointDef[];
  spawnPoints: SpawnPointDef[];
  /** Placed exact areas and pieces (the scenario editor's). `water` adds to the painted water. */
  water: Rect[];
  raisedGround: Rect[];
  hills: HillDef[];
  groundMist: Rect[];
  ladders: LadderDef[];
  scenery: { image: ImageKey; rect: Rect }[];
  props: PropPicture[];
  signs: SignDef[];
  objectives: ObjectiveDef[];
  triggers: MapTrigger[];
  cues: CourseCue[];
  stations: NonNullable<MapDef['stations']>;
  npcs: NonNullable<MapDef['npcs']>;
}

export function emptyContent(): Content {
  return {
    roofs: [],
    walls: [],
    cover: [],
    concealment: [],
    gates: [],
    levers: [],
    turrets: [],
    mines: [],
    squads: [],
    capturePoints: [],
    spawnPoints: [],
    water: [],
    raisedGround: [],
    hills: [],
    groundMist: [],
    ladders: [],
    scenery: [],
    props: [],
    signs: [],
    objectives: [],
    triggers: [],
    cues: [],
    stations: [],
    npcs: [],
  };
}

/** The optional `MapDef` fields from `acc` that have anything in them. */
export function extraContent(
  acc: Content,
): Pick<
  MapDef,
  | 'raisedGround'
  | 'hills'
  | 'groundMist'
  | 'ladders'
  | 'scenery'
  | 'props'
  | 'signs'
  | 'objectives'
  | 'roofs'
  | 'triggers'
  | 'cues'
  | 'stations'
  | 'npcs'
> {
  return {
    ...(acc.roofs.length ? { roofs: acc.roofs } : {}),
    ...(acc.raisedGround.length ? { raisedGround: acc.raisedGround } : {}),
    ...(acc.hills.length ? { hills: acc.hills } : {}),
    ...(acc.groundMist.length ? { groundMist: acc.groundMist } : {}),
    ...(acc.ladders.length ? { ladders: acc.ladders } : {}),
    ...(acc.scenery.length ? { scenery: acc.scenery } : {}),
    ...(acc.props.length ? { props: acc.props } : {}),
    ...(acc.signs.length ? { signs: acc.signs } : {}),
    ...(acc.objectives.length ? { objectives: acc.objectives } : {}),
    ...(acc.triggers.length ? { triggers: acc.triggers } : {}),
    ...(acc.cues.length ? { cues: acc.cues } : {}),
    ...(acc.stations.length ? { stations: acc.stations } : {}),
    ...(acc.npcs.length ? { npcs: acc.npcs } : {}),
  };
}

/** Cells → world units, snapping float noise (1.9999999) back to whole units. */
const exact = (n: number) => (Math.abs(n - Math.round(n)) <= 1e-9 ? Math.round(n) : n);

/**
 * Adds one placed block's spawned things to `acc`, the block's top-left at tile (`ox`, `oy`) of
 * the map.
 */
export function addBlockContent(
  pb: PlacedBlock,
  ox: number,
  oy: number,
  acc: Content,
  cs: number = BLOCK_TUNING.cellSize,
): void {
  const n = pb.block.ground.length;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const {
    walls,
    cover,
    concealment,
    gates,
    levers,
    turrets,
    mines,
    squads,
    capturePoints,
    spawnPoints,
  } = acc;
  {
    const pt = ([x, y]: CellPoint): Vec2 => ({ x: (ox + x) * cs, y: (oy + y) * cs });
    const rect = ([x, y, w, h]: CellRect): Rect => ({
      x: exact((ox + x) * cs),
      y: exact((oy + y) * cs),
      w: exact(w * cs),
      h: exact(h * cs),
    });
    const id = (s: string) => `${pb.prefix}${s}`;
    const items = pb.block.items.filter((i) => pb.spawned.has(i.id));
    const surface = (sid: string | undefined) => {
      const r = sid ? items.find((i) => i.kind === 'raised' && i.id === sid) : undefined;
      return r && 'rect' in r ? { fireOverFrom: rect(r.rect) } : {};
    };
    /** A prop's picture over a wall or a hedge. */
    const picture = (it: { prop?: PropKey; facing?: number; rect: CellRect }) => {
      if (!it.prop) return;
      const [, , w, h] = it.rect;
      const facing = it.facing ?? defaultFacing(it.prop, w, h);
      acc.props.push({ prop: it.prop, rect: rect(it.rect), facing });
    };
    for (const it of items) {
      switch (it.kind) {
        case 'roof':
          acc.roofs.push(rect(it.rect));
          break;
        case 'wall':
          walls.push({ ...rect(it.rect), ...surface(it.firingSurface) });
          picture(it);
          break;
        case 'cover':
          cover.push({
            id: id(it.id),
            rect: rect(it.rect),
            material: it.material,
            ...surface(it.firingSurface),
            ...(it.bullet === undefined ? {} : { bullet: it.bullet }),
            ...(it.lobbed === undefined ? {} : { lobbed: it.lobbed }),
            ...(it.prop ? { prop: it.prop } : {}),
            ...(it.prop && it.facing !== undefined ? { facing: it.facing } : {}),
          });
          break;
        case 'water':
          acc.water.push(rect(it.rect));
          break;
        case 'raised':
          acc.raisedGround.push(rect(it.rect));
          break;
        case 'hill':
          acc.hills.push({ rect: rect(it.rect) });
          break;
        case 'mist':
          acc.groundMist.push(rect(it.rect));
          break;
        case 'prop': {
          const r = rect(it.rect);
          acc.scenery.push({ image: it.image, rect: r });
          const kind = signpostOf(it.image);
          // Random levels are for fighting, not reading: only scenarios' signs can be read.
          if (kind && it.sign?.text.trim() && isScenario(pb.block))
            acc.signs.push({
              id: id(it.id),
              x: r.x + r.w / 2,
              y: r.y + r.h / 2,
              kind,
              text: it.sign.text,
              ...(it.sign.frame ? { frame: it.sign.frame } : {}),
              size: Math.max(r.w, r.h),
              inScenery: true,
            });
          break;
        }
        case 'station':
          acc.stations.push({ id: id(it.id), station: it.station, rect: rect(it.rect) });
          break;
        case 'npc':
          acc.npcs.push({
            id: id(it.id),
            npc: it.npc,
            at: pt(it.at),
            ...(it.to ? { to: pt(it.to) } : {}),
            facing: ((it.facing ?? 0) * Math.PI) / 180,
          });
          break;
        case 'ladder': {
          const r = rect(it.rect);
          const end = ([fx, fy]: CellPoint): Vec2 => ({ x: r.x + r.w * fx, y: r.y + r.h * fy });
          acc.ladders.push({ id: id(it.id), bottom: end(it.bottom), top: end(it.top) });
          break;
        }
        case 'target': {
          const r = rect(it.rect);
          acc.objectives.push({
            id: id(it.id),
            target: true,
            position: { x: r.x + r.w / 2, y: r.y + r.h / 2 },
            radius: Math.min(r.w, r.h) / 2,
            ...(it.hp === undefined ? {} : { maxHp: it.hp }),
            ...(it.bunker ? { bunker: true as const } : {}),
            ...(it.armor ? { armor: it.armor } : {}),
          });
          break;
        }
        case 'bush':
        case 'trench':
          concealment.push({ id: id(it.id), rect: rect(it.rect), kind: it.kind });
          picture(it);
          break;
        case 'gate':
          gates.push({ id: id(it.id), rect: rect(it.rect), initiallyOpen: !!it.open });
          if (it.opens?.ids.length)
            acc.triggers.push(...ruleTriggers(id(it.id), { openGate: id(it.id) }, it.opens, id));
          break;
        case 'cue': {
          const {
            id: _id,
            priority: _p,
            group: _g,
            kind: _k,
            rect: r,
            stand,
            of,
            until,
            light,
            by,
            who,
            ...cue
          } = it;
          void [_id, _p, _g, _k];
          // A thing on the map, else a squad.
          const ref = (x: string) => id(items.some((i) => i.id === x) ? x : `sq-${x}`);
          const refs = (x: string | string[]) => (typeof x === 'string' ? ref(x) : x.map(ref));
          acc.cues.push({
            ...cue,
            id: id(it.id),
            rect: rect(r),
            ...(of ? { of: refs(of) } : {}),
            ...(until ? { until: refs(until) } : {}),
            ...(by ? { by: id(by) } : {}),
            ...(who ? { who: id(who) } : {}),
            ...(light ? { light: id(light) } : {}),
            ...(stand ? { stand: pt(stand) } : {}),
          });
          break;
        }
        case 'lever':
          if (items.some((g) => g.id === it.target && g.kind === 'gate')) {
            levers.push({ id: id(it.id), position: pt(it.at), targetId: id(it.target) });
          }
          break;
        case 'turret':
          turrets.push({ id: id(it.id), position: pt(it.at), facing: rad(it.facing) });
          break;
        case 'mine':
          mines.push({ id: id(it.id), position: pt(it.at) });
          break;
        case 'capture':
          capturePoints.push({
            id: id(it.id),
            nameKey: 'capture.block.point',
            position: pt(it.at),
          });
          spawnPoints.push({
            id: id(`spawn-${it.id}`),
            nameKey: 'spawn.block.forward',
            position: pt([it.at[0], Math.min(it.at[1] + 1.5, n - 0.5)]),
            facing: -Math.PI / 2,
            kind: 'capture',
            capturePointId: id(it.id),
          });
          break;
        default:
          break;
      }
    }
    squads.push(...blockSquads(pb.block, items, pb.spawned, pt, id, cs));
    for (const g of pb.block.groups) {
      const squad = id(`sq-${g.id}`);
      if (g.arrives?.ids.length && squads.some((q) => q.id === squad))
        acc.triggers.push(...ruleTriggers(squad, { reinforce: squad }, g.arrives, id));
    }
  }
}

/** A gate's rule as the map's triggers. */
function ruleTriggers(
  what: string,
  does: Pick<MapTrigger, 'openGate' | 'reinforce'>,
  rule: GateRule,
  id: (s: string) => string,
): MapTrigger[] {
  const ids = rule.ids.map(id);
  const base = { ...does, ...(rule.delay ? { delaySeconds: rule.delay } : {}) };
  switch (rule.when) {
    case 'targets':
      return [{ ...base, id: `rule-${what}`, when: { destroyed: ids } }];
    case 'squads':
      return [
        {
          ...base,
          id: `rule-${what}`,
          when: { squadDead: ids.map((_, i) => id(`sq-${rule.ids[i]}`)) },
        },
      ];
    case 'flag':
      // One flag; with several, any of them opens it.
      return ids.map((captured, i) => ({ ...base, id: `rule-${what}-${i}`, when: { captured } }));
  }
}

/**
 * Each squad with units bought and rally points becomes an enemy squad: every
 * unit starts at a seeded random rally point, fanned out around it so nobody stacks, facing
 * south (toward the attacker).
 */
function blockSquads(
  block: BlockDef,
  items: BlockItem[],
  spawned: ReadonlySet<string>,
  pt: (p: CellPoint) => Vec2,
  id: (s: string) => string,
  cs: number,
): SquadDef[] {
  const out: SquadDef[] = [];
  for (const g of block.groups) {
    const points = items.flatMap((i) => (i.kind === 'rally' && i.group === g.id ? [i] : []));
    const rally = points.map((i) => pt(i.at));
    if (rally.length === 0) continue;
    const members = g.units.flatMap((u, i) => {
      if (!spawned.has(unitId(g.id, i))) return [];
      const n = Math.floor(hash01(id(unitId(g.id, i))) * rally.length);
      const at = rally[n]!;
      // Golden-angle fan around the point.
      const a = i * 2.399963;
      const r = cs * (0.35 + 0.25 * Math.floor(i / 6));
      return [
        {
          role: u.role,
          position: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r },
          facing: ((points[n]!.facing ?? 90) * Math.PI) / 180,
        },
      ];
    });
    if (members.length === 0) continue;
    const hold = items.find((i) => i.kind === 'capture' && i.group === g.id);
    out.push({
      id: id(`sq-${g.id}`),
      members,
      order: { kind: 'guard' },
      // Holding their posts, they don't roam between points.
      ...(g.hold ? { hold: true as const } : { rally }),
      ...(g.noGrenades ? { noGrenades: true as const } : {}),
      ...(g.fireZone ? { fireZone: zoneRect(g.fireZone, pt) } : {}),
      ...(hold ? { capturePointId: id(hold.id) } : {}),
      ...(g.arrives?.ids.length ? { reserve: true as const } : {}),
    });
  }
  return out;
}

/** A rectangle in cells, by its corners. */
function zoneRect([x, y, w, h]: CellRect, pt: (p: CellPoint) => Vec2): Rect {
  const a = pt([x, y]);
  const b = pt([x + w, y + h]);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

export function addPaintedBushes(rects: readonly Rect[], concealment: ConcealmentArea[]): void {
  const used = new Set(concealment.map(({ id }) => id));
  let next = 0;
  for (const rect of rects) {
    while (used.has(`painted-bush-${next}`)) next++;
    concealment.push({ id: `painted-bush-${next++}`, kind: 'bush', rect });
  }
}

export function addPaintedOutcrops(rects: readonly Rect[], concealment: ConcealmentArea[]): void {
  rects.forEach((rect, index) => {
    concealment.push({ id: `painted-outcrop-${index}`, kind: 'outcrop', rect, painted: true });
  });
}

export function addPaintedTrenches(rects: readonly Rect[], concealment: ConcealmentArea[]): void {
  const used = new Set(concealment.map(({ id }) => id));
  let next = 0;
  for (const rect of rects) {
    while (used.has(`painted-trench-${next}`)) next++;
    concealment.push({ id: `painted-trench-${next++}`, kind: 'trench', rect, painted: true });
  }
}

export function paintedMist(
  w: number,
  h: number,
  cs: number,
  coat: (x: number, y: number) => string | undefined,
): Rect[] {
  const mist: Rect[] = [];
  for (let layer = 1; layer <= MAX_MIST_COATS; layer++) {
    mist.push(...maskRects(w, h, cs, (x, y) => Number(coat(x, y) ?? 0) >= layer));
  }
  return mist;
}

/** Water tiles (impassable but not solid: shots cross) → rects. */
export function waterRects(rows: readonly string[], cs: number): Rect[] {
  return tileRects(rows, cs, (k) => !GROUND[k].passable && !GROUND[k].solid);
}

/** Rocks and wall tiles (solid: block movement and shots) → wall rects. */
export function solidRects(rows: readonly string[], cs: number): Rect[] {
  return tileRects(rows, cs, (k) => GROUND[k].solid);
}

/** Tiles where `want(x, y)` → rects (same merging as the ground). */
export function maskRects(
  w: number,
  h: number,
  cs: number,
  want: (x: number, y: number) => boolean,
): Rect[] {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let line = '';
    for (let x = 0; x < w; x++) line += want(x, y) ? 'X' : 'G';
    rows.push(line);
  }
  return tileRects(rows, cs, (k) => k === 'X');
}

/** Tiles of some kinds → rects: runs along each row, merged down while the run below matches. */
function tileRects(rows: readonly string[], cs: number, want: (k: GroundKind) => boolean): Rect[] {
  const open: Rect[] = [];
  const done: Rect[] = [];
  rows.forEach((row, r) => {
    const runs: [number, number][] = [];
    let start = -1;
    for (let c = 0; c <= row.length; c++) {
      const ch = row[c];
      const wet = ch !== undefined && isGroundKind(ch) && want(ch);
      if (wet && start < 0) start = c;
      if (!wet && start >= 0) {
        runs.push([start, c]);
        start = -1;
      }
    }
    const still: Rect[] = [];
    for (const [a, b] of runs) {
      const prev = open.find((o) => o.x === a * cs && o.w === (b - a) * cs);
      if (prev) {
        prev.h += cs;
        still.push(prev);
      } else still.push({ x: a * cs, y: r * cs, w: (b - a) * cs, h: cs });
    }
    for (const o of open) if (!still.includes(o)) done.push(o);
    open.length = 0;
    open.push(...still);
  });
  return [...done, ...open];
}

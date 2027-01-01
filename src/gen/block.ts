/**
 * Map blocks: the human-authored pieces levels are stitched from.
 *
 * A block is a grid of painted ground plus placed things (walls, cover, soldiers…). All
 * coordinates are in cells (floats; the editor snaps to half cells), with (0, 0) the block's
 * north-west corner. Facings are degrees, clockwise from east: 90 faces south (down the map,
 * toward an attacker coming up from the bottom).
 *
 * The same document is also a **scenario** (`kind: 'scenario'`): a hand-made map of any size,
 * played as is. Scenarios have starting spawns (and later triggers), no budget (everything
 * spawns), and are never used to generate levels. Level generation needs blocks of exactly
 * `BLOCK_CELLS` × `BLOCK_CELLS` tiles (`validateBlock` says so); the editor doesn't constrain
 * the size.
 *
 * Blocks are plain JSON (`BLOCK_VERSION`), so they can be downloaded, shared and committed as
 * official blocks. Pure TS: no DOM, no Phaser.
 */
import { isPropKey, type PropKey } from '../content/props';
import type { ClassId, RoleId } from '../contracts/mission';
import { CLASSES } from '../content/loadouts';
import { isFrameId, type FrameId } from '../content/sign-styles';
import { isImageKey, type ImageKey } from '../content/assets';
import { HEIGHT_LETTERS } from '../sim/world/height-map';
import { BLOCK_CELLS, GROUND, isGroundKind } from '../content/ground';
import { BLOCK_TUNING, DEFAULT_TUNING } from '../content/tuning';
import { STATION_IDS, type StationId } from '../content/hq-stations';
import { isNpcKey, type NpcKey } from '../content/npcs';
import type {
  ArrivalKind,
  CourseCue,
  CoverMaterial,
  CueMoment,
  SpawnArrival,
} from '../sim/world/map';

/**
 * 4: blocks and scenarios share one format: any size, `kind`, the scenario editor's pieces
 * (raised ground, water, ground mist, ladders, props, practice targets, spawns).
 * 3: no edge tags, edges are the painted tiles; a block may be a player start or an
 * enemy HQ. 2 had edge tags; 1 had placed soldiers. All still load.
 */
export const BLOCK_VERSION = 4;
/** Smallest and largest side, in tiles, the editor and loader accept. */
export const MIN_CELLS = 3;
export const MAX_CELLS = 256;
export const MAX_MIST_COATS = 3;

/** What a block is for when a level is grown from both ends. */
export type BlockRole = 'start' | 'hq';

export type Side = 'n' | 'e' | 's' | 'w';
export const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];

/**
 * Spawn priority: 0 always spawns and is free (terrain, structures, capture points);
 * 1–5 spawn in that order while the budget lasts. The editor shows everything.
 */
export type Priority = 0 | 1 | 2 | 3 | 4 | 5;
export const PRIORITIES: readonly Priority[] = [0, 1, 2, 3, 4, 5];

export type CellPoint = [number, number];
/** x, y, w, h in cells. */
export type CellRect = [number, number, number, number];

interface ItemBase {
  /** Unique within the block. */
  id: string;
  priority: Priority;
  /** The squad a rally point belongs to, or the squad that holds a capture point. */
  group?: string;
}

/** One unit of a squad's roster: bought by the budget like anything else. */
export interface GroupUnit {
  role: RoleId;
  priority: Priority;
}

/**
 * A squad: a roster of units and, via `rally` items, the points they roam
 * between. Each unit spawns at a seeded random rally point of its squad.
 */
export interface BlockGroup {
  id: string;
  units: GroupUnit[];
  /** They never leave their posts (a gun in a bunker): `SquadDef.hold`. */
  hold?: true;
  /** None of them carries grenades (`SquadDef.noGrenades`). */
  noGrenades?: true;
  /** Scenarios only: not on the map until this happens (`SquadDef.reserve`). */
  arrives?: GateRule;
  /** Scenarios only: ground its machine guns and mortars keep under fire (`SquadDef.fireZone`). */
  fireZone?: CellRect;
}

/** What a wall, cover or bush piece is a picture of, and where its front points (degrees). */
interface PropLook {
  prop?: PropKey;
  facing?: number;
}

/** Scenarios: what a signpost says when you walk up to it (speech markup). */
export interface SignText {
  text: string;
  /** A different frame than the post's own. */
  frame?: FrameId;
}

export type BlockItem =
  /** `firingSurface`: the id of a `raised` item soldiers fire over this from. */
  | (ItemBase & PropLook & { kind: 'wall'; rect: CellRect; firingSurface?: string })
  | (ItemBase &
      PropLook & {
        kind: 'cover';
        rect: CellRect;
        material: CoverMaterial;
        firingSurface?: string;
        /** Overrides of the material's share of stopped shots / lobbed things (0..1). */
        bullet?: number;
        lobbed?: number;
      })
  | (ItemBase & PropLook & { kind: 'bush' | 'trench'; rect: CellRect })
  /** A roof: hides what's under it from above until you're inside. */
  | (ItemBase & { kind: 'roof'; rect: CellRect })
  /**
   * Exact areas (painted tiles cover most needs): walkable raised ground, a hill (you walk up it
   * from any side), water, ground mist.
   */
  | (ItemBase & { kind: 'raised' | 'hill' | 'water' | 'mist'; rect: CellRect })
  /** A ladder from `bottom` to `top`, both as fractions (0..1) of `rect`. */
  | (ItemBase & { kind: 'ladder'; rect: CellRect; bottom: CellPoint; top: CellPoint })
  /** Scenery: a picture drawn over `rect`. */
  | (ItemBase & { kind: 'prop'; rect: CellRect; image: ImageKey; sign?: SignText })
  /** HQ furniture you use (campaign table, projector…): `STATIONS` in content. */
  | (ItemBase & { kind: 'station'; rect: CellRect; station: StationId })
  /**
   * A friendly NPC (HQ life): drawn only, never in the sim. `to`: where a jogger or walker
   * turns back, or what a shooter fires at (cells).
   */
  | (ItemBase & { kind: 'npc'; at: CellPoint; npc: NpcKey; to?: CellPoint; facing?: number })
  /** A practice target: shot down, never part of winning. */
  | (ItemBase & {
      kind: 'target';
      rect: CellRect;
      hp?: number;
      /** Drawn as a bunker; `armor` (0..1) is the share of a bullet it shrugs off. */
      bunker?: boolean;
      armor?: number;
    })
  /** A scenario's starting spawn (the player deploys here). Blocks don't use them. */
  | (ItemBase & { kind: 'spawn'; at: CellPoint; arrival?: EntranceArrival; name?: string })
  /**
   * A way into the block from the edge it's next to: where you deploy when
   * you play the block, and where campaign levels' seams (ways in and out) go.
   */
  | (ItemBase & { kind: 'entrance'; at: CellPoint; arrival?: EntranceArrival })
  | (ItemBase & { kind: 'gate'; rect: CellRect; open?: boolean; opens?: GateRule })
  | (ItemBase & { kind: 'lever'; at: CellPoint; target: string })
  | (ItemBase & { kind: 'turret'; at: CellPoint; facing: number })
  | (ItemBase & { kind: 'mine'; at: CellPoint })
  /** A rally point of squad `group`. Free, always there. */
  /** `facing` (degrees; default south): which way whoever starts here looks. */
  | (ItemBase & { kind: 'rally'; at: CellPoint; group: string; facing?: number })
  /** The drill sergeant's cue: see `CourseCue`. */
  | (ItemBase & CueFields & { kind: 'cue'; rect: CellRect; stand?: CellPoint })
  | (ItemBase & { kind: 'capture'; at: CellPoint })
  /** Where a level objective may go. The generator picks one; Play uses the first. */
  | (ItemBase & { kind: 'objective'; at: CellPoint });

export type CueFields = Pick<
  CourseCue,
  | 'on'
  | 'of'
  | 'seconds'
  | 'say'
  | 'one'
  | 'again'
  | 'by'
  | 'until'
  | 'arrows'
  | 'paint'
  | 'light'
  | 'from'
  | 'to'
  | 'as'
  | 'not'
  | 'who'
  | 'offer'
>;
export const CUE_MOMENTS: readonly CueMoment[] = [
  'enter',
  'stay',
  'hurt',
  'die',
  'respawn',
  'saved',
  'brace',
  'prone',
  'echoSet',
  'event',
  'spray',
  'shoot',
  'throw',
  'empty',
];
export const CUE_PAINTS = [
  'move',
  'sprint',
  'fire',
  'brace',
  'grenade',
  'molotov',
  'reload',
  'swap',
  'stepOut',
] as const;

/** Opens a gate by itself: all of these targets down, all of these squads dead, or a flag taken. */
export interface GateRule {
  when: 'targets' | 'flag' | 'squads';
  ids: string[];
  delay?: number;
}

/**
 * How reinforcements come in through an entrance. Absent: by parachute. The
 * entry `line` runs from where they come from toward the entrance (cells, in the block's frame;
 * it may run off the block: that's the map's edge). `width` is in cells: the drop circle's
 * radius for parachutes, the lane's width for the rest. Gaps are seconds.
 */
export interface EntranceArrival {
  kind: ArrivalKind;
  line?: CellPoint[];
  width?: number;
  intervalSeconds?: number;
  vehicleGapSeconds?: number;
  disembarkSeconds?: number;
}

export const ARRIVAL_KINDS: readonly ArrivalKind[] = [
  'parachute',
  'run',
  'road',
  'beach',
  'glider',
];

/** A stored entrance arrival, checked; anything off is dropped (parachute). */
export function sanitizeArrival(v: unknown): EntranceArrival | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const a = v as Record<string, unknown>;
  if (!ARRIVAL_KINDS.includes(a.kind as ArrivalKind)) return undefined;
  const num = (x: unknown) =>
    typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined;
  const out: EntranceArrival = { kind: a.kind as ArrivalKind };
  if (Array.isArray(a.line)) {
    const line = a.line.filter((p): p is CellPoint => validTuple(p, 2));
    if (line.length) out.line = line;
  }
  for (const k of ['width', 'intervalSeconds', 'vehicleGapSeconds', 'disembarkSeconds'] as const) {
    const n = num(a[k]);
    if (n !== undefined) out[k] = n;
  }
  return out;
}

/**
 * An entrance's arrival as a spawn point's (`SpawnPointDef.arrival`): cells → world
 * units through `toWorld` (block cell → map position). No settings: a parachute drop.
 */
export function entranceSpawnArrival(
  item: Extract<BlockItem, { kind: 'entrance' | 'spawn' }>,
  toWorld: (p: CellPoint) => { x: number; y: number },
  cellSize: number,
): SpawnArrival {
  const a = item.arrival;
  if (!a) return { kind: 'parachute' };
  return {
    kind: a.kind,
    ...(a.line?.length ? { path: a.line.map(toWorld) } : {}),
    ...(a.width !== undefined ? { width: a.width * cellSize } : {}),
    ...(a.intervalSeconds !== undefined ? { intervalSeconds: a.intervalSeconds } : {}),
    ...(a.vehicleGapSeconds !== undefined ? { vehicleGapSeconds: a.vehicleGapSeconds } : {}),
    ...(a.disembarkSeconds !== undefined ? { disembarkSeconds: a.disembarkSeconds } : {}),
  };
}

export type ItemKind = BlockItem['kind'];
export type RectItem = Extract<BlockItem, { rect: CellRect }>;
export type PointItem = Extract<BlockItem, { at: CellPoint }>;

/** Every kind, in palette order, with its shape. */
export const ITEM_KINDS: readonly { kind: ItemKind; shape: 'rect' | 'point' }[] = [
  { kind: 'wall', shape: 'rect' },
  { kind: 'cover', shape: 'rect' },
  { kind: 'bush', shape: 'rect' },
  { kind: 'trench', shape: 'rect' },
  { kind: 'roof', shape: 'rect' },
  { kind: 'raised', shape: 'rect' },
  { kind: 'hill', shape: 'rect' },
  { kind: 'water', shape: 'rect' },
  { kind: 'mist', shape: 'rect' },
  { kind: 'cue', shape: 'rect' },
  { kind: 'ladder', shape: 'rect' },
  { kind: 'prop', shape: 'rect' },
  { kind: 'target', shape: 'rect' },
  { kind: 'station', shape: 'rect' },
  { kind: 'gate', shape: 'rect' },
  { kind: 'lever', shape: 'point' },
  { kind: 'turret', shape: 'point' },
  { kind: 'mine', shape: 'point' },
  { kind: 'rally', shape: 'point' },
  { kind: 'capture', shape: 'point' },
  { kind: 'objective', shape: 'point' },
  { kind: 'spawn', shape: 'point' },
  { kind: 'entrance', shape: 'point' },
  { kind: 'npc', shape: 'point' },
];

/** Kinds that are always priority 0 (capture points and objectives always spawn). */
export const ALWAYS_KINDS: ReadonlySet<ItemKind> = new Set([
  'capture',
  'objective',
  'rally',
  'spawn',
  'entrance',
  'roof',
  'raised',
  'hill',
  'water',
  'mist',
  'ladder',
  'prop',
  'target',
  'cue',
  'station',
  'npc',
]);

/** Placed things that stop movement, so a block's edge tiles must stay clear of them. */
const EDGE_BLOCKING: ReadonlySet<ItemKind> = new Set([
  'wall',
  'cover',
  'bush',
  'trench',
  'water',
  'raised',
  'target',
]);

/**
 * A block (stitched into generated levels), a scenario (a whole map, played as is) or an arena
 * map (a scenario the dev arena fights on: its ground and pieces; the arena brings the
 * soldiers, so spawns, squads and objectives in it are ignored).
 */
export type DocKind = 'block' | 'scenario' | 'arena';

export interface BlockDef {
  v: typeof BLOCK_VERSION;
  id: string;
  /** Author-facing name (shown in the editor, not in the game). */
  name: string;
  /** A scenario or an arena map; absent for a block. */
  kind?: 'scenario' | 'arena';
  /** Scenarios: a training course (starter kits, unlocked by the cues; money is no object). */
  training?: true;
  /** A player start (levels grow from it) or an enemy HQ (the objective). */
  role?: BlockRole;
  /**
   * Max copies of this block on one generated board (a campaign's world or a random
   * level). Absent = no limit (999); 1 = a unique place.
   */
  maxCount?: number;
  /** Rows (north first) of ground letters, all the same length. */
  ground: string[];
  /** Optional layer of mist coats, 0–3 per tile (same size as `ground`). */
  mist?: string[];
  /** Optional: a height per tile, `HEIGHT_LETTERS` (same size as `ground`). */
  heights?: string[];
  items: BlockItem[];
  /** Squads: rosters; their rally points are `rally` items. */
  groups: BlockGroup[];
  /** Scenarios only: world units per tile (default `BLOCK_TUNING.cellSize`). */
  cellSize?: number;
  /**
   * Scenarios only: exact size in world units, for maps whose edges fall between tiles (the HQ).
   * Such maps draw their own border walls.
   */
  extent?: { width: number; height: number };
}

export const docKind = (b: BlockDef): DocKind => b.kind ?? 'block';
/** A scenario or an arena map: a whole map of any size, edited the same way. */
export const isScenario = (b: BlockDef) => b.kind === 'scenario' || b.kind === 'arena';
/** An arena map. */
export const isArenaDoc = (b: BlockDef) => b.kind === 'arena';
export const blockCols = (b: BlockDef) => b.ground[0]?.length ?? 0;
export const blockRows = (b: BlockDef) => b.ground.length;

/** The playable area in cells (smaller than the ground when `extent` cuts the last tiles). */
export function blockSize(b: BlockDef): { w: number; h: number } {
  const cs = b.cellSize;
  if (b.extent && cs) return { w: b.extent.width / cs, h: b.extent.height / cs };
  return { w: blockCols(b), h: blockRows(b) };
}

/** Budget id of a squad's `i`th unit. */
export const unitId = (group: string, i: number) => `${group}#${i}`;

export const isRectItem = (i: BlockItem): i is RectItem => 'rect' in i;

/** A fresh block: all grass, grass on every side. */
export function newBlock(
  id = 'block-1',
  name = 'New block',
  cols = BLOCK_CELLS,
  rows = cols,
): BlockDef {
  return {
    v: BLOCK_VERSION,
    id,
    name,
    ground: Array.from({ length: rows }, () => 'G'.repeat(cols)),
    items: [],
    groups: [],
  };
}

/** Is (col, row) on the outer row of tiles (its edges) of a `cols` × `rows` block? */
export function onEdge(col: number, row: number, cols = BLOCK_CELLS, rows = cols): boolean {
  return col === 0 || row === 0 || col === cols - 1 || row === rows - 1;
}

/** Blocks are 1 to `MAX_SLOTS` level slots of `BLOCK_CELLS` tiles each way. */
export const MAX_SLOTS = 4;
export const DEFAULT_MAX_COUNT = 999;
export const slotSide = (tiles: number) =>
  tiles % BLOCK_CELLS === 0 && tiles >= BLOCK_CELLS && tiles <= MAX_SLOTS * BLOCK_CELLS;
/** A block's size in level slots (1 × 1 for a classic block). */
export function blockSlots(b: BlockDef): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(blockCols(b) / BLOCK_CELLS)),
    h: Math.max(1, Math.round(blockRows(b) / BLOCK_CELLS)),
  };
}

export const validSide = (n: number) => Number.isInteger(n) && n >= MIN_CELLS && n <= MAX_CELLS;

// ---------------------------------------------------------------------------------------------
// Validation

/** A problem shown in the editor: a strings.ts key (`editor.problem.*`) plus parameters. */
export interface BlockProblem {
  key: string;
  params?: Record<string, string | number>;
  itemId?: string;
}

/** Ids the sim hands out at runtime ("S1", "E4"…) can't be used by map content. */
const RESERVED_ID = /^[SEVGR]\d+$/;

/** Everything wrong with a block that would stop it being used. Empty means good to go. */
export function validateBlock(block: BlockDef): BlockProblem[] {
  const out: BlockProblem[] = [];
  const n = BLOCK_CELLS;
  const scenario = isScenario(block);
  const cols = blockCols(block);
  if (
    !scenario &&
    (!slotSide(cols) ||
      !slotSide(block.ground.length) ||
      block.ground.some((r) => r.length !== cols))
  ) {
    out.push({ key: 'editor.problem.groundSize', params: { n, max: MAX_SLOTS } });
  }
  if (block.maxCount !== undefined && !(Number.isInteger(block.maxCount) && block.maxCount >= 1)) {
    out.push({ key: 'editor.problem.maxCount' });
  }
  if (scenario && (!validSide(cols) || !validSide(block.ground.length))) {
    out.push({ key: 'editor.problem.scenarioSize', params: { min: MIN_CELLS, max: MAX_CELLS } });
  }
  const size = blockSize(block);

  const ids = new Set<string>();
  for (const it of block.items) {
    if (!it.id || RESERVED_ID.test(it.id) || ids.has(it.id)) {
      out.push({ key: 'editor.problem.badId', params: { id: it.id }, itemId: it.id });
    }
    ids.add(it.id);
    if (!inside(it, size.w, size.h)) {
      out.push({ key: 'editor.problem.outside', params: { id: it.id }, itemId: it.id });
    }
    if (
      !scenario &&
      isRectItem(it) &&
      EDGE_BLOCKING.has(it.kind) &&
      touchesEdge(it.rect, cols, block.ground.length)
    ) {
      out.push({ key: 'editor.problem.blocksEdge', params: { id: it.id }, itemId: it.id });
    }
    if (!validDetails(it, block)) {
      out.push({ key: 'editor.problem.badItem', params: { id: it.id }, itemId: it.id });
    }
    if (ALWAYS_KINDS.has(it.kind) && it.priority !== 0) {
      out.push({ key: 'editor.problem.alwaysPriority', params: { id: it.id }, itemId: it.id });
    }
    if (it.kind === 'ladder' && ladderEndBlocked(block, it)) {
      out.push({ key: 'editor.problem.ladderEnd', params: { id: it.id }, itemId: it.id });
    }
    if (it.kind === 'lever') {
      const target = block.items.find((t) => t.id === it.target);
      if (!target || target.kind !== 'gate') {
        out.push({ key: 'editor.problem.leverTarget', params: { id: it.id }, itemId: it.id });
      }
    }
  }

  if (!scenario) {
    // Every block that can be walked into has a way in.
    const entrances = block.items.flatMap((i) => (i.kind === 'entrance' ? [i] : []));
    if (entrances.length === 0 && walkableEdge(block)) {
      out.push({ key: 'editor.problem.noEntrance' });
    }
    const band = BLOCK_TUNING.carve.entranceEdgeTiles;
    for (const e of entrances) {
      const [x, y] = e.at;
      const edge = Math.min(x, y, size.w - x, size.h - y);
      if (edge > band) {
        out.push({ key: 'editor.problem.entranceInside', params: { id: e.id }, itemId: e.id });
      } else if (spawnBlocked(block, e.at)) {
        out.push({ key: 'editor.problem.entranceBlocked', params: { id: e.id }, itemId: e.id });
      }
    }
  }
  if (scenario && !isArenaDoc(block)) {
    const spawns = block.items.filter((i) => i.kind === 'spawn');
    if (spawns.length === 0) out.push({ key: 'editor.problem.noSpawn' });
    for (const sp of spawns) {
      if (spawnBlocked(block, sp.at)) {
        out.push({ key: 'editor.problem.spawnBlocked', params: { id: sp.id }, itemId: sp.id });
      }
    }
  }

  const groups = new Set<string>();
  for (const g of block.groups) {
    if (!g.id || groups.has(g.id)) {
      out.push({ key: 'editor.problem.badGroupId', params: { group: g.id } });
    }
    groups.add(g.id);
    if (g.fireZone && !validTuple(g.fireZone, 4))
      out.push({ key: 'editor.problem.badFireZone', params: { group: g.id } });
    if (
      g.arrives &&
      !(g.arrives.ids.length && g.arrives.ids.every((x) => ruleTarget(block, g.arrives!.when, x)))
    )
      out.push({ key: 'editor.problem.badArrives', params: { group: g.id } });
    if (g.units.length === 0)
      out.push({ key: 'editor.problem.groupEmpty', params: { group: g.id } });
    if (!block.items.some((i) => i.kind === 'rally' && i.group === g.id)) {
      out.push({ key: 'editor.problem.groupNoRally', params: { group: g.id } });
    }
  }
  for (const it of block.items) {
    if ((it.kind === 'rally' || it.group) && !(it.group && groups.has(it.group))) {
      out.push({
        key: 'editor.problem.groupMissing',
        params: { id: it.id, group: it.group ?? '' },
        itemId: it.id,
      });
    }
  }
  return out;
}

/** Squad names, in order. */
export function groupIds(block: BlockDef): string[] {
  return block.groups.map((g) => g.id);
}

function inside(it: BlockItem, cols: number, rows: number): boolean {
  const ok = (...v: number[]) => v.every(Number.isFinite);
  const eps = 1e-8;
  if (isRectItem(it)) {
    const [x, y, w, h] = it.rect;
    return (
      ok(x, y, w, h) &&
      x >= 0 &&
      y >= 0 &&
      w > 0 &&
      h > 0 &&
      x + w <= cols + eps &&
      y + h <= rows + eps
    );
  }
  const [x, y] = it.at;
  return ok(x, y) && x >= 0 && y >= 0 && x <= cols && y <= rows;
}

const fraction = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const unitPoint = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(fraction);

/** Does `id` name something a gate rule of this kind can wait for? */
function ruleTarget(block: BlockDef, when: GateRule['when'], id: string): boolean {
  if (when === 'squads') return block.groups.some((g) => g.id === id);
  const kind = block.items.find((i) => i.id === id)?.kind;
  return when === 'targets' ? kind === 'target' : kind === 'capture' || kind === 'objective';
}

/** Does `id` name something a cue can wait for? */
function cueRef(block: BlockDef, id: string | readonly string[] | undefined): boolean {
  if (typeof id === 'object') return id.length > 0 && id.every((x) => cueRef(block, x));
  const kind = block.items.find((i) => i.id === id)?.kind;
  if (!kind) return block.groups.some((g) => g.id === id);
  return ['gate', 'capture', 'objective', 'target', 'cover', 'cue'].includes(kind);
}

const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === 'string');
const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);
const seconds = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function validRule(v: unknown): boolean {
  const r = v as GateRule | null;
  return (
    !!r &&
    ['targets', 'flag', 'squads'].includes(r.when) &&
    strings(r.ids) &&
    optional(r.delay, seconds)
  );
}

function validSign(v: unknown): boolean {
  const s = v as SignText | null;
  return !!s && typeof s.text === 'string' && optional(s.frame, isFrameId);
}

/** A gate's rule and a cue's fields have the right shape (the rest is `validDetails`). */
function validCourseItem(i: BlockItem): boolean {
  if (i.kind === 'gate') {
    return optional(i.opens, validRule);
  }
  if (i.kind === 'prop') return optional(i.sign, validSign);
  if (i.kind !== 'cue') return true;
  return (
    CUE_MOMENTS.includes(i.on) &&
    strings(i.say) &&
    optional(i.of, (v) => typeof v === 'string' || strings(v)) &&
    optional(i.until, (v) => typeof v === 'string' || strings(v)) &&
    optional(i.by, (v) => typeof v === 'string') &&
    optional(i.one, (v) => v === true) &&
    optional(i.again, (v) => v === true) &&
    optional(i.light, (v) => typeof v === 'string') &&
    optional(i.who, (v) => typeof v === 'string') &&
    optional(i.seconds, seconds) &&
    optional(i.stand, (v) => validTuple(v, 2)) &&
    optional(i.arrows, (v) => v === 'walk' || v === 'sprint') &&
    optional(i.paint, (v) => (CUE_PAINTS as readonly unknown[]).includes(v)) &&
    optional(i.from, seconds) &&
    optional(i.to, seconds) &&
    optional(i.as, (v) => CLASSES.some((c) => c.id === (v as ClassId))) &&
    optional(i.not, (v) => CLASSES.some((c) => c.id === (v as ClassId))) &&
    optional(i.offer, (v) => CLASSES.some((c) => c.id === (v as ClassId)))
  );
}

/** Kind-specific fields that a hand-edited file could get wrong. */
function validDetails(it: BlockItem, block: BlockDef): boolean {
  const surface = (id: string | undefined) =>
    id === undefined || block.items.some((r) => r.kind === 'raised' && r.id === id);
  switch (it.kind) {
    case 'wall':
      return surface(it.firingSurface);
    case 'cover':
      return (
        surface(it.firingSurface) &&
        (it.bullet === undefined || fraction(it.bullet)) &&
        (it.lobbed === undefined || fraction(it.lobbed))
      );
    case 'ladder':
      return (
        unitPoint(it.bottom) &&
        unitPoint(it.top) &&
        (it.bottom[0] !== it.top[0] || it.bottom[1] !== it.top[1])
      );
    case 'prop':
      return typeof it.image === 'string' && isImageKey(it.image);
    case 'target':
      return (
        (it.hp === undefined || (Number.isFinite(it.hp) && it.hp > 0)) &&
        (it.armor === undefined || fraction(it.armor))
      );
    case 'gate':
      return (
        !it.opens ||
        (it.opens.ids.length > 0 &&
          it.opens.ids.every((id) => ruleTarget(block, it.opens!.when, id)))
      );
    case 'cue':
      return (
        ((it.of === undefined && it.on !== 'event') || cueRef(block, it.of)) &&
        (it.until === undefined || cueRef(block, it.until)) &&
        (it.by === undefined || block.items.some((n) => n.kind === 'npc' && n.id === it.by)) &&
        (it.who === undefined || block.items.some((c) => c.kind === 'cue' && c.id === it.who)) &&
        (it.light === undefined || cueRef(block, it.light))
      );
    case 'station':
      return STATION_IDS.has(it.station);
    case 'npc':
      return (
        isNpcKey(it.npc) &&
        (it.to === undefined ||
          (Array.isArray(it.to) && it.to.length === 2 && it.to.every(Number.isFinite))) &&
        (it.facing === undefined || Number.isFinite(it.facing))
      );
    default:
      return true;
  }
}

/** Can you walk onto the block from any side (a walkable tile on its outer row)? */
export function walkableEdge(block: BlockDef): boolean {
  const g = block.ground;
  const rows = g.length;
  const cols = g[0]?.length ?? 0;
  const ok = (ch: string | undefined) => !!ch && isGroundKind(ch) && GROUND[ch].passable;
  for (let x = 0; x < cols; x++) if (ok(g[0]![x]) || ok(g[rows - 1]![x])) return true;
  for (let y = 0; y < rows; y++) if (ok(g[y]![0]) || ok(g[y]![cols - 1])) return true;
  return false;
}

/** The side of its block an entrance (or any point) is nearest. */
export function nearestSide(block: BlockDef, [x, y]: CellPoint): Side {
  const { w, h } = blockSize(block);
  const d: [Side, number][] = [
    ['n', y],
    ['s', h - y],
    ['w', x],
    ['e', w - x],
  ];
  return d.reduce((m, c) => (c[1] < m[1] ? c : m))[0];
}

/** A spawn must stand on open ground: walkable tile, not in a wall, cover, water or shut gate. */
export function spawnBlocked(block: BlockDef, [x, y]: CellPoint): boolean {
  const tile = block.ground[Math.floor(y)]?.[Math.floor(x)];
  if (!tile || !isGroundKind(tile) || !GROUND[tile].passable) return true;
  return block.items.some((it) => {
    if (!isRectItem(it)) return false;
    const solid =
      it.kind === 'wall' ||
      it.kind === 'cover' ||
      it.kind === 'water' ||
      (it.kind === 'gate' && !it.open);
    const [rx, ry, w, h] = it.rect;
    return solid && x >= rx && x < rx + w && y >= ry && y < ry + h;
  });
}

/**
 * A ladder end where a soldier can't stand: too close to a raised floor's edge (the climb stops
 * just short), or inside a wall. Ends must sit clear inside or clear outside the raised ground.
 */
function ladderEndBlocked(block: BlockDef, it: Extract<BlockItem, { kind: 'ladder' }>): boolean {
  const cs = block.cellSize ?? BLOCK_TUNING.cellSize;
  const r = DEFAULT_TUNING.soldier.wallRadius / cs;
  const [lx, ly, lw, lh] = it.rect;
  return [it.bottom, it.top].some(([fx, fy]) => {
    const x = lx + lw * fx;
    const y = ly + lh * fy;
    if (spawnBlocked(block, [x, y])) return true;
    return block.items.some((o) => {
      if (o.kind !== 'raised') return false;
      const [rx, ry, w, h] = o.rect;
      const insideX = x > rx - r && x < rx + w + r;
      const insideY = y > ry - r && y < ry + h + r;
      const nearX = Math.min(Math.abs(x - rx), Math.abs(x - rx - w)) < r;
      const nearY = Math.min(Math.abs(y - ry), Math.abs(y - ry - h)) < r;
      return (insideY && nearX) || (insideX && nearY);
    });
  });
}

/**
 * A placed wall or cover on the outer row of tiles would block what the tiles say is open, and
 * the neighbour can't see it: edges are paint only (use wall or rock tiles there).
 */
function touchesEdge(rect: CellRect, cols: number, rows: number): boolean {
  const [x, y, w, h] = rect;
  return x < 1 || y < 1 || x + w > cols - 1 || y + h > rows - 1;
}

// ---------------------------------------------------------------------------------------------
// JSON

export type ParseResult = { ok: true; block: BlockDef } | { ok: false; key: string };

/** Reads a downloaded/shared block. Shape errors come back as a strings.ts key. */
export function parseBlock(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, key: 'editor.load.notJson' };
  }
  return parseBlockObject(raw);
}

/** Checks an already-parsed object (e.g. an official block's imported JSON). */
export function parseBlockObject(raw: unknown): ParseResult {
  if (!raw || typeof raw !== 'object') return { ok: false, key: 'editor.load.notBlock' };
  const b = raw as Partial<BlockDef>;
  const version = (raw as { v?: unknown }).v;
  if (version !== BLOCK_VERSION && version !== 1 && version !== 2 && version !== 3) {
    return { ok: false, key: 'editor.load.version' };
  }
  if (typeof b.id !== 'string' || !Array.isArray(b.ground) || !Array.isArray(b.items)) {
    return { ok: false, key: 'editor.load.notBlock' };
  }
  const cols = typeof b.ground[0] === 'string' ? b.ground[0].length : 0;
  if (
    !validSide(cols) ||
    !validSide(b.ground.length) ||
    !b.ground.every((r) => typeof r === 'string' && r.length === cols && [...r].every(isGroundKind))
  ) {
    return { ok: false, key: 'editor.load.notBlock' };
  }
  if (
    b.mist !== undefined &&
    (!Array.isArray(b.mist) ||
      b.mist.length !== b.ground.length ||
      !b.mist.every((r) => typeof r === 'string' && r.length === cols && /^[0-3]+$/.test(r)))
  ) {
    return { ok: false, key: 'editor.load.notBlock' };
  }
  if (
    b.heights !== undefined &&
    (!Array.isArray(b.heights) ||
      b.heights.length !== b.ground.length ||
      !b.heights.every(
        (r) =>
          typeof r === 'string' &&
          r.length === cols &&
          [...r].every((c) => HEIGHT_LETTERS.includes(c)),
      ))
  ) {
    return { ok: false, key: 'editor.load.notBlock' };
  }
  if (
    (b.kind !== undefined && b.kind !== 'scenario' && b.kind !== 'arena') ||
    (b.cellSize !== undefined && !(Number.isSafeInteger(b.cellSize) && b.cellSize > 0)) ||
    (b.extent !== undefined && !validExtent(b.extent, b.cellSize, cols, b.ground.length)) ||
    !b.items.every((i) => {
      if (version === 1 && i?.kind === ('soldier' as string)) return true;
      const def = i && typeof i === 'object' && ITEM_KINDS.find((k) => k.kind === i.kind);
      if (!def || !validCourseItem(i)) return false;
      return def.shape === 'rect'
        ? validTuple((i as { rect?: unknown }).rect, 4)
        : validTuple((i as { at?: unknown }).at, 2);
    })
  ) {
    return { ok: false, key: 'editor.load.notBlock' };
  }
  // Versions 1 and 2 had edge tags; their edges were painted to match, so the paint is enough.
  const { edges: _edges, ...rest } = b as Partial<BlockDef> & { edges?: unknown };
  void _edges;
  // Entrances' arrival settings: keep what's valid.
  rest.items = (rest.items ?? []).map((i) => {
    // An unknown prop is drawn as its material.
    if ('prop' in i && !isPropKey(i.prop)) {
      const { prop: _p, facing: _f, ...plain } = i as typeof i & { facing?: unknown };
      void [_p, _f];
      return plain as BlockItem;
    }
    if ((i.kind !== 'entrance' && i.kind !== 'spawn') || !('arrival' in i)) return i;
    const arrival = sanitizeArrival((i as { arrival?: unknown }).arrival);
    const { arrival: _a, ...plain } = i as typeof i & { arrival?: unknown };
    void _a;
    return arrival ? { ...plain, arrival } : plain;
  });
  const named: BlockDef = {
    ...(rest as BlockDef),
    v: BLOCK_VERSION,
    name: typeof b.name === 'string' ? b.name : b.id,
  };
  if (named.training !== true) delete named.training;
  if (b.role !== undefined && b.role !== 'start' && b.role !== 'hq') delete named.role;
  if (version === 1) return { ok: true, block: migrateV1(named as unknown as V1Block) };
  if (!Array.isArray(b.groups)) return { ok: false, key: 'editor.load.notBlock' };
  return { ok: true, block: named };
}

const validTuple = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));

function validExtent(
  e: { width: number; height: number },
  cs: number | undefined,
  cols: number,
  rows: number,
): boolean {
  return (
    !!e &&
    cs !== undefined &&
    Number.isSafeInteger(e.width) &&
    Number.isSafeInteger(e.height) &&
    Math.ceil(e.width / cs) === cols &&
    Math.ceil(e.height / cs) === rows
  );
}

type V1Item = (BlockItem | { kind: 'soldier'; at: CellPoint; role: RoleId }) & {
  id: string;
  priority: Priority;
  group?: string;
  anchor?: boolean;
};
type V1Block = Omit<BlockDef, 'v' | 'items' | 'groups'> & { v: 1; items: V1Item[] };

/**
 * Version 1 placed soldiers one by one. Each v1 group (ungrouped soldiers: one squad) becomes a
 * squad whose roster is its soldiers and whose rally points are where they stood.
 */
export function migrateV1(b: V1Block): BlockDef {
  const groups: BlockGroup[] = [];
  const rallies: BlockItem[] = [];
  const used = new Set(b.items.map((i) => i.id));
  const fresh = (base: string) => {
    for (let n = 1; ; n++) {
      if (!used.has(`${base}-${n}`)) {
        used.add(`${base}-${n}`);
        return `${base}-${n}`;
      }
    }
  };
  for (const it of b.items) {
    if (it.kind !== 'soldier') continue;
    const gid = it.group ?? 'squad';
    let g = groups.find((x) => x.id === gid);
    if (!g) groups.push((g = { id: gid, units: [] }));
    g.units.push({ role: it.role, priority: it.priority });
    const near = rallies.some(
      (r) =>
        r.group === gid && 'at' in r && Math.hypot(r.at[0] - it.at[0], r.at[1] - it.at[1]) < 0.75,
    );
    if (!near)
      rallies.push({ id: fresh('rally'), kind: 'rally', at: it.at, group: gid, priority: 0 });
  }
  const kept = new Set(groups.map((g) => g.id));
  const items: BlockItem[] = [];
  for (const it of b.items) {
    if (it.kind === 'soldier') continue;
    const { anchor: _anchor, group, ...rest } = it;
    void _anchor;
    const keepGroup = it.kind === 'capture' && group && kept.has(group);
    items.push((keepGroup ? { ...rest, group } : rest) as BlockItem);
  }
  return { ...b, v: BLOCK_VERSION, items: [...items, ...rallies], groups };
}

/** Stable, diff-friendly JSON: one ground row and one item per line. */
export function blockToJson(block: BlockDef): string {
  const rows = block.ground.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
  const items = block.items.map((i) => `    ${JSON.stringify(i)}`).join(',\n');
  const groups = block.groups.map((g) => `    ${JSON.stringify(g)}`).join(',\n');
  return (
    `{\n  "v": ${block.v},\n  "id": ${JSON.stringify(block.id)},\n` +
    `  "name": ${JSON.stringify(block.name)},\n` +
    (block.kind ? `  "kind": ${JSON.stringify(block.kind)},\n` : '') +
    (block.training ? `  "training": true,\n` : '') +
    (block.role ? `  "role": ${JSON.stringify(block.role)},\n` : '') +
    (block.maxCount !== undefined ? `  "maxCount": ${block.maxCount},\n` : '') +
    (block.cellSize ? `  "cellSize": ${block.cellSize},\n` : '') +
    (block.extent ? `  "extent": ${JSON.stringify(block.extent)},\n` : '') +
    `  "ground": [\n${rows}\n  ],\n` +
    (block.mist ? `  "mist": ${JSON.stringify(block.mist)},\n` : '') +
    (block.heights
      ? `  "heights": [\n${block.heights.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ],\n`
      : '') +
    `  "items": [${items ? `\n${items}\n  ` : ''}],\n` +
    `  "groups": [${groups ? `\n${groups}\n  ` : ''}]\n}\n`
  );
}

// ---------------------------------------------------------------------------------------------
// Many blocks in one file: My blocks' Export all, and what a set of blocks is handed
// over as to become the official ones.

export const BUNDLE_FORMAT = 'army-of-one-blocks';

/** Every block in one JSON file. */
export function blocksToBundle(blocks: readonly BlockDef[]): string {
  return `${JSON.stringify({ format: BUNDLE_FORMAT, v: 1, blocks }, null, 1)}\n`;
}

/**
 * The blocks in a file: an Export all, a list of blocks, or one block. Blocks that don't read are
 * counted, not returned. Null if the file isn't JSON or holds no blocks at all.
 */
export function parseBundle(text: string): { blocks: BlockDef[]; bad: number } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && (raw as { format?: unknown }).format === BUNDLE_FORMAT
      ? (((raw as { blocks?: unknown }).blocks as unknown[]) ?? [])
      : [raw];
  if (!Array.isArray(list) || list.length === 0) return null;
  const blocks: BlockDef[] = [];
  let bad = 0;
  for (const item of list) {
    const res = parseBlockObject(item);
    if (res.ok) blocks.push(res.block);
    else bad++;
  }
  return blocks.length || bad ? { blocks, bad } : null;
}

/**
 * (PHASE17) The dev arena ([D142]): a TABS-style balance test. Two sides of AI soldiers (roles and
 * counts), each with a skill preset (HUMAN = the player's stats with no AI handicaps, or the CPU
 * at a difficulty), barriers switched on per side at fixed spots, and GO. Both sides roam the same rally points,
 * meet by sight and fight until one side is gone. `runArena` plays it headless; `runArenaBatch` repeats it with the
 * formations jittered for win rates. Pure and deterministic.
 */
import { parseAutopilotTuning } from '../content/autopilot-tuning';
import { DIFFICULTY } from '../content/difficulty';
import { ROLES } from '../content/roles';
import {
  DEFAULT_TUNING,
  mergeDeep,
  WEATHER_TUNING,
  withTuning,
  type AiTactics,
  type DeepPartial,
  type Tuning,
} from '../content/tuning';
import type { BaseRoleId, RoleId } from '../contracts/mission';
import { createRng, nextFloat } from '../sim/core/rng';
import { secondsToTicks, type Tick } from '../sim/core/time';
import type { Vec2 } from '../sim/core/vec';
import { createWorld, step, type World } from '../sim/sim';
import {
  borderWalls,
  type CoverDef,
  type CoverMaterial,
  type MapDef,
  type Rect,
  type SquadDef,
  type WeatherKind,
} from '../sim/world/map';
import { generateWeather } from './weather';
import { isArenaDoc, parseBlockObject, type BlockDef } from './block';
import { scenarioContent, scenarioExtent } from './scenario';
import {
  ARENA_CELL,
  arenaMines,
  arenaTerrain,
  ARENA_TERRAINS,
  type ArenaTerrain,
  type TerrainPieces,
} from './arena-terrain';
import { addPaintedOutcrops, maskRects } from './assemble';
import { coveredFrom, type Behavior } from '../sim/ai/brain';
import { forgetTeamTuning } from '../sim/ai/field';
import type { SimEvent } from '../sim/events';
import { driveOf, isEligible } from '../sim/entities/soldier';

export { ARENA_TERRAINS, type ArenaTerrain };

export type ArenaPreset = 'autopilot' | 'human' | 'easy' | 'normal' | 'hard';
export const ARENA_PRESETS: readonly ArenaPreset[] = [
  'human',
  'autopilot',
  'easy',
  'normal',
  'hard',
];

export interface ArenaSide {
  preset: ArenaPreset;
  /** TODO (#90): the old roles only; let a side field loadouts and vehicles as configured. */
  units: Partial<Record<BaseRoleId, number>>;
  /**
   * Squad tactics (`tuning.ai.tactics`, at the preset's difficulty). Default on ([D201]); false:
   * the old AI, to compare against.
   */
  tactics?: boolean;
  /** (Prototype) Tactics knobs on top of the preset's (the CLI's `--tac`, for trying ideas). */
  tacticsTuning?: Partial<AiTactics>;
  /**
   * Dug in: it holds its ground (never moves, only turns and shoots) in a line behind sandbags
   * just in front of its start. For attack-into-a-position tests (a minefield, an MG nest).
   */
  dugIn?: boolean;
}

/** A placed piece: cover of a material, or a rock (a solid wall). */
export interface ArenaPiece {
  kind: CoverMaterial | 'rock';
  x: number;
  y: number;
  /** Long side along y instead of x. */
  vertical?: boolean;
}

/** Which halves of the field a kind of barrier is on. */
export type BarrierSides = 'none' | 'left' | 'right' | 'both';
export const BARRIER_SIDES: readonly BarrierSides[] = ['none', 'left', 'right', 'both'];
export const BARRIER_KINDS: readonly ArenaPiece['kind'][] = [
  'sandbags',
  'crate',
  'fence',
  'halfWall',
  'rock',
  'drum',
];

export const ARENA_WEATHER = [
  'clear',
  'fog',
  'rain',
  'thunderstorm',
  'snow',
] as const satisfies readonly ('clear' | WeatherKind)[];

/** Small: one screen; large: about 2.6× the ground, for long sight lines and flanking room. */
export type ArenaSize = 'small' | 'large';
export const ARENA_SIZES: Readonly<Record<ArenaSize, { w: number; h: number }>> = {
  small: { w: 1600, h: 1000 },
  large: { w: 2600, h: 1600 }, // TUNE
};

export interface ArenaConfig {
  size?: ArenaSize;
  /** A whole layout (woods, a town, …), the same on both halves. Default open. */
  terrain?: ArenaTerrain;
  /**
   * (2026-12, [D209]) An arena map made in the editor (`kind: 'arena'`): its ground and pieces
   * replace `terrain` and `size` (the arena's own spots scale to its size).
   */
  map?: BlockDef;
  /** Minefields: only the left (blue) side sets them off (the map's mines are the enemy's). */
  mines?: BarrierSides;
  weather?: (typeof ARENA_WEATHER)[number];
  water?: 'liquid' | 'frozen';
  roof?: BarrierSides;
  left: ArenaSide;
  right: ArenaSide;
  /** Each kind of barrier, on neither, one or both halves (at its fixed spots). */
  barriers: Partial<Record<ArenaPiece['kind'], BarrierSides>>;
  /** (2026-12) The Tuning tab's changes to the tactics AI (heat map included), for one or both sides. */
  tune?: ArenaTune;
  autopilot?: Tuning['autopilot'];
}

/** (2026-12) Values changed by hand in the arena's Tuning tab, on top of each side's preset. */
export interface ArenaTune {
  tactics: DeepPartial<AiTactics>;
  /** Which side's soldiers use them (default both: the other side keeps its preset's). */
  sides?: 'both' | 'left' | 'right';
}

/** The tuning a side's soldiers get from the Tuning tab (none if it isn't for that side). */
export function sideTune(cfg: ArenaConfig, side: 'left' | 'right'): DeepPartial<AiTactics> {
  const t = cfg.tune;
  if (!t) return {};
  const sides = t.sides ?? 'both';
  return sides === 'both' || sides === side ? t.tactics : {};
}

/**
 * Fixed spots for each kind of barrier on the left half (the right half mirrors them), laid out
 * so none overlap each other or the starting formations.
 */
export const BARRIER_SPOTS: Readonly<Record<ArenaPiece['kind'], readonly ArenaPiece[]>> = {
  sandbags: [
    { kind: 'sandbags', x: 480, y: 380, vertical: true },
    { kind: 'sandbags', x: 480, y: 620, vertical: true },
  ],
  crate: [
    { kind: 'crate', x: 560, y: 250 },
    { kind: 'crate', x: 560, y: 750 },
  ],
  fence: [
    { kind: 'fence', x: 640, y: 150, vertical: true },
    { kind: 'fence', x: 640, y: 850, vertical: true },
  ],
  halfWall: [
    { kind: 'halfWall', x: 420, y: 180, vertical: true },
    { kind: 'halfWall', x: 420, y: 820, vertical: true },
  ],
  rock: [
    { kind: 'rock', x: 700, y: 320 },
    { kind: 'rock', x: 700, y: 680 },
  ],
  // Not among the arena's own barriers; arena maps drawn in the editor can have them.
  picketFence: [],
  tree: [],
  furniture: [],
  drum: [
    { kind: 'drum', x: 520, y: 310 },
    { kind: 'drum', x: 520, y: 690 },
  ],
  window: [],
  bunkerWindow: [],
};

/** The arena's width and height for a setup, and its scale from the small one. */
export function arenaDims(cfg: Pick<ArenaConfig, 'size' | 'map'>): {
  w: number;
  h: number;
  sx: number;
  sy: number;
} {
  const { w, h } = cfg.map
    ? (({ width, height }) => ({ w: width, h: height }))(scenarioExtent(cfg.map))
    : ARENA_SIZES[cfg.size ?? 'small'];
  return { w, h, sx: w / ARENA_W, sy: h / ARENA_H };
}

/** The barrier pieces a setup puts on the field (spots spread out with the arena's size). */
export function arenaPieces(cfg: ArenaConfig): ArenaPiece[] {
  const { w, sx, sy } = arenaDims(cfg);
  const out: ArenaPiece[] = [];
  for (const kind of BARRIER_KINDS) {
    const sides = cfg.barriers?.[kind] ?? 'none';
    for (const p0 of BARRIER_SPOTS[kind]) {
      const p = { ...p0, x: p0.x * sx, y: p0.y * sy };
      if (sides === 'left' || sides === 'both') out.push(p);
      if (sides === 'right' || sides === 'both') out.push({ ...p, x: w - p.x });
    }
  }
  return out;
}

/** A stored setup, or the defaults for anything missing (old setups had hand-placed pieces). */
export function parseArenaConfig(raw: unknown, fallback: ArenaConfig): ArenaConfig {
  if (!raw || typeof raw !== 'object') return fallback;
  const o = raw as Omit<Partial<ArenaConfig>, 'roof'> & { roof?: unknown };
  const side = (s: unknown, d: ArenaSide): ArenaSide =>
    s && typeof s === 'object' && 'preset' in s && 'units' in s ? (s as ArenaSide) : d;
  const barriers: ArenaConfig['barriers'] = {};
  for (const k of BARRIER_KINDS) {
    const v = (o.barriers as Record<string, unknown> | undefined)?.[k];
    if (BARRIER_SIDES.includes(v as BarrierSides)) barriers[k] = v as BarrierSides;
  }
  const weather = ARENA_WEATHER.find((kind) => kind === o.weather) ?? fallback.weather;
  const size = (['small', 'large'] as const).find((k) => k === o.size);
  const terrain = ARENA_TERRAINS.find((k) => k === o.terrain);
  const mines = BARRIER_SIDES.find((k) => k === o.mines && k !== 'none');
  const parsed = o.map && typeof o.map === 'object' ? parseBlockObject(o.map) : null;
  const map = parsed?.ok && isArenaDoc(parsed.block) ? parsed.block : undefined;
  const tune =
    o.tune && typeof o.tune === 'object' && o.tune.tactics && typeof o.tune.tactics === 'object'
      ? {
          tactics: o.tune.tactics,
          ...(o.tune.sides === 'left' || o.tune.sides === 'right' ? { sides: o.tune.sides } : {}),
        }
      : undefined;
  return {
    ...(tune ? { tune } : {}),
    ...(o.autopilot ? { autopilot: parseAutopilotTuning(o.autopilot) } : {}),
    left: side(o.left, fallback.left),
    right: side(o.right, fallback.right),
    barriers,
    ...(size && size !== 'small' ? { size } : {}),
    ...(terrain && terrain !== 'open' ? { terrain } : {}),
    ...(map ? { map } : {}),
    ...(mines ? { mines } : {}),
    weather,
    water: o.water === 'liquid' || o.water === 'frozen' ? o.water : undefined,
    roof: o.roof === true ? 'both' : BARRIER_SIDES.find((side) => side === o.roof),
  };
}

export const ARENA_W = 1600;
export const ARENA_H = 1000;
/**
 * Where both sides roam: an X of points, corner to corner through the middle, with a point halfway
 * along each arm (so every role's leash reaches from one to the next and from its start).
 */
export const ARENA_RALLY: readonly Vec2[] = [
  { x: 200, y: 150 },
  { x: ARENA_W - 200, y: 150 },
  { x: 200, y: ARENA_H - 150 },
  { x: ARENA_W - 200, y: ARENA_H - 150 },
  { x: 500, y: 325 },
  { x: ARENA_W - 500, y: 325 },
  { x: 500, y: ARENA_H - 325 },
  { x: ARENA_W - 500, y: ARENA_H - 325 },
  { x: ARENA_W / 2, y: ARENA_H / 2 },
];
/** The rally points for an arena of this size: the small X, spread out, moved off anything solid. */
export function arenaRally(
  cfg: Pick<ArenaConfig, 'size' | 'map'>,
  solids: readonly Rect[] = [],
): Vec2[] {
  const { sx, sy } = arenaDims(cfg);
  return ARENA_RALLY.map((p) => clearSpot({ x: p.x * sx, y: p.y * sy }, solids));
}

/** The nearest point to `p` (on rings around it) with nothing solid within 28 units. */
function clearSpot(p: Vec2, solids: readonly Rect[]): Vec2 {
  const free = (q: Vec2) =>
    !solids.some(
      (r) => q.x > r.x - 28 && q.x < r.x + r.w + 28 && q.y > r.y - 28 && q.y < r.y + r.h + 28,
    );
  if (free(p)) return p;
  for (let r = 24; r <= 240; r += 24) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if (free(q)) return q;
    }
  }
  return p;
}

/** Where each side's formation starts (its centre x), and the ground kept clear around it. */
export function arenaHome(cfg: Pick<ArenaConfig, 'size' | 'map'>, side: 'left' | 'right'): number {
  const { w, sx } = arenaDims(cfg);
  return side === 'left' ? 260 * sx : w - 260 * sx;
}

export function formationZone(
  cfg: Pick<ArenaConfig, 'size' | 'map'>,
  side: 'left' | 'right',
): Rect {
  const { h } = arenaDims(cfg);
  const x = arenaHome(cfg, side);
  return { x: x - 150, y: h / 2 - 240, w: 300, h: 480 };
}

/** How long a fight may run before it's a draw: longer on the large field. */
export function arenaMaxTicks(cfg: Pick<ArenaConfig, 'size' | 'map'>): Tick {
  const { w, h } = arenaDims(cfg);
  return secondsToTicks(w * h > ARENA_W * ARENA_H * 1.5 ? 300 : 180);
}

/** Most soldiers per side. */
export const ARENA_MAX_PER_SIDE = 40;

/**
 * The AI skill for a preset. HUMAN: the player's stats, no AI handicaps (sees as far as the
 * screen, reacts like a person, aims straight, no burst pauses). CPU: the difficulty's tuning.
 */
export function presetSkill(
  p: ArenaPreset,
  tactics = false,
  more: Partial<AiTactics> = {},
  /** (2026-12) The Tuning tab's values, merged in last (deeply). */
  tune: DeepPartial<AiTactics> = {},
): Partial<Tuning['ai']> {
  const diff =
    DIFFICULTY[p === 'human' || p === 'autopilot' ? 'normal' : p].tuning.ai?.tactics ?? {};
  const tac: AiTactics = {
    ...mergeDeep(DEFAULT_TUNING.ai.tactics, diff),
    ...more,
    enabled: tactics,
  };
  return { ...presetBase(p), tactics: { ...mergeDeep(tac, tune), enabled: tactics } };
}

/** (2026-12) A side's AI skill in this setup (its preset, its knobs, the Tuning tab's values). */
export function sideSkill(cfg: ArenaConfig, side: 'left' | 'right'): Partial<Tuning['ai']> {
  const s = cfg[side];
  return presetSkill(s.preset, s.tactics ?? true, s.tacticsTuning, sideTune(cfg, side));
}

/**
 * (2026-12) The Tuning tab, live: gives a running fight's squads the setup's current skill (the
 * heat map's own settings are read afresh). The fight carries on; only the AI's numbers change.
 */
export function retuneArenaWorld(world: World, cfg: ArenaConfig): void {
  for (const sq of world.map.squads ?? []) {
    if (sq.id !== 'left' && sq.id !== 'right') continue;
    (sq as { skill?: Partial<Tuning['ai']> }).skill = sideSkill(cfg, sq.id);
  }
  world.tuning.autopilot = cfg.autopilot;
  forgetTeamTuning(world);
}

function presetBase(p: ArenaPreset): Partial<Tuning['ai']> {
  if (p === 'human' || p === 'autopilot') {
    return {
      sightRange: 900, // TUNE: about what a player sees on screen
      reactionSeconds: 0.25, // TUNE: a person's reaction
      aimError: 0,
      distanceAimError: 0,
      burstPauseSeconds: 0,
    };
  }
  const { tactics: _tactics, ...rest } = DIFFICULTY[p].tuning.ai ?? {};
  return rest as Partial<Tuning['ai']>;
}

/** The arena's world tuning: everyone awake from the start. */
export function arenaTuning(base: Tuning = DEFAULT_TUNING): Tuning {
  return withTuning(base, { ai: { enabled: true, wakeRadius: 5000, sleepRadius: 6000 } });
}

export const PIECE_SIZE: Readonly<Record<ArenaPiece['kind'], { w: number; h: number }>> = {
  sandbags: { w: 90, h: 22 },
  crate: { w: 44, h: 44 },
  drum: { w: 30, h: 30 },
  picketFence: { w: 128, h: 13 },
  tree: { w: 40, h: 40 },
  furniture: { w: 80, h: 28 },
  fence: { w: 120, h: 10 },
  halfWall: { w: 120, h: 18 },
  window: { w: 60, h: 18 },
  bunkerWindow: { w: 60, h: 24 },
  rock: { w: 70, h: 70 },
};

function pieceRect(p: ArenaPiece): Rect {
  const s = PIECE_SIZE[p.kind];
  const w = p.vertical ? s.h : s.w;
  const h = p.vertical ? s.w : s.h;
  return { x: p.x - w / 2, y: p.y - h / 2, w, h };
}

/** Grid positions for `n` soldiers in a block centred at x, facing the other side. */
/**
 * A side's starting block, roomy enough that nobody starts touching: soldiers ~1.3 m apart,
 * vehicles a body's width apart (they used to start bumper to bumper and ram each other).
 */
function formation(
  roles: readonly RoleId[],
  cx: number,
  cy: number,
  rng: ReturnType<typeof createRng>,
): Vec2[] {
  const n = roles.length;
  const rows = Math.max(1, Math.ceil(Math.sqrt(n * 1.6)));
  const cols = Math.ceil(n / rows);
  let body = 0;
  for (const r of roles) body = Math.max(body, driveOf(DEFAULT_TUNING, r)?.bodyRadius ?? 0);
  const gap = body > 0 ? body * 2 + 40 : 58;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / rows);
    const r = i % rows;
    out.push({
      x: cx + (c - (cols - 1) / 2) * gap + (nextFloat(rng) - 0.5) * 16,
      y: cy + (r - (rows - 1) / 2) * gap + (nextFloat(rng) - 0.5) * 16,
    });
  }
  return out;
}

/**
 * A dug-in side: soldiers in columns of up to 8, the front column just behind a wall of sandbags
 * (vertical pieces, end to end), all facing the other side (`dir` +1: right).
 */
function dugInLine(
  n: number,
  home: number,
  cy: number,
  dir: 1 | -1,
): { line: Vec2[]; sandbags: Rect[] } {
  const gap = 46;
  const rows = Math.min(8, n);
  const cols = Math.ceil(n / rows);
  const front = home + dir * ((cols - 1) / 2) * gap;
  const line: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / rows);
    const r = i % rows;
    line.push({ x: front - dir * c * gap, y: cy + (r - (rows - 1) / 2) * gap });
  }
  const top = cy - ((rows - 1) / 2) * gap - 40;
  const bottom = cy + ((rows - 1) / 2) * gap + 40;
  const x = front + dir * 34 - 11;
  const sandbags: Rect[] = [];
  for (let y = top; y < bottom; y += 92)
    sandbags.push({ x, y, w: 22, h: Math.min(90, bottom - y) });
  return { line, sandbags };
}

/** The arena's map: an open field, the pieces, and one squad per side (formations jittered by seed). */
export function arenaMap(cfg: ArenaConfig, seed = 0): MapDef {
  const rng = createRng(seed >>> 0);
  const { w: W, h: H, sx, sy } = arenaDims(cfg);
  // (2026-12, [D209]) An editor-made arena map: its own walls (border included), ground and
  // pieces; spawns, squads and objectives in it are the arena's to place.
  const doc = cfg.map ? scenarioContent(cfg.map, 'dev-arena', 'arena.title') : undefined;
  const terrain: TerrainPieces = doc
    ? {
        walls: doc.walls,
        cover: doc.cover ?? [],
        concealment: doc.concealment ?? [],
        roofs: doc.roofs ?? [],
      }
    : arenaTerrain(cfg.terrain ?? 'open', W, H, [
        formationZone(cfg, 'left'),
        formationZone(cfg, 'right'),
      ]);
  const painted = terrain.ground;
  if (painted) {
    const { length: rows } = painted;
    const cols = painted[0]!.length;
    addPaintedOutcrops(
      maskRects(cols, rows, ARENA_CELL, (x, y) => painted[y]?.[x] === 'O'),
      terrain.concealment,
    );
  }
  const cover: CoverDef[] = [...terrain.cover];
  // Dug-in sides: a line of soldiers behind a line of sandbags.
  const rolesOf = (side: 'left' | 'right'): RoleId[] => {
    const out: RoleId[] = [];
    for (const r of ROLES) for (let k = 0; k < (cfg[side].units[r.id] ?? 0); k++) out.push(r.id);
    return out.slice(0, ARENA_MAX_PER_SIDE);
  };
  const dugLines = new Map<'left' | 'right', Vec2[]>();
  for (const side of ['left', 'right'] as const) {
    const n = rolesOf(side).length;
    if (!cfg[side].dugIn || n === 0) continue;
    const { line, sandbags } = dugInLine(n, arenaHome(cfg, side), H / 2, side === 'left' ? 1 : -1);
    dugLines.set(side, line);
    sandbags.forEach((rect, i) =>
      cover.push({ id: `dug-${side}-${i}`, rect, material: 'sandbags' }),
    );
  }
  const walls: Rect[] = doc ? [...terrain.walls] : [...borderWalls(W, H), ...terrain.walls];
  arenaPieces(cfg).forEach((p, i) => {
    if (p.kind === 'rock') walls.push(pieceRect(p));
    else cover.push({ id: `piece-${i}`, rect: pieceRect(p), material: p.kind });
  });
  const water: Rect[] = [
    ...(doc?.water ?? []),
    ...(cfg.water ? [{ x: 355 * sx, y: 260 * sy, w: 65, h: 480 * sy }] : []),
  ];
  const solids = [...walls, ...cover.map((c) => c.rect), ...water];
  const rally = arenaRally(cfg, solids);
  const squad = (side: 'left' | 'right'): SquadDef | null => {
    const s = cfg[side];
    const list = rolesOf(side);
    if (list.length === 0) return null;
    const placed = dugLines.get(side) ?? formation(list, arenaHome(cfg, side), H / 2, rng);
    // On a drawn map the formation may land on something solid: step off it.
    const at = doc ? placed.map((p) => clearSpot(p, solids)) : placed;
    return {
      id: side,
      ...(side === 'left' ? { team: 'player' as const } : {}),
      ...(s.dugIn ? { hold: true as const } : {}),
      skill: sideSkill(cfg, side),
      ...(s.preset === 'autopilot' ? { autopilot: true } : {}),
      members: list.map((role, i) => ({
        role,
        position: at[i]!,
        facing: side === 'left' ? 0 : Math.PI,
      })),
      order: { kind: 'guard' },
      // (PHASE24) Both sides roam the same points: an X from corner to corner through the
      // middle. They meet by sight, as in a real level.
      rally: rally.map((p) => ({ ...p })),
    };
  };
  const weather =
    cfg.weather && cfg.weather !== 'clear'
      ? generateWeather(cfg.weather, `arena:${seed}`, W, H)
      : undefined;
  if (weather?.kind === 'thunderstorm') {
    weather.openingStrikeTick = secondsToTicks(WEATHER_TUNING.arenaOpeningStrikeSeconds);
  }
  const leftRoof = { x: 520 * sx, y: 500 * sy - 75, w: 250, h: 150 };
  const roofs: Rect[] = [...terrain.roofs];
  if (cfg.roof === 'left' || cfg.roof === 'both') roofs.push(leftRoof);
  if (cfg.roof === 'right' || cfg.roof === 'both') {
    roofs.push({ ...leftRoof, x: W - leftRoof.x - leftRoof.w });
  }
  const mineSolids = [...walls, ...cover.map((c) => c.rect)];
  const mines = [
    ...(doc?.mines ?? []),
    ...(cfg.mines === 'left' || cfg.mines === 'both' ? arenaMines('left', W, H, mineSolids) : []),
    ...(cfg.mines === 'right' || cfg.mines === 'both' ? arenaMines('right', W, H, mineSolids) : []),
  ];
  // What the drawn map brings besides (ground, mist, gates, raised ground, ladders, props…).
  const extra: Partial<MapDef> = doc ? { ...doc } : {};
  for (const k of ['squads', 'capturePoints', 'turrets', 'spawnPoints', 'mines'] as const)
    delete extra[k];
  return {
    ...extra,
    id: 'dev-arena',
    nameKey: 'arena.title',
    width: W,
    height: H,
    walls,
    water,
    ...(cfg.water === 'frozen' ? { ice: true } : {}),
    ...(roofs.length ? { roofs } : {}),
    ...(painted ? { ground: { cellSize: ARENA_CELL, rows: painted } } : {}),
    cover,
    ...(terrain.concealment.length ? { concealment: terrain.concealment } : {}),
    ...(mines.length ? { mines } : {}),
    ...(weather ? { weather } : {}),
    // Unused (nobody deploys here), but every map has one.
    spawnPoints: [
      {
        id: 'arena',
        nameKey: 'arena.title',
        position: { x: 40, y: 40 },
        facing: 0,
        kind: 'initial',
      },
    ],
    // Which side spawns (and so acts) first alternates with the seed: no first-mover bias.
    squads: (seed % 2 ? [squad('right'), squad('left')] : [squad('left'), squad('right')]).filter(
      (q): q is SquadDef => q !== null,
    ),
    aiSeed: seed >>> 0,
  };
}

export interface ArenaState {
  /** Alive soldiers per side. */
  left: number;
  right: number;
  /** 'left' / 'right' once one side is gone, 'draw' if both are (or time ran out). */
  winner: 'left' | 'right' | 'draw' | null;
  tick: Tick;
}

export function arenaState(world: World, maxTicks: Tick = secondsToTicks(180)): ArenaState {
  let left = 0;
  let right = 0;
  for (const s of world.state.soldiers) {
    if (!s.alive || !s.ai) continue;
    if (s.team === 'enemy') right++;
    else left++;
  }
  const tick = world.state.tick;
  const winner =
    left === 0 && right === 0
      ? 'draw'
      : left === 0
        ? 'right'
        : right === 0
          ? 'left'
          : tick >= maxTicks
            ? 'draw'
            : null;
  return { left, right, winner, tick };
}

export function createArenaWorld(cfg: ArenaConfig, seed = 0, base?: Tuning): World {
  // (2026-12) The Tuning tab's values for both sides are the map's own too (its grid, how often
  // soldiers write their presence).
  const both = cfg.tune && (cfg.tune.sides ?? 'both') === 'both';
  const tuning = both
    ? withTuning(arenaTuning(base), { ai: { tactics: cfg.tune!.tactics } })
    : arenaTuning(base);
  const w = createWorld(arenaMap(cfg, seed), {
    ...tuning,
    autopilot: cfg.autopilot ?? tuning.autopilot,
  });
  // Everyone awake and thinking from the first tick: no staggered wake-ups.
  // (PHASE24) Each soldier heads for a random rally point at GO (seeded), so both sides spread out
  // and run into each other.
  const rng = createRng((seed ^ 0x5eed) >>> 0);
  const rally = w.map.squads?.[0]?.rally ?? [];
  const mid = w.map.width / 2;
  for (const s of w.state.soldiers) {
    if (!s.ai || rally.length === 0) continue;
    s.ai.awake = true;
    s.ai.nextThink = 0;
    // A point on its own half or the middle: the far corners are past the AI's path search.
    const near = rally
      .map((p, k) => k)
      .filter((k) => k === rally.length - 1 || rally[k]!.x < mid === s.x < mid);
    const i = near[Math.min(near.length - 1, Math.floor(nextFloat(rng) * near.length))]!;
    s.ai.roamIdx = i;
    s.ai.roamSpot = { ...rally[i]! };
    s.ai.loiterUntil = undefined;
    s.ai.planTick = -secondsToTicks(60); // plan the first path at once
  }
  return w;
}

/** One arena tick: the plain sim, no arena-only AI (PHASE24: the old enemy radar is gone). */
export function arenaStep(world: World): readonly SimEvent[] {
  return step(world, NO_INPUT);
}

const NO_INPUT = new Map();

/**
 * What one side did in a fight, for judging the AI (the CLI prints these): how it spent its time
 * once it knew of a foe, how closely it bunched, and how it died.
 */
export interface ArenaSideStats {
  /** Soldier-seconds in each behaviour while a foe was known (seen or heard of, recently). */
  behavior: Partial<Record<Behavior, number>>;
  /** Sum and count of samples of the distance to the nearest living squadmate, in contact. */
  spacingSum: number;
  spacingN: number;
  /** Samples (in contact) with a squadmate within 1.5 m: one blast could take both. */
  huddled: number;
  deaths: number;
  /** Deaths to grenades, rockets, shells, mortar rounds and mines. */
  blastDeaths: number;
  /** Ticks on which one blast killed two or more of this side. */
  multiKills: number;
  /** Shots, throws and launches. */
  shots: number;
  /** Damage dealt to the other side. */
  damage: number;
  /** Deaths by role. */
  deathsByRole: Partial<Record<string, number>>;
  /** Hits on the other side (damage events). */
  hits: number;
  /** Shots fired with no foe in view in the last half second (covering / blind fire). */
  blindShots: number;
  /** Samples (in contact) in cover from the foe it knows of. */
  covered: number;
}

export interface ArenaStats {
  left: ArenaSideStats;
  right: ArenaSideStats;
}

export function emptyArenaStats(): ArenaStats {
  const side = (): ArenaSideStats => ({
    behavior: {},
    spacingSum: 0,
    spacingN: 0,
    huddled: 0,
    deaths: 0,
    blastDeaths: 0,
    multiKills: 0,
    shots: 0,
    damage: 0,
    deathsByRole: {},
    hits: 0,
    blindShots: 0,
    covered: 0,
  });
  return { left: side(), right: side() };
}

const SAMPLE_TICKS = 15;
const BLAST = /grenade|rocket|shell|mortar|mine|blast|explo/;

/** Adds one tick of a fight to the stats (call after each `arenaStep`). */
export function recordArenaStats(
  world: World,
  events: readonly SimEvent[],
  stats: ArenaStats,
): void {
  const st = world.state;
  const sideOf = (id: string | undefined): 'left' | 'right' | null => {
    if (!id) return null;
    const s = st.soldiers.find((o) => o.id === id);
    if (!s?.ai) return null;
    return s.team === 'enemy' ? 'right' : 'left';
  };
  const blastKills = { left: 0, right: 0 };
  for (const e of events) {
    if (e.kind === 'soldierDied') {
      const side = sideOf(e.id);
      if (!side) continue;
      const s = stats[side];
      s.deaths++;
      const role = st.soldiers.find((o) => o.id === e.id)?.roleId ?? 'rifleman';
      s.deathsByRole[role] = (s.deathsByRole[role] ?? 0) + 1;
      if (BLAST.test(e.cause)) {
        s.blastDeaths++;
        blastKills[side]++;
      }
    } else if (e.kind === 'damaged') {
      const by = sideOf(e.by);
      const to = sideOf(e.target);
      if (by && to && by !== to) {
        stats[by].damage += e.amount;
        stats[by].hits++;
      }
    } else if (
      e.kind === 'shotFired' ||
      e.kind === 'grenadeThrown' ||
      e.kind === 'rocketLaunched'
    ) {
      const id = 'by' in e ? e.by : undefined;
      const by = sideOf(id);
      if (by) {
        stats[by].shots++;
        const ai = st.soldiers.find((o) => o.id === id)?.ai;
        if (ai && !(ai.lastSeen && ai.targetId && st.tick - ai.lastSeen.tick <= 30)) {
          stats[by].blindShots++;
        }
      }
    }
  }
  for (const side of ['left', 'right'] as const)
    if (blastKills[side] >= 2) stats[side].multiKills++;
  if (st.tick % SAMPLE_TICKS !== 0) return;
  const dt = SAMPLE_TICKS / 60;
  const alive = st.soldiers.filter((s) => s.ai && isEligible(s));
  for (const s of alive) {
    const ai = s.ai!;
    const contact = !!ai.lastSeen && st.tick - ai.lastSeen.tick <= secondsToTicks(4);
    if (!contact) continue;
    const side = s.team === 'enemy' ? 'right' : 'left';
    const out = stats[side];
    out.behavior[ai.behavior] = (out.behavior[ai.behavior] ?? 0) + dt;
    if (coveredFrom(world, s, ai.lastSeen!)) out.covered++;
    let nearest = Infinity;
    for (const o of alive) {
      if (o === s || o.team !== s.team) continue;
      nearest = Math.min(nearest, Math.hypot(o.x - s.x, o.y - s.y));
    }
    if (nearest < Infinity) {
      out.spacingSum += nearest;
      out.spacingN++;
      if (nearest < 66) out.huddled++;
    }
  }
}

/** Plays one arena fight headless to the end (or `maxTicks`, a draw). */
export function runArena(
  cfg: ArenaConfig,
  seed = 0,
  maxTicks = arenaMaxTicks(cfg),
  stats?: ArenaStats,
  base?: Tuning,
): ArenaState {
  const w = createArenaWorld(cfg, seed, base);
  for (;;) {
    const st = arenaState(w, maxTicks);
    if (st.winner) return st;
    const events = arenaStep(w);
    if (stats) recordArenaStats(w, events, stats);
  }
}

export interface ArenaBatch {
  runs: number;
  left: number;
  right: number;
  draws: number;
  /** Mean battle time of a fight, seconds. */
  meanSeconds: number;
  /** Mean survivors of the winning side. */
  meanSurvivors: number;
}

/** `runs` fights with the formations jittered by seed: win rates. */
export function runArenaBatch(
  cfg: ArenaConfig,
  runs: number,
  firstSeed = 1,
  stats?: ArenaStats,
  base?: Tuning,
): ArenaBatch {
  const out: ArenaBatch = { runs, left: 0, right: 0, draws: 0, meanSeconds: 0, meanSurvivors: 0 };
  let survivors = 0;
  let wins = 0;
  for (let k = 0; k < runs; k++) {
    const r = runArena(cfg, firstSeed + k, arenaMaxTicks(cfg), stats, base);
    if (r.winner === 'left') out.left++;
    else if (r.winner === 'right') out.right++;
    else out.draws++;
    out.meanSeconds += r.tick / 60 / runs;
    if (r.winner === 'left' || r.winner === 'right') {
      survivors += r.winner === 'left' ? r.left : r.right;
      wins++;
    }
  }
  out.meanSurvivors = wins ? survivors / wins : 0;
  return out;
}

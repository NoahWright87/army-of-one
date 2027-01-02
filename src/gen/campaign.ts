/**
 * A random campaign: a generated world map, the
 * levels you've taken on it, and what carries over between them.
 *
 * - One level at a time: attacking a level makes it the active one, with the settings
 *   it starts with (mission id, budget, roles); until it's won it's
 *   the only level you can (re)enter.
 * - Winning it: its result keeps who survived; its battle time makes the enemy richer. What you
 *   gain is ground: a level next to the next one is another way in, with cooldowns of its own.
 * - Level tags are deterministic from the world: Elite enemies.
 * - Loadouts: picked before the first attack, then the same for the whole campaign.
 * - The campaign keeps copies of your blocks it was made from.
 *
 * Pure: storage and page links live in `src/app/campaign-storage.ts`.
 */
import { parseRoster, type Roster } from '../timeline/veterans';
import { OFFICIAL_BLOCKS } from '../content/blocks';
import { DIFFICULTY, isDifficulty, type Difficulty } from '../content/difficulty';
import {
  defaultLoadouts,
  isRosterKey,
  kitsOf,
  parseKit,
  parseLoadouts,
  rosterKey,
  type LoadoutSet,
  parseRig,
} from '../content/loadouts';
import { isRoleId, rosterOf } from '../content/roles';
import { BLOCK_TUNING } from '../content/tuning';
import type { KitId, RoleId, RosterKey } from '../contracts/mission';
import { createRng, nextFloat } from '../sim/core/rng';
import { TICKS_PER_SECOND, type Tick } from '../sim/core/time';
import { parseBlockObject, type BlockDef } from './block';
import type { GeneratedWorld } from './world';

/** 4–5: entrances, then spaced capture points, reshape the levels; older campaigns no longer match. */
export const CAMPAIGN_VERSION = 5;

/** A count per class or vehicle (survivors): what a soldier carries doesn't matter. */
export type RoleCounts = Partial<Record<RosterKey, number>>;

/** What a level offers or warns about on the campaign map. */
export type LevelTag = { kind: 'elite' };

/** The settings a level was started with: fixed until it's won. */
export interface LevelSettings {
  level: number;
  /** The mission id (also its save slot). */
  missionId: string;
  budget: number;
  roles: RoleId[];
}

/** How a won level went: for carry-over and the reports. */
export interface LevelResult {
  level: number;
  /** Battle time of the win. */
  battleTicks: Tick;
  /** Soldiers who spawned. */
  spawned: number;
  /** Soldiers dead by the win. */
  lost: number;
  /** Soldiers alive at the win (incl. O's never resumed), by class. The soldiers themselves are in `veterans`. */
  survivors: RoleCounts;
  /** The settings the level was fought with (so it can be replayed as it was). */
  settings?: LevelSettings;
}

/**
 * Which blocks a campaign's world is made from: the official ones, the official
 * ones and yours, or only yours.
 */
export type BlockSet = 'official' | 'mixed' | 'mine';
export const BLOCK_SETS: readonly BlockSet[] = ['official', 'mixed', 'mine'];
const isBlockSet = (v: unknown): v is BlockSet => BLOCK_SETS.includes(v as BlockSet);

export interface CampaignState {
  version: typeof CAMPAIGN_VERSION;
  /** The world's seed. */
  seed: number;
  /** Which blocks the world is made from. */
  blockSet: BlockSet;
  /** Easy / Normal / Hard: fixed once a level has been attacked. */
  difficulty: Difficulty;
  /** Copies of your blocks the world was made from; empty for the official set. */
  blocks: BlockDef[];
  /** Levels taken, in the order they were taken. */
  taken: number[];
  /**
   * The six classes' loadouts, fixed at the first attack; absent until then
   * (and in campaigns from before loadouts, until their next attack).
   */
  loadouts?: KitId[];
  /** Battle time of the levels taken: the enemy's funds grow with it. */
  battleTicks: Tick;
  /** The level being fought, or null. */
  active: LevelSettings | null;
  /** Won levels, in order. */
  results: LevelResult[];
  /** Real time played (ms), for the final report. */
  realMs: number;
  /** Absent until a level is won, and in campaigns from before there were any. */
  veterans?: Roster;
}

export function newCampaign(
  seed: number,
  myBlocks: readonly BlockDef[] = [],
  difficulty: Difficulty = 'normal',
  blockSet: BlockSet = myBlocks.length > 0 ? 'mixed' : 'official',
): CampaignState {
  const set = myBlocks.length > 0 ? blockSet : 'official';
  return {
    version: CAMPAIGN_VERSION,
    seed: seed >>> 0,
    blockSet: set,
    difficulty,
    blocks: set === 'official' ? [] : myBlocks.map((b) => structuredClone(b)),
    taken: [],
    battleTicks: 0,
    active: null,
    results: [],
    realMs: 0,
  };
}

/**
 * The blocks this campaign's world is made from: the official ones, plus or
 * instead of the copies of yours it keeps.
 */
export function campaignBlocks(c: CampaignState): BlockDef[] {
  const official = new Set(OFFICIAL_BLOCKS.map((b) => b.id));
  const mine = c.blocks.filter((b) => !official.has(b.id));
  if (c.blockSet === 'mine' && mine.length) return mine;
  if (c.blockSet === 'official') return [...OFFICIAL_BLOCKS];
  return [...OFFICIAL_BLOCKS, ...mine];
}

/**
 * The campaign on another block set: only before any level is attacked (it
 * makes a different world from the same seed). `mine` are your usable saved blocks, copied in.
 */
export function withBlockSet(
  state: CampaignState,
  set: BlockSet,
  mine: readonly BlockDef[],
): CampaignState {
  if (!difficultyOpen(state) || state.blockSet === set) return state;
  if (set !== 'official' && mine.length === 0) return state;
  return {
    ...state,
    blockSet: set,
    blocks: set === 'official' ? [] : mine.map((b) => structuredClone(b)),
  };
}

/**
 * What a block set lacks for a good campaign, as strings.ts keys: an enemy HQ block, a
 * player start block, enough blocks to vary. The world is still made without them (stand-ins).
 */
export function blockSetWarnings(blocks: readonly BlockDef[]): string[] {
  const out: string[] = [];
  if (!blocks.some((b) => b.role === 'hq')) out.push('campaign.blocks.noHq');
  if (!blocks.some((b) => b.role === 'start')) out.push('campaign.blocks.noStart');
  if (blocks.length < BLOCK_TUNING.campaign.fewBlocks) out.push('campaign.blocks.few');
  return out;
}

// ---------- Parsing ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function parseCounts(v: unknown): RoleCounts | null {
  if (!isObj(v)) return null;
  const out: RoleCounts = {};
  for (const [k, n] of Object.entries(v)) {
    // Saved before classes existed: counts per role. They move to the role's class.
    const key = isRosterKey(k) ? k : isRoleId(k) ? rosterKey(k) : null;
    if (!key || !isIndex(n)) return null;
    if (n > 0) out[key] = (out[key] ?? 0) + n;
  }
  return out;
}

function parseRoles(v: unknown): RoleId[] | null {
  return Array.isArray(v) && v.every(isRoleId) ? [...new Set(v)] : null;
}

function parseSettings(v: unknown): LevelSettings | null {
  if (!isObj(v)) return null;
  const roles = parseRoles(v.roles);
  if (!isIndex(v.level) || typeof v.missionId !== 'string' || !isNum(v.budget) || !roles) {
    return null;
  }
  return {
    level: v.level,
    missionId: v.missionId,
    budget: v.budget,
    roles,
  };
}

function parseResult(v: unknown): LevelResult | null {
  if (!isObj(v)) return null;
  const survivors = parseCounts(v.survivors);
  const nums = ['battleTicks', 'spawned', 'lost'];
  if (!isIndex(v.level) || !survivors || !nums.every((k) => isNum(v[k]))) return null;
  const out: LevelResult = {
    level: v.level,
    battleTicks: v.battleTicks as number,
    spawned: v.spawned as number,
    lost: v.lost as number,
    survivors,
  };
  const settings = v.settings === undefined ? null : parseSettings(v.settings);
  if (settings) out.settings = settings;
  return out;
}

/**
 * A stored campaign, or null if it isn't one. Older versions are dropped: the
 * title screen offers a new campaign. Money, tech points and reserves in a save are ignored.
 */
export function parseCampaign(raw: unknown): CampaignState | null {
  if (!isObj(raw)) return null;
  const o = raw;
  if (o.version !== CAMPAIGN_VERSION || !isNum(o.seed)) return null;
  if (!Array.isArray(o.taken) || !o.taken.every(isIndex)) return null;
  if (!Array.isArray(o.blocks) || !Array.isArray(o.results)) return null;
  const blocks: BlockDef[] = [];
  for (const b of o.blocks) {
    const r = parseBlockObject(b);
    if (!r.ok) return null;
    blocks.push(r.block);
  }
  const results = o.results.map(parseResult);
  if (results.some((r) => r === null)) return null;
  const active = o.active === null ? null : parseSettings(o.active);
  if (o.active !== null && !active) return null;
  let loadouts = Array.isArray(o.loadouts) ? kitsOf(parseLoadouts(o.loadouts)) : undefined;
  if (active) {
    // Started with the old roles: carry on with the classes as they come.
    loadouts ??= kitsOf(defaultLoadouts());
    // Or before vehicles had loadouts.
    if (!active.roles.some((id) => parseKit(id)) || !active.roles.some((id) => parseRig(id)))
      active.roles = rosterOf(parseLoadouts(loadouts));
  }
  if (!isNum(o.battleTicks)) return null;
  return {
    version: CAMPAIGN_VERSION,
    seed: o.seed >>> 0,
    // Older saves: `includeMine` said official + yours, or official only.
    blockSet: isBlockSet(o.blockSet) ? o.blockSet : o.includeMine === true ? 'mixed' : 'official',
    // Absent in campaigns saved before difficulty existed: Normal.
    difficulty: isDifficulty(o.difficulty) ? o.difficulty : 'normal',
    blocks,
    taken: [...new Set(o.taken)],
    ...(loadouts ? { loadouts } : {}),
    battleTicks: o.battleTicks,
    active,
    results: results as LevelResult[],
    realMs: isNum(o.realMs) ? o.realMs : 0,
    ...(o.veterans ? { veterans: parseRoster(o.veterans) } : {}),
  };
}

// ---------- The map ----------

/** The level holding the enemy HQ. */
export function hqLevel(world: GeneratedWorld): number {
  return world.hq;
}

/**
 * Levels you can attack now: not taken, with a crossing from ground you hold (the start
 * edge or a level taken), from any side. While a level is active only it. Empty once
 * the campaign is won.
 */
export function attackable(world: GeneratedWorld, state: CampaignState): number[] {
  if (campaignWon(world, state)) return [];
  if (state.active) return [state.active.level];
  return reachableNow(world, state);
}

/** Levels with a crossing from held ground (whatever is active). */
function reachableNow(world: GeneratedWorld, state: CampaignState): number[] {
  const held = (lv: number) => lv === -1 || state.taken.includes(lv);
  const open = new Set<number>();
  for (const c of world.crossings) {
    if (held(c.a) && !held(c.b)) open.add(c.b);
    if (held(c.b) && !held(c.a)) open.add(c.a);
  }
  return [...open].sort((p, q) => p - q);
}

/** The levels you hold, as a set (for a level's entries and exits). */
export function heldSet(state: CampaignState): Set<number> {
  return new Set(state.taken);
}

export function campaignWon(world: GeneratedWorld, state: CampaignState): boolean {
  return state.taken.includes(hqLevel(world));
}

/** What you can deploy: the six classes as configured, and every vehicle. */
export function openRoles(state: CampaignState): RoleId[] {
  return rosterOf(campaignLoadouts(state));
}

/** The campaign's loadouts (everything as it comes, until they're fixed). */
export function campaignLoadouts(state: CampaignState): LoadoutSet {
  return parseLoadouts(state.loadouts);
}

/** Whether the loadouts can still be changed: until the first attack. */
export function loadoutsOpen(state: CampaignState): boolean {
  return !state.active && !state.loadouts;
}

/** The campaign with its loadouts fixed; unchanged if they already are. */
export function withLoadouts(state: CampaignState, set: LoadoutSet): CampaignState {
  return loadoutsOpen(state) ? { ...state, loadouts: kitsOf(set) } : state;
}

// ---------- Tags ----------

const tagCache = new WeakMap<GeneratedWorld, LevelTag[][]>();

/**
 * Each level's tags, deterministic from the world: Elite enemies off the way to the HQ, plus a
 * few at random. The HQ has none.
 */
export function levelTags(world: GeneratedWorld): LevelTag[][] {
  const hit = tagCache.get(world);
  if (hit) return hit;
  const t = BLOCK_TUNING.campaign;
  const n = world.levels.length;
  const tags: LevelTag[][] = world.levels.map(() => []);
  const rng = createRng((world.seed ^ 0x5eed7a65) >>> 0);
  const g = levelGraph(world);
  const route = new Set(g.route);

  // Elite: dead ends off the route, breached walled bases, and a few others past the first band at random.
  const fortress = new Set<number>();
  for (const [y, x] of world.fortresses ?? []) {
    const lv = world.owner[y * world.tiles.w + x] ?? -1;
    if (lv >= 0) fortress.add(lv);
  }
  const deadEnd = (lv: number) => !route.has(lv) && g.degree[lv]! <= 1;
  for (let lv = 0; lv < n; lv++) {
    if (lv === world.hq) continue;
    const big = deadEnd(lv) || fortress.has(lv);
    const firstBand = world.levels[lv]!.band === 0;
    if (big || (!firstBand && nextFloat(rng) < t.eliteShare)) tags[lv]!.unshift({ kind: 'elite' });
  }
  tagCache.set(world, tags);
  return tags;
}

export function isElite(world: GeneratedWorld, index: number): boolean {
  return (levelTags(world)[index] ?? []).some((x) => x.kind === 'elite');
}

/** The levels as a graph: steps from the start, neighbour counts, and a shortest way to the HQ. */
export function levelGraph(world: GeneratedWorld): {
  dist: number[];
  degree: number[];
  route: number[];
} {
  const n = world.levels.length;
  const next: Set<number>[] = Array.from({ length: n + 1 }, () => new Set<number>());
  const node = (lv: number) => (lv < 0 ? n : lv); // the start is node n
  for (const c of world.crossings) {
    if (c.a === c.b) continue;
    next[node(c.a)]!.add(node(c.b));
    next[node(c.b)]!.add(node(c.a));
  }
  const dist = new Array<number>(n + 1).fill(-1);
  const prev = new Array<number>(n + 1).fill(-1);
  dist[n] = 0;
  const queue = [n];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const nb of [...next[at]!].sort((p, q) => p - q)) {
      if (dist[nb]! >= 0) continue;
      dist[nb] = dist[at]! + 1;
      prev[nb] = at;
      queue.push(nb);
    }
  }
  const route: number[] = [];
  if (dist[world.hq]! >= 0) {
    for (let at = world.hq; at !== n && at >= 0; at = prev[at]!) route.unshift(at);
  }
  const degree = next.slice(0, n).map((s) => [...s].filter((x) => x !== n).length);
  return { dist: dist.slice(0, n), degree, route };
}

// ---------- Enemy funds ----------

/** How far the enemy's funds have grown: 0 at the start, 1 when every level is full. */
export function enemyGrowth(state: Pick<CampaignState, 'battleTicks'>): number {
  const minutes = state.battleTicks / TICKS_PER_SECOND / 60;
  return Math.min(1, minutes / BLOCK_TUNING.campaign.minutesToFull);
}

/** A level's enemy budget now: from its own toward full with battle time, × Elite, ≤ full. */
export function campaignBudget(world: GeneratedWorld, state: CampaignState, index: number): number {
  const lv = world.levels[index];
  if (!lv) return 0;
  const own = Math.min(lv.budget, lv.maxBudget);
  let b = own + (lv.maxBudget - own) * enemyGrowth(state);
  if (isElite(world, index)) b *= BLOCK_TUNING.campaign.eliteBudget;
  b *= DIFFICULTY[state.difficulty].budget;
  return Math.round(Math.min(lv.maxBudget, b));
}

// ---------- Starting and winning a level ----------

/** The settings a mission of this campaign was (or is being) fought with, if it's one of them. */
export function settingsFor(state: CampaignState, missionId: string): LevelSettings | null {
  if (state.active?.missionId === missionId) return state.active;
  return state.results.find((r) => r.settings?.missionId === missionId)?.settings ?? null;
}

/** The settings a level starts with now. */
export function levelSettings(
  world: GeneratedWorld,
  state: CampaignState,
  index: number,
  missionId: string,
): LevelSettings {
  return {
    level: index,
    missionId,
    budget: campaignBudget(world, state, index),
    roles: openRoles(state),
  };
}

/**
 * Makes a level the active one. No change if another level is active or this one
 * can't be attacked; the same level keeps the settings it started with.
 */
export function startLevel(
  world: GeneratedWorld,
  state: CampaignState,
  settings: LevelSettings,
): CampaignState {
  if (state.active) return state;
  if (!reachableNow(world, state).includes(settings.level)) return state;
  if (campaignWon(world, state)) return state;
  return { ...state, active: settings };
}

/**
 * The campaign after winning the active level. No change if `result`
 * isn't for the active level (a reload of a won level's results, say).
 */
export function finishLevel(
  world: GeneratedWorld,
  state: CampaignState,
  result: LevelResult,
): CampaignState {
  const active = state.active;
  if (!active || active.level !== result.level || state.taken.includes(result.level)) return state;
  return {
    ...state,
    taken: [...state.taken, result.level],
    battleTicks: state.battleTicks + result.battleTicks,
    active: null,
    results: [...state.results, { ...result, settings: active }],
  };
}

/** The level taken without a battle (tests, dev tools): an empty result. */
export function takeLevel(
  world: GeneratedWorld,
  state: CampaignState,
  index: number,
  battleTicks: Tick = 0,
): CampaignState {
  if (!world.levels[index] || state.taken.includes(index)) return state;
  const s = state.active ? state : startLevel(world, state, levelSettings(world, state, index, ''));
  if (!s.active || s.active.level !== index) return state;
  return finishLevel(world, s, {
    level: index,
    battleTicks,
    spawned: 0,
    lost: 0,
    survivors: {},
  });
}

/**
 * The campaign on another difficulty: only before any level is attacked
 * (it changes the levels' budgets); else unchanged.
 */
export function withDifficulty(state: CampaignState, difficulty: Difficulty): CampaignState {
  if (state.active || state.taken.length > 0 || state.difficulty === difficulty) return state;
  return { ...state, difficulty };
}

/** Whether the difficulty can still be changed. */
export function difficultyOpen(state: CampaignState): boolean {
  return !state.active && state.taken.length === 0;
}

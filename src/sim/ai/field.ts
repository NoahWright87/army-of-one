/**
 * (2026-12, [D202]) The battlefield heat map: per team, a grid of cells, each with a **danger**
 * (how likely a soldier standing there gets hurt) and an **opportunity** per weapon reach (how
 * well it could hurt the other side from there). Shared by every AI soldier on the team; each
 * picks its spot from it.
 *
 * The map is not worked out; it is **written by the battle** and fades by a share per second
 * (`field.dangerFade` / `oppFade`): a big spike drops quickly, a trace lingers, and anything
 * added steadily levels off where it breaks even with the fade. What writes it:
 *
 * - **Soldiers, always.** Every soldier emits danger into the other team's map where it could
 *   hit (its threat, set-up guns more, a turret or set-up gun's arc, walls stop it, cover near
 *   the cell shields it, bushes and mist around it soften it) and opportunity where it could be
 *   hit from (more on its weak side: behind a turret's arc, behind a Shield; cover to brace on
 *   facing it, more). In its own team's map it adds a little danger where it stands and takes a
 *   little off around (a crowd is a target; friends nearby help). A moving soldier leaves a
 *   fading trail.
 * - **Bullets in flight**: danger in every cell they cross, by the damage they'd still do (it
 *   tapers as they slow; cover that stops some stops their danger behind it).
 * - **Noises** (gunfire, blasts, engines, impacts): a patch of danger, wider the louder.
 * - **Spotting**: a soldier who sees an enemy writes it into its team's *shared* layer (the
 *   enemy's danger and opportunity, and a line of danger between them): "I see somebody!"
 * - **Calls for help**: a badly hurt soldier adds opportunity around itself to the shared layer.
 *
 * A soldier senses its team's map (the *world* layer) within its class's sense radius, through
 * walls: it knows where it's safer without seeing the other side. The shared layer is the
 * team's radio. Both layers live in `WorldState.heat`, so snapshots carry them and a resumed run
 * plays exactly like the re-simulation. Reading never changes them (the renderer reads too).
 */
import { gunStats, isGun, shellStats } from '../../content/gun-stats';
import { baseRole, roleDef } from '../../content/roles';
import { CAMPAIGN_AUTOPILOT, type AiTactics, type Gradient } from '../../content/tuning';
import { meters } from '../../content/units';
import { secondsToTicks, type Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import { mineHidden } from '../entities/mine';
import {
  sightShare,
  fullHp,
  teamOf,
  type SoldierState,
  type SoldierTeam,
} from '../entities/soldier';
import { mortarBand } from '../combat/guns';
import type { World } from '../state';
import { rayRect } from '../world/collision';
import { terrainClear } from '../world/elevation';
import { obscuredShare, placeVisibility, trenchAt } from '../world/concealment';
import { canFireOver, coverCrossings, coverGrid, standingCover } from '../world/cover';
import { wallGrid } from '../world/rect-grid';
import { isWalkable } from '../world/nav';
import { atmosphericTransmission, weatherSight } from '../world/atmosphere';
import { fireScapeOf } from '../world/fire-state';
import { soundUnitsPerTick } from './senses';

export type FieldTuning = AiTactics['field'];

/** Reach classes for opportunity: short (shotgun, SMG), mid (rifle, MG…), long (sniper). */
export type ReachClass = 0 | 1 | 2;

/** One layer: per cell danger and the three opportunities (4 values), and when last touched. */
export interface HeatLayer {
  v: Float32Array;
  t: Int32Array;
}

export interface TeamHeat {
  /** What's around: sensed within a soldier's sense radius. */
  world: HeatLayer;
  /** What the team has told itself (spotted enemies, calls for help): read anywhere. */
  shared: HeatLayer;
  /** When each enemy was last written in by a spotter (one write per `everySeconds`). */
  spotted: Record<string, Tick>;
}

/** In `WorldState.heat`. */
export interface HeatMaps {
  cell: number;
  cols: number;
  rows: number;
  teams: Partial<Record<SoldierTeam, TeamHeat>>;
}

/** A team's map as read at one tick (cells worked out when first asked for). */
export interface Field {
  cell: number;
  cols: number;
  rows: number;
  tick: Tick;
  /** 0: not read yet; 1: walkable; 2: not. */
  walk: Uint8Array;
  /** Where each walkable cell is judged from (x, y pairs): its centre or an open point in it. */
  at: Float32Array;
  danger: Float32Array;
  opp: [Float32Array, Float32Array, Float32Array];
  /** The reach of each class, world units. */
  reach: [number, number, number];
  /** Danger and opportunity are divided by this to compare (`field.unit`). */
  peak: number;
}

// ---------- weapons ----------

/** A soldier's weapon reach, world units (vehicles: the cannon / MG). */
export function reachOf(world: World, s: SoldierState): number {
  const t = world.tuning;
  if (baseRole(s.roleId) === 'mortar') return mortarBand(t, s).max;
  const w = roleDef(s.roleId).weapon;
  if (isGun(w)) {
    return gunStats(t, w, s.roleId).range * (w === 'mg' && s.heavyGuns ? t.heavyGuns.mg.range : 1);
  }
  switch (w) {
    case 'grenade':
      return t.grenade.maxRange;
    case 'molotov':
      return t.molotov.maxRange;
    case 'flame':
      return t.flame.range;
    case 'rocket':
      return t.rocket.range;
    case 'shell':
      return shellStats(t, s.roleId).range;
    default:
      return t.rifle.range;
  }
}

/** The reach class a soldier fights at. */
export function reachClass(s: SoldierState): ReachClass {
  const w = roleDef(s.roleId).weapon;
  if (w === 'shotgun' || w === 'smg' || w === 'pistol' || w === 'flame') return 0;
  if (w === 'sniper' || baseRole(s.roleId) === 'mortar') return 2;
  return 1;
}

/**
 * Where a slow gun points and half its arc (radians), or null: free aim. Not a prone Sniper's rifle:
 * nobody can tell where that points, so nobody steps out of its line ([D305]).
 */
export function slowGun(world: World, o: SoldierState): { aim: number; half: number } | null {
  const arc = (world.tuning.stance.arc.degrees * Math.PI) / 360;
  if (o.drive) return { aim: o.drive.turret, half: 0.5 };
  const w = roleDef(o.roleId).weapon;
  if (o.settled === 'deployed' && w === 'mg') return { aim: o.arcCenter ?? o.facing, half: arc };
  return null;
}

function reaches(world: World): [number, number, number] {
  const t = world.tuning;
  return [t.shotgun.range * 1.2, t.rifle.range, t.sniper.range];
}

/** How far a soldier senses its team's map (its class sees and hears further or not). */
export function senseRadius(world: World, s: SoldierState): number {
  return world.tuning.ai.sightRange * sightShare(world.tuning, s.roleId);
}

// ---------- the layers ----------

function newLayer(n: number): HeatLayer {
  return { v: new Float32Array(n * 4), t: new Int32Array(n) };
}

/** The maps, made the first time (teams with AI soldiers get one). */
const pilotFields = new WeakSet<World>();

/** Live pilots share the player team field without assigning enemy AI to player soldiers. */
export function enablePilotField(world: World): void {
  if (pilotFields.has(world) && world.state.heat?.teams.player) return;
  pilotFields.add(world);
  mapsOf(world);
}

function mapsOf(world: World): HeatMaps {
  let h = world.state.heat;
  if (!h) {
    const cell = meters(world.tuning.ai.tactics.field.cellMeters);
    const cols = Math.max(1, Math.ceil(world.map.width / cell));
    const rows = Math.max(1, Math.ceil(world.map.height / cell));
    h = world.state.heat = { cell, cols, rows, teams: {} };
  }
  if (pilotFields.has(world)) {
    h.teams.player ??= {
      world: newLayer(h.cols * h.rows),
      shared: newLayer(h.cols * h.rows),
      spotted: {},
    };
  }
  for (const s of world.state.soldiers) {
    if (!s.ai || !s.alive) continue;
    const team = teamOf(s);
    h.teams[team] ??= {
      world: newLayer(h.cols * h.rows),
      shared: newLayer(h.cols * h.rows),
      spotted: {},
    };
  }
  return h;
}

/** Per-tick keep shares for danger and opportunity. */
function keeps(ft: FieldTuning): [number, number] {
  return [Math.pow(1 - ft.dangerFade, 1 / 60), Math.pow(1 - ft.oppFade, 1 / 60)];
}

/** Adds to cell `i` (fading what's there up to now first). */
function add(
  layer: HeatLayer,
  i: number,
  tick: Tick,
  kd: number,
  ko: number,
  d: number,
  o0 = 0,
  o1 = 0,
  o2 = 0,
): void {
  const dt = tick - layer.t[i]!;
  const v = layer.v;
  const k = i * 4;
  if (dt > 0) {
    const fd = Math.pow(kd, dt);
    const fo = Math.pow(ko, dt);
    v[k] = v[k]! * fd;
    v[k + 1] = v[k + 1]! * fo;
    v[k + 2] = v[k + 2]! * fo;
    v[k + 3] = v[k + 3]! * fo;
    layer.t[i] = tick;
  }
  v[k] = v[k]! + d;
  v[k + 1] = v[k + 1]! + o0;
  v[k + 2] = v[k + 2]! + o1;
  v[k + 3] = v[k + 3]! + o2;
}

/** Value `j` (0 danger, 1..3 opportunity) of cell `i` at `tick`, faded (read-only). */
function valueAt(layer: HeatLayer, i: number, j: number, tick: Tick, keep: number): number {
  const dt = tick - layer.t[i]!;
  const v = layer.v[i * 4 + j]!;
  return dt > 0 ? v * Math.pow(keep, dt) : v;
}

function cellOf(h: HeatMaps, x: number, y: number): number {
  const c = Math.floor(x / h.cell);
  const r = Math.floor(y / h.cell);
  if (c < 0 || r < 0 || c >= h.cols || r >= h.rows) return -1;
  return r * h.cols + c;
}

// ---------- writing ----------

/**
 * Writes this tick's battle into the maps: bullets in flight and noises every tick; soldiers'
 * presence and calls for help every `field.everySeconds`. Called once per tick, before the AI
 * thinks.
 */
export function stepField(world: World): void {
  const h = mapsOf(world);
  const teams = (['enemy', 'player'] as const).filter((t) => h.teams[t]);
  if (teams.length === 0) return;
  const tick = world.state.tick;
  // Each team's map works by that team's own settings (its squads' skill: difficulty, the arena).
  const fts = { enemy: teamTuning(world, 'enemy'), player: teamTuning(world, 'player') };
  const ks = { enemy: keeps(fts.enemy), player: keeps(fts.player) };
  // Bullets: danger in the cells they crossed this tick, by the damage they'd still do.
  for (const b of world.state.bullets ?? []) {
    const p = b.shot;
    const full = p.speed ?? 0;
    const v = b.v ?? full;
    // ([D237]) A silenced bullet worries them less.
    const dmg = p.damage * (full > 0 ? v / full : 1) * (p.silencer?.danger ?? 1);
    if (dmg <= 0) continue;
    const step = Math.min(b.travelled, v / 60);
    const ux = Math.cos(p.angle);
    const uy = Math.sin(p.angle);
    for (const team of teams) {
      if (team === p.team) continue;
      const d = dmg * fts[team].bulletDanger;
      if (d <= 0) continue;
      const [kd, ko] = ks[team];
      const layer = h.teams[team]!.world;
      let last = -1;
      for (let s = 0; s <= step; s += h.cell / 2) {
        const i = cellOf(h, b.x - ux * s, b.y - uy * s);
        if (i < 0 || i === last) continue;
        last = i;
        add(layer, i, tick, kd, ko, d);
      }
    }
  }
  // Noises (gunfire, blasts, impacts, footsteps, engines): a patch of danger, wider the louder.
  const st = world.tuning.senses;
  // ([D305]) Not before the sound has got there.
  const perTick = soundUnitsPerTick(world.tuning);
  for (const { sound, tick: made } of world.state.sounds ?? []) {
    const row = st.sounds[sound.kind];
    for (const team of teams) {
      if (team === sound.team) continue;
      const ft = fts[team];
      const r = meters(row.audibleMeters) * ft.noiseSpread * (sound.loud ?? 1);
      const w = row.heat * ft.noiseDanger;
      if (r <= 0 || w <= 0 || tick - made !== Math.ceil(r / perTick)) continue;
      const [kd, ko] = ks[team];
      disc(h, h.teams[team]!.world, sound, r, tick, kd, ko, w, 0);
    }
  }
  const every = Math.max(1, secondsToTicks(world.tuning.ai.tactics.field.everySeconds));
  if (tick % every !== 0) return;
  const scale = world.tuning.ai.tactics.field.everySeconds;
  const alive = world.state.soldiers.filter((s) => s.alive);
  for (const s of alive) {
    const own = teamOf(s);
    for (const team of teams) {
      const ft = fts[team];
      const layer = h.teams[team]!.world;
      if (team === own) friendly(world, h, layer, s, scale, ft);
      else emit(world, h, layer, s, ft.presenceDanger * scale, ft.presenceOpportunity * scale, ft);
    }
    // A call for help: there's a chance someone could help it.
    const maxHp = fullHp(world.tuning, s);
    const mine = h.teams[own];
    const ft = fts[own];
    if (mine && s.ai && s.hp < maxHp * ft.retreatHp) {
      const w = ft.helpOpportunity * scale;
      const [kd, ko] = ks[own];
      disc(h, mine.shared, s, meters(ft.helpMeters), tick, kd, ko, 0, w);
    }
  }
}

const teamTunings = new WeakMap<
  World,
  { base: FieldTuning; teams: Partial<Record<SoldierTeam, FieldTuning>> }
>();

/** (2026-12) The squads' skill changed mid-fight (the arena's Tuning tab): read it afresh. */
export function forgetTeamTuning(world: World): void {
  teamTunings.delete(world);
}

/**
 * The field settings a team's map works by: the world's, with the team's first squad's skill on
 * top (a difficulty, the arena's knobs). Squads don't change in a battle, so it's read once.
 */
export function teamTuning(world: World, team: SoldierTeam): FieldTuning {
  const base = world.tuning.ai.tactics.field;
  let m = teamTunings.get(world);
  if (!m || m.base !== base) teamTunings.set(world, (m = { base, teams: {} }));
  let ft = m.teams[team];
  if (!ft) {
    const sq = (world.map.squads ?? []).find((q) => (q.team ?? 'enemy') === team);
    const skill = sq?.skill?.tactics?.field as Partial<FieldTuning> | undefined;
    ft = m.teams[team] = { ...base, ...(skill ?? {}) };
  }
  return ft;
}

/** A soft disc (linear falloff) of danger `d` and opportunity `o` (every reach) at `at`. */
function disc(
  h: HeatMaps,
  layer: HeatLayer,
  at: Vec2,
  r: number,
  tick: Tick,
  kd: number,
  ko: number,
  d: number,
  o: number,
): void {
  const c0 = Math.max(0, Math.floor((at.x - r) / h.cell));
  const c1 = Math.min(h.cols - 1, Math.floor((at.x + r) / h.cell));
  const r0 = Math.max(0, Math.floor((at.y - r) / h.cell));
  const r1 = Math.min(h.rows - 1, Math.floor((at.y + r) / h.cell));
  for (let row = r0; row <= r1; row++) {
    for (let c = c0; c <= c1; c++) {
      const dx = (c + 0.5) * h.cell - at.x;
      const dy = (row + 0.5) * h.cell - at.y;
      const k = 1 - Math.hypot(dx, dy) / r;
      if (k <= 0) continue;
      add(layer, row * h.cols + c, tick, kd, ko, d * k, o * k, o * k, o * k);
    }
  }
}

/**
 * (2026-12) A friend: its role's aura into its own side's map, danger (a crowd is a target) and
 * opportunity ("it's got my back").
 */
function friendly(
  world: World,
  h: HeatMaps,
  layer: HeatLayer,
  s: SoldierState,
  scale: number,
  ft: FieldTuning,
): void {
  const a = ft.auras?.[baseRole(s.roleId)];
  if (!a) return;
  const tick = world.state.tick;
  const [kd, ko] = keeps(ft);
  gradient(h, layer, s, a.danger, tick, kd, ko, scale, 0);
  const pilot =
    (teamOf(s) === 'player' && pilotFields.has(world)) ||
    world.map.squads?.some((q) => q.autopilot && (q.team ?? 'enemy') === teamOf(s))
      ? (world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT).tactics
      : undefined;
  const opportunity = pilot
    ? { ...a.opportunity, inner: a.opportunity.inner + pilot.allyOpportunityBase }
    : a.opportunity;
  gradient(h, layer, s, opportunity, tick, kd, ko, scale * (pilot?.allyOpportunityScale ?? 1), 1);
}

/**
 * Gradient `g` (× `scale`) round `at` into danger (`ch` 0) or every reach's opportunity (1): `g.inner`
 * at the inner edge, `g.outer` at the outer, a straight line between; past either edge it fades
 * out over half a cell (so a thin ring still shows on the grid; an edge at 0 stays at 0).
 */
function gradient(
  h: HeatMaps,
  layer: HeatLayer,
  at: Vec2,
  g: Gradient,
  tick: Tick,
  kd: number,
  ko: number,
  scale: number,
  ch: 0 | 1,
): void {
  if (g.inner === 0 && g.outer === 0) return;
  const inner = meters(Math.max(0, g.innerMeters));
  const outer = meters(Math.max(g.innerMeters, g.outerMeters));
  if (outer <= 0) return;
  const soft = h.cell / 2;
  const r = outer + soft;
  const c0 = Math.max(0, Math.floor((at.x - r) / h.cell));
  const c1 = Math.min(h.cols - 1, Math.floor((at.x + r) / h.cell));
  const r0 = Math.max(0, Math.floor((at.y - r) / h.cell));
  const r1 = Math.min(h.rows - 1, Math.floor((at.y + r) / h.cell));
  for (let row = r0; row <= r1; row++) {
    for (let c = c0; c <= c1; c++) {
      const d = Math.hypot((c + 0.5) * h.cell - at.x, (row + 0.5) * h.cell - at.y);
      let v: number;
      if (d < inner) v = g.inner * Math.max(0, 1 - (inner - d) / soft);
      else if (d > outer) v = g.outer * Math.max(0, 1 - (d - outer) / soft);
      else
        v =
          outer > inner ? g.inner + ((g.outer - g.inner) * (d - inner)) / (outer - inner) : g.inner;
      if (v === 0) continue;
      v *= scale;
      const i = row * h.cols + c;
      if (ch === 0) add(layer, i, tick, kd, ko, v);
      else add(layer, i, tick, kd, ko, 0, v, v, v);
    }
  }
}

/**
 * An enemy soldier `e` writes where it could hit (danger) and where it could be hit from
 * (opportunity, per reach) into `layer`. Walls stop both; cover near a cell shields it (and the
 * soldier there braces on it: more opportunity), cover near `e` shields `e`.
 */
function emit(
  world: World,
  h: HeatMaps,
  layer: HeatLayer,
  e: SoldierState,
  danger: number,
  opportunity: number,
  ft: FieldTuning,
): void {
  const t = world.tuning;
  const tick = world.state.tick;
  const [kd, ko] = keeps(ft);
  const reach = reaches(world);
  const own = reachOf(world, e);
  const hp = e.hp / Math.max(1, fullHp(t, e));
  const gun = slowGun(world, e);
  // Bushes, smoke, mist: harder to see, so less of a threat and less of a target.
  const seen = obscuredShare(world, e) * Math.min(1, weatherSight(world.map.weather, tick));
  const threat =
    roleDef(e.roleId).ai.threat * Math.max(0.2, hp) * seen * (gun ? 1 + ft.setUpDanger : 1);
  const d0 = danger * threat;
  const o0 = opportunity * seen;
  const R = Math.max(own, ...reach);
  const walls = wallGrid(world.map.walls);
  const cover = standingCover(world);
  const near2 = t.cover.fireOverDistance + h.cell * 0.5;
  const shield = baseRole(e.roleId) === 'shield' && !e.drive;
  // A trench: bullets pass overhead (`concealment.trench.dodge`), and its rim is a brace.
  const areas = world.map.concealment;
  const dodge = t.concealment.trench.dodge;
  const theirTrench = !e.drive ? trenchAt(areas, e) : undefined;
  const c0 = Math.max(0, Math.floor((e.x - R) / h.cell));
  const c1 = Math.min(h.cols - 1, Math.floor((e.x + R) / h.cell));
  const r0 = Math.max(0, Math.floor((e.y - R) / h.cell));
  const r1 = Math.min(h.rows - 1, Math.floor((e.y + R) / h.cell));
  for (let row = r0; row <= r1; row++) {
    for (let c = c0; c <= c1; c++) {
      const p = { x: (c + 0.5) * h.cell, y: (row + 0.5) * h.cell };
      const d = distance(p, e);
      if (d > R || d < 1) continue;
      const dir = { x: (e.x - p.x) / d, y: (e.y - p.y) / d };
      let blocked = !terrainClear(world.map, t.elevation, p, e);
      for (const w of walls.along(p, dir, d)) {
        const hit = rayRect(p, dir, w);
        if (hit !== null && hit < d) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      // Cover by the cell: what it stops facing `e` (it braces there, [D208]); by `e`, shields
      // `e`; between, both.
      let keepHere = 1;
      let shieldMe = 1;
      let shieldThem = 1;
      for (const x of coverCrossings(cover, p, dir, d, t, 'bullet', false)) {
        const k = 1 - x.piece.bullet;
        const solid = x.piece.bullet >= t.cover.fireOverBelow;
        if (solid || (x.distance > near2 && x.distance < d - near2)) {
          shieldMe *= k;
          shieldThem *= k;
        } else if (x.distance <= near2) keepHere *= k;
        else shieldThem *= k;
      }
      const myTrench = trenchAt(areas, p);
      if (myTrench && myTrench !== theirTrench) keepHere *= 1 - dodge;
      if (theirTrench && theirTrench !== myTrench) shieldThem *= 1 - dodge;
      const here = 1 - keepHere;
      // Which side of `e` the cell is on: a slow gun's arc, a Shield's front.
      const to = Math.atan2(p.y - e.y, p.x - e.x);
      let cone = 1;
      let weak = false;
      if (gun) {
        const off = Math.abs(Math.atan2(Math.sin(to - gun.aim), Math.cos(to - gun.aim)));
        if (off > gun.half) {
          cone = ft.cones ? ft.coneOutside : 1;
          weak = true;
        }
      } else if (shield) {
        const off = Math.abs(Math.atan2(Math.sin(to - e.facing), Math.cos(to - e.facing)));
        weak = off > Math.PI / 2;
      }
      const dd =
        d <= own
          ? d0 *
            hitShare(d, own, ft.rangeFalloff) *
            shieldMe *
            Math.max(0, 1 + ft.dangerPerCover * here) *
            cone
          : 0;
      const ov =
        o0 *
        shieldThem *
        Math.max(0, 1 + ft.opportunityPerCover * here) *
        (weak ? 1 + ft.weakSide : 1);
      add(
        layer,
        row * h.cols + c,
        tick,
        kd,
        ko,
        dd,
        ov * hitShare(d, reach[0], ft.rangeFalloff),
        ov * hitShare(d, reach[1], ft.rangeFalloff),
        ov * hitShare(d, reach[2], ft.rangeFalloff),
      );
    }
  }
}

/** How likely (and hard) a hit is at `d` of a weapon's `reach`, relative to point blank. */
function hitShare(d: number, reach: number, falloff: number): number {
  return d > reach ? 0 : Math.max(0, 1 - falloff * (d / reach));
}

/**
 * `s` sees `o`: it writes `o` into its team's shared layer ("I see somebody!"). A heavy gun (a
 * vehicle's turret, a set-up MG) also gets its lane: danger down where it points,
 * tapering with distance ("stay out of its barrel"). Less than its bullets add when it fires.
 * Once per `field.everySeconds` per enemy.
 */
export function noteFoe(world: World, s: SoldierState, o: SoldierState): void {
  const h = mapsOf(world);
  const mine = h.teams[teamOf(s)];
  if (!mine) return;
  const ft = teamTuning(world, teamOf(s));
  const tick = world.state.tick;
  const every = Math.max(1, secondsToTicks(world.tuning.ai.tactics.field.everySeconds));
  if (tick - (mine.spotted[o.id] ?? -1e9) < every) return;
  mine.spotted[o.id] = tick;
  const scale = world.tuning.ai.tactics.field.everySeconds;
  emit(world, h, mine.shared, o, ft.spotDanger * scale, ft.spotOpportunity * scale, ft);
  const gun = slowGun(world, o);
  if (!gun) return;
  const [kd, ko] = keeps(ft);
  const w = roleDef(o.roleId).ai.threat * ft.spotLine * scale;
  const len = reachOf(world, o);
  const ux = Math.cos(gun.aim);
  const uy = Math.sin(gun.aim);
  // Stops at the first wall in the way.
  let end = len;
  for (const r of wallGrid(world.map.walls).along(o, { x: ux, y: uy }, len)) {
    const hit = rayRect(o, { x: ux, y: uy }, r);
    if (hit !== null && hit < end) end = hit;
  }
  let last = -1;
  for (let k = 0; k <= end; k += h.cell / 2) {
    const i = cellOf(h, o.x + ux * k, o.y + uy * k);
    if (i < 0 || i === last) continue;
    last = i;
    add(mine.shared, i, tick, kd, ko, w * hitShare(k, len, ft.rangeFalloff));
  }
}

// ---------- reading ----------

interface View extends Field {
  world: World;
  side: SoldierTeam;
  team: TeamHeat;
  /** Where the team's spotted foes are, this tick (undefined: not worked out yet). */
  threat?: Vec2 | null;
  /** (2026-12, [D208]) How hidden each cell is (`concealAt`), stamped tick + 1 when worked out. */
  hid: Float32Array;
  hidTick: Float64Array;
}

const views = new WeakMap<TeamHeat, View>();

/** The team's map as of now (null: no map yet, or the field is off). */
export function fieldOf(world: World, side: SoldierTeam): Field | null {
  const h = world.state.heat;
  const team = h?.teams[side];
  if (!h || !team) return null;
  const tick = world.state.tick;
  let f = views.get(team);
  if (!f || f.cols !== h.cols || f.rows !== h.rows) {
    const n = h.cols * h.rows;
    f = {
      cell: h.cell,
      cols: h.cols,
      rows: h.rows,
      tick: -1,
      walk: new Uint8Array(n),
      at: new Float32Array(n * 2),
      danger: new Float32Array(n),
      opp: [new Float32Array(n), new Float32Array(n), new Float32Array(n)],
      reach: reaches(world),
      peak: world.tuning.ai.tactics.field.unit,
      hid: new Float32Array(n),
      hidTick: new Float64Array(n),
      world,
      side,
      team,
    };
    views.set(team, f);
  }
  if (f.tick !== tick || f.world !== world) {
    f.walk.fill(0);
    if (f.world !== world) f.hidTick.fill(0);
    f.tick = tick;
    f.world = world;
    f.threat = undefined;
    f.peak = world.tuning.ai.tactics.field.unit;
  }
  return f;
}

/** Works out cell `i` of `f` if not yet this tick. */
function ensure(field: Field, i: number): void {
  if (field.walk[i] !== 0) return;
  const f = field as View;
  const { world, side, team } = f;
  const p = openPoint(world, f.cell, f.cols, i);
  f.walk[i] = p ? 1 : 2;
  if (!p) return;
  f.at[i * 2] = p.x;
  f.at[i * 2 + 1] = p.y;
  const ft = teamTuning(world, side);
  const [kd, ko] = keeps(ft);
  const tick = f.tick;
  const both = (j: number, keep: number) =>
    valueAt(team.world, i, j, tick, keep) + valueAt(team.shared, i, j, tick, keep);
  // (2026-12, [D208]) What hides here scales what is here (mines aside: they see nobody).
  const h = concealAt(f, i, p);
  const dk = Math.max(0, 1 + ft.dangerPerConcealment * h);
  const ok = Math.max(0, 1 + ft.opportunityPerConcealment * h);
  f.danger[i] = Math.max(0, both(0, kd)) * dk + mineDanger(world, side, p);
  f.opp[0][i] = Math.max(0, both(1, ko)) * ok;
  f.opp[1][i] = Math.max(0, both(2, ko)) * ok;
  f.opp[2][i] = Math.max(0, both(3, ko)) * ok;
}

/**
 * (2026-12, [D208]) How hidden a soldier at cell `i` (`p`) of `f` is this tick: 1 − its
 * visibility from the place (`placeVisibility`) and from mist, fog and rain over
 * `field.concealMeters` toward the team's threat (no threat: the mean of four ways). Negative on
 * raised ground. Worked out once per cell per tick.
 */
function concealAt(f: View, i: number, p: Vec2): number {
  if (f.hidTick[i] === f.tick + 1) return f.hid[i]!;
  const world = f.world;
  let v = placeVisibility(world, p);
  const map = world.map;
  if (map.mist?.length || map.weather) {
    const ft = teamTuning(world, f.side);
    const len = meters(ft.concealMeters);
    const t = world.tuning.concealment;
    const atm = { map, tick: world.state.tick, fire: fireScapeOf(world) };
    if (f.threat === undefined) f.threat = teamThreat(world, f.side);
    const th = f.threat;
    const d = th ? distance(p, th) : 0;
    const ways =
      th && d > 1
        ? [{ x: (th.x - p.x) / d, y: (th.y - p.y) / d }]
        : [
            { x: 1, y: 0 },
            { x: -1, y: 0 },
            { x: 0, y: 1 },
            { x: 0, y: -1 },
          ];
    let seen = 0;
    for (const w of ways) {
      const to = { x: p.x + w.x * len, y: p.y + w.y * len };
      seen += atmosphericTransmission(p, to, atm, t.mistAttenuation, t.fogAttenuation);
    }
    v *= seen / ways.length;
  }
  const h = 1 - v;
  f.hid[i] = h;
  f.hidTick[i] = f.tick + 1;
  return h;
}

/**
 * (2026-12) The share of bullets the best cover beside `p` stops that it could fire over (0:
 * none): with `toward`, only cover between `p` and it (±20°); null: no direction known, none.
 */
function coverShare(world: World, p: Vec2, toward?: Vec2 | null): number {
  const t = world.tuning;
  const reach = t.cover.fireOverDistance + meters(t.ai.tactics.field.cellMeters) * 0.5;
  let best = 0;
  if (toward === undefined) {
    for (const piece of coverGrid(standingCover(world)).near(p, reach)) {
      if (piece.bullet >= t.cover.fireOverBelow || piece.bullet <= best) continue;
      const r = piece.rect;
      const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
      const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
      if (Math.hypot(dx, dy) <= reach) best = piece.bullet;
    }
  } else if (toward && distance(p, toward) > 1) {
    const a = Math.atan2(toward.y - p.y, toward.x - p.x);
    const cover = standingCover(world);
    for (const off of [-0.35, 0, 0.35]) {
      const dir = { x: Math.cos(a + off), y: Math.sin(a + off) };
      for (const x of coverCrossings(cover, p, dir, reach, t, 'bullet', false)) {
        if (x.piece.bullet < t.cover.fireOverBelow) best = Math.max(best, x.piece.bullet);
      }
    }
  }
  return best;
}

/**
 * (2026-12) How good a firing spot `p` is for its cover: (1 + the share of bullets the best cover
 * it could fire over stops) × (1 + a trench's dodge) − 1. 0: none. With `toward`, only cover
 * between `p` and it (within ±20°) counts; null: no direction known, so no cover counts (a
 * trench's rim still does: it faces every way). Undefined: any direction.
 */
export function coverWorth(world: World, p: Vec2, toward?: Vec2 | null): number {
  const t = world.tuning;
  const best = coverShare(world, p, toward);
  const rim = trenchAt(world.map.concealment, p) ? t.concealment.trench.dodge : 0;
  return (1 + best) * (1 + rim) - 1;
}

/**
 * (2026-12) Where the team's trouble is: the middle of the foes it spotted within
 * `field.threatMemorySeconds` (null: none lately).
 */
export function teamThreat(world: World, side: SoldierTeam): Vec2 | null {
  const team = world.state.heat?.teams[side];
  if (!team) return null;
  const ft = teamTuning(world, side);
  const since = world.state.tick - secondsToTicks(ft.threatMemorySeconds);
  let x = 0;
  let y = 0;
  let n = 0;
  for (const o of world.state.soldiers) {
    if (!o.alive || teamOf(o) === side) continue;
    const at = team.spotted[o.id];
    if (at === undefined || at < since) continue;
    x += o.x;
    y += o.y;
    n++;
  }
  return n > 0 ? { x: x / n, y: y / n } : null;
}

/**
 * (2026-12) Out of combat: the best spot for `s` within `field.idleMeters` of `anchor` (its
 * waypoint): cover facing `toward` × `idleCover`, minus danger (its friends' crowding included)
 * × `idleDanger`, minus being close to a squadmate or a spot one is headed for, and a little for
 * straying from the anchor. Null when the field is off or nothing beats staying by `idleGain`
 * (with `fromHere`: where it stands is a candidate; else it always picks one).
 */
export function idleSpot(
  world: World,
  s: SoldierState,
  anchor: Vec2,
  toward: Vec2 | null,
  fromHere: boolean,
): Vec2 | null {
  const side = teamOf(s);
  const f = fieldOf(world, side);
  if (!f) return null;
  const ft = sideTuningFor(world, s);
  const R = Math.max(f.cell, meters(ft.idleMeters));
  const space = world.tuning.ai.roamSpacing;
  const others: Vec2[] = [];
  for (const a of world.state.soldiers) {
    if (a === s || !a.alive || teamOf(a) !== side || distance(a, anchor) > R + space * 2) continue;
    others.push(a);
    if (a.ai?.roamSpot) others.push(a.ai.roamSpot);
    if (a.ai?.idle) others.push(a.ai.idle);
  }
  const score = (p: Vec2, i: number): number => {
    let v =
      ft.idleCover * coverWorth(world, p, toward) +
      ft.idleHidden * concealAt(f as View, i, p) -
      ft.idleDanger * (dangerAt(f, i) / f.peak);
    for (const o of others) {
      const d = distance(o, p);
      if (d < space) v -= ((space - d) / space) * 1.5;
    }
    return v - (0.1 * distance(p, anchor)) / R;
  };
  const span = Math.ceil(R / f.cell);
  const c0 = Math.floor(anchor.x / f.cell);
  const r0 = Math.floor(anchor.y / f.cell);
  let best: Vec2 | null = null;
  let bestScore = -Infinity;
  for (let r = r0 - span; r <= r0 + span; r++) {
    if (r < 0 || r >= f.rows) continue;
    for (let c = c0 - span; c <= c0 + span; c++) {
      if (c < 0 || c >= f.cols) continue;
      const i = r * f.cols + c;
      if (!walkableCell(f, i)) continue;
      const p = cellPoint(f, i);
      if (distance(p, anchor) > R) continue;
      const v = score(p, i);
      if (v > bestScore) {
        bestScore = v;
        best = p;
      }
    }
  }
  if (!best || !fromHere) return best;
  const here = cellIndex(f, s);
  if (here < 0 || !walkableCell(f, here)) return best;
  return bestScore > score(s, here) + ft.idleGain ? best : null;
}

/** Known mines near `p` (the player's side knows mines it can see or has spotted). */
function mineDanger(world: World, side: SoldierTeam, p: Vec2): number {
  if (side === 'enemy') return 0;
  const mt = world.tuning.mine;
  const r =
    mt.triggerRadius +
    mt.blastRadius * 0.5 +
    meters(world.tuning.ai.tactics.field.cellMeters) * 0.5;
  let d = 0;
  world.state.mines.forEach((m, k) => {
    if (m.state === 'detonated') return;
    const known = mt.hidden ? !!m.spotted : !mineHidden(world, k);
    if (known && distance(p, world.map.mines![k]!.position) < r) {
      d += teamTuning(world, side).mineDanger;
    }
  });
  return d;
}

/**
 * (2026-12, [D203]) Danger ÷ unit around `p` as the team senses it, without the walkability check
 * (for paths: cheap, read per nav cell). Known mines aren't in it (soldiers step round those).
 */
export function dangerNear(world: World, side: SoldierTeam, p: Vec2): number {
  const h = world.state.heat;
  const team = h?.teams[side];
  if (!h || !team) return 0;
  const i = cellOf(h, p.x, p.y);
  if (i < 0) return 0;
  const ft = teamTuning(world, side);
  const [kd] = keeps(ft);
  const tick = world.state.tick;
  const d = valueAt(team.world, i, 0, tick, kd) + valueAt(team.shared, i, 0, tick, kd);
  if (d <= 0) return 0;
  // (2026-12, [D208]) Hidden there: less of it, as the field reads it.
  const f = fieldOf(world, side) as View | null;
  const hid = f ? concealAt(f, i, p) : 0;
  return (d * Math.max(0, 1 + ft.dangerPerConcealment * hid)) / ft.unit;
}

/** (2026-12, [D203]) How brave `s` is right now, in danger ÷ unit (see `field.courage`). */
export function courageOf(world: World, s: SoldierState): number {
  const ft = sideTuningFor(world, s);
  const hp = s.hp / Math.max(1, fullHp(world.tuning, s));
  const side = teamOf(s);
  const r = meters(ft.courageAlliesMeters);
  let friends = 0;
  for (const o of world.state.soldiers) {
    if (o !== s && o.alive && teamOf(o) === side && distance(o, s) <= r) friends++;
  }
  return (
    ft.courage *
    (roleDef(s.roleId).ai.bravery / 2.5) *
    (0.35 + 0.65 * Math.max(0, Math.min(1, hp))) *
    (1 + ft.courageAllies * Math.min(3, friends))
  );
}

/**
 * (2026-12, [D203]) Something to look into: with no target, the danger-weighted middle of the
 * cells it senses whose danger is over `field.investigateDanger` (not where its friends are, who
 * write their own; not its own cell), and how hot the hottest is. Null: nothing there.
 */
export function investigateSpot(world: World, s: SoldierState): { at: Vec2; peak: number } | null {
  const side = teamOf(s);
  const f = fieldOf(world, side);
  if (!f) return null;
  const ft = sideTuningFor(world, s);
  const R = senseRadius(world, s);
  const span = Math.ceil(R / f.cell);
  const c0 = Math.floor(s.x / f.cell);
  const r0 = Math.floor(s.y / f.cell);
  const near = meters(ft.auras.rifleman.danger.outerMeters) + f.cell;
  const friends = world.state.soldiers.filter(
    (o) => o.alive && teamOf(o) === side && distance(o, s) <= R + near,
  );
  let sx = 0;
  let sy = 0;
  let sw = 0;
  let peak = 0;
  for (let r = r0 - span; r <= r0 + span; r++) {
    if (r < 0 || r >= f.rows) continue;
    for (let c = c0 - span; c <= c0 + span; c++) {
      if (c < 0 || c >= f.cols) continue;
      const i = r * f.cols + c;
      const p = cellCentre(f, i);
      if (distance(p, s) > R) continue;
      const d = dangerNear(world, side, p);
      if (d < ft.investigateDanger) continue;
      if (friends.some((o) => distance(o, p) < near)) continue;
      const w = d - ft.investigateDanger;
      sx += p.x * w;
      sy += p.y * w;
      sw += w;
      peak = Math.max(peak, d);
    }
  }
  if (sw <= 0) return null;
  return { at: { x: sx / sw, y: sy / sw }, peak };
}

export function walkableCell(f: Field, i: number): boolean {
  ensure(f, i);
  return f.walk[i] === 1;
}

export function dangerAt(f: Field, i: number): number {
  ensure(f, i);
  return f.danger[i]!;
}

export function oppAt(f: Field, cls: ReachClass, i: number): number {
  ensure(f, i);
  return f.opp[cls][i]!;
}

/** Works out every cell (the arena's heat view). */
export function readAll(f: Field): void {
  for (let i = 0; i < f.cols * f.rows; i++) ensure(f, i);
}

export function cellIndex(f: Field, p: Vec2): number {
  const c = Math.floor(p.x / f.cell);
  const r = Math.floor(p.y / f.cell);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return -1;
  return r * f.cols + c;
}

/** Where a walkable cell is judged from (see `Field.at`). */
export function cellPoint(f: Field, i: number): Vec2 {
  ensure(f, i);
  return f.walk[i] === 1 ? { x: f.at[i * 2]!, y: f.at[i * 2 + 1]! } : cellCentre(f, i);
}

export function cellCentre(f: Field, i: number): Vec2 {
  return { x: ((i % f.cols) + 0.5) * f.cell, y: (Math.floor(i / f.cols) + 0.5) * f.cell };
}

/** The cell's centre if open, else the open point in it nearest the centre (null: none). */
function openPoint(world: World, cell: number, cols: number, i: number): Vec2 | null {
  const c = { x: ((i % cols) + 0.5) * cell, y: (Math.floor(i / cols) + 0.5) * cell };
  if (isWalkable(world, c, false)) return c;
  const q = cell / 3;
  for (const [dx, dy] of [
    [q, 0],
    [-q, 0],
    [0, q],
    [0, -q],
    [q, q],
    [-q, q],
    [q, -q],
    [-q, -q],
  ] as const) {
    const p = { x: c.x + dx, y: c.y + dy };
    if (isWalkable(world, p, false)) return p;
  }
  return null;
}

function squadSkill(world: World, s: SoldierState): Partial<FieldTuning> | undefined {
  const sq = (world.map.squads ?? []).find((q) => q.id === s.ai?.squad);
  return sq?.skill?.tactics?.field as Partial<FieldTuning> | undefined;
}

/** Enemies `s` senses (within its sense radius, through walls), nearest first. */
function sensedFoes(world: World, s: SoldierState): SoldierState[] {
  const r = senseRadius(world, s);
  const side = teamOf(s);
  return world.state.soldiers
    .filter((o) => o.alive && teamOf(o) !== side && distance(o, s) <= r)
    .sort((a, b) => distance(a, s) - distance(b, s) || (a.id < b.id ? -1 : 1));
}

// ---------- picking a spot ----------

/** Per soldier: the share of a place's opportunity lost there (0..1). */
const spoiled = new WeakMap<World, Map<string, (p: Vec2) => number>>();

/** ([D303]) An autopilot finds less opportunity where friends are about to walk. Null: none. */
export function spoilOpportunity(
  world: World,
  id: string,
  share: ((p: Vec2) => number) | null,
): void {
  let of = spoiled.get(world);
  if (!of) spoiled.set(world, (of = new Map()));
  if (share) of.set(id, share);
  else of.delete(id);
}

/** Per soldier: the share of a place's danger that's quiet for now (0..1). */
const calmed = new WeakMap<World, Map<string, (p: Vec2) => number>>();

/** ([D303]) Danger from guns an autopilot knows are reloading or facing away. Null: none. */
export function calmDanger(world: World, id: string, share: ((p: Vec2) => number) | null): void {
  let of = calmed.get(world);
  if (!of) calmed.set(world, (of = new Map()));
  if (share) of.set(id, share);
  else of.delete(id);
}

export type SpotMode = 'fight' | 'safe';

export interface SpotChoice {
  at: Vec2;
  score: number;
  opp: number;
  danger: number;
}

/**
 * The best cell for `s` within `field.searchMeters` (and what it senses): fighting, opportunity ×
 * keenness against danger × caution; safe (hurt), mostly danger. Minus the walk there (and the
 * danger on the way, by `routeWeight`) and cells teammates have claimed (`claims`). Moving has
 * to be clearly better than staying (`moveGain`).
 */
export function bestSpot(
  world: World,
  s: SoldierState,
  mode: SpotMode,
  keen: number,
  caution: number,
  /** Look this far (m) instead of `field.searchMeters` (a soldier already shooting: a step). */
  radiusMeters?: number,
  /** (2026-12, [D203]) Its courage: it won't move to a cell more dangerous than this. */
  courage = Infinity,
  /** Falling back (outnumbered): any spot it moves to must be farther from its foes, as `safe`. */
  fallback = false,
): SpotChoice | null {
  const side = teamOf(s);
  const f = fieldOf(world, side);
  if (!f) return null;
  const ft = sideTuningFor(world, s);
  const cls = reachClass(s);
  const R = Math.min(
    meters(Math.min(radiusMeters ?? ft.searchMeters, ft.searchMeters)),
    senseRadius(world, s),
  );
  const here = cellIndex(f, s);
  const span = Math.ceil(R / f.cell);
  const c0 = Math.floor(s.x / f.cell);
  const r0 = Math.floor(s.y / f.cell);
  const tick = world.state.tick;
  const allies = world.state.soldiers.filter(
    (o) => o !== s && o.alive && teamOf(o) === side && !o.drive && distance(o, s) <= R + meters(4),
  );
  const claims = ft.claims
    ? allies.flatMap((o) =>
        o.ai?.spot && tick - o.ai.spot.tick < secondsToTicks(ft.repickSeconds * 3)
          ? [o.ai.spot]
          : [],
      )
    : [];
  const revealedFor = secondsToTicks(ft.revealedSeconds);
  const loud = allies.filter((o) => {
    const w = roleDef(o.roleId).weapon;
    return (
      (w === 'sniper' || w === 'mg' || w === 'rocket' || w === 'shell') &&
      tick - (o.lastFlashTick ?? -1e9) <= revealedFor
    );
  });
  const shields = allies.filter((o) => baseRole(o.roleId) === 'shield');
  const spoil = spoiled.get(world)?.get(s.id);
  const calm = calmed.get(world)?.get(s.id);
  // Falling back means away: a safe spot must be farther from the nearest sensed foe than here.
  const known = sensedFoes(world, s);
  const nearestFoe = (p: Vec2) => {
    let m = Infinity;
    for (const k of known) m = Math.min(m, distance(k, p));
    return m;
  };
  const away =
    (mode === 'safe' || fallback) && known.length > 0
      ? nearestFoe(s) + meters(ft.safeAwayMeters)
      : 0;
  let best: SpotChoice | null = null;
  let stay: SpotChoice | null = null;
  // Walking under fire costs more (and it can't shoot well on the move).
  const dangerHere = (here >= 0 ? dangerAt(f, here) / f.peak : 0) * (calm ? 1 - calm(s) : 1);
  const walkCost = ft.travelCost * (1 + 2 * Math.min(2, dangerHere));
  for (let r = r0 - span; r <= r0 + span; r++) {
    if (r < 0 || r >= f.rows) continue;
    for (let c = c0 - span; c <= c0 + span; c++) {
      if (c < 0 || c >= f.cols) continue;
      const i = r * f.cols + c;
      if (!walkableCell(f, i)) continue;
      const p = cellPoint(f, i);
      const d = distance(p, s);
      if (d > R && i !== here) continue;
      let danger = f.danger[i]! / f.peak;
      if (calm && danger > 0) danger *= 1 - calm(p);
      for (const sh of shields) {
        if (distance(sh, p) < meters(2.5)) danger *= 1 - ft.shieldShare;
      }
      for (const a of loud) {
        if (distance(a, p) < meters(ft.revealedMeters)) danger += ft.revealedDanger;
      }
      if (
        away > 0 &&
        (nearestFoe(p) < meters(ft.safeFoeMeters) || (i !== here && nearestFoe(p) < away))
      )
        continue;
      if (i !== here && danger > courage) continue;
      const o = (f.opp[cls][i]! / f.peak) * (spoil ? 1 - spoil(p) : 1);
      let score =
        mode === 'fight' ? keen * o - caution * danger : -2 * danger + ft.safeOpportunity * o;
      score -= walkCost * (d / Math.max(1, R));
      if (ft.routeWeight > 0 && d > f.cell) {
        let route = 0;
        for (const k of [0.33, 0.66]) {
          const j = cellIndex(f, { x: s.x + (p.x - s.x) * k, y: s.y + (p.y - s.y) * k });
          if (j >= 0) route += dangerAt(f, j) / f.peak;
        }
        score -= ft.routeWeight * caution * route * 0.5;
      }
      for (const cl of claims) {
        if (distance(cl, p) < f.cell * 1.5) score -= ft.claimCost;
      }
      const choice = { at: p, score, opp: o, danger };
      if (i === here) stay = choice;
      if (!best || score > best.score) best = choice;
    }
  }
  // Moving has to be clearly worth it (more so under fire); else it stays and fights, tucked in
  // behind cover in its own cell if there is some.
  const gain = () => ft.moveGain * (1 + 2 * Math.min(2, dangerHere));
  if (stay && best && best !== stay && best.score < stay.score + gain()) best = stay;
  if (!best) return null;
  if (mode === 'safe') return best;
  const from = best === stay ? { x: s.x, y: s.y } : best.at;
  // Behind cover from what it's fighting: what it last saw, else the nearest it senses.
  const seen = s.ai?.lastSeen;
  const foe = seen && tick - seen.tick <= secondsToTicks(2) ? seen : (known[0] ?? null);
  return { ...best, at: tuckIn(world, from, foe, meters(ft.tuckMeters)) };
}

/** Standing at `p`, cover it fires over is between it and `foe` (it's braced and shielded). */
function shieldedAt(world: World, p: Vec2, foe: Vec2): boolean {
  const t = world.tuning;
  const d = distance(p, foe);
  if (d < 1) return false;
  const dir = { x: (foe.x - p.x) / d, y: (foe.y - p.y) / d };
  return coverCrossings(standingCover(world), p, dir, d, t, 'bullet', false).some(
    (x) => x.piece.bullet < t.cover.fireOverBelow && canFireOver(p, x.piece, x.piece.bullet, t),
  );
}

/**
 * Where to stand to fight from around `p`: `p` itself if cover it can fire over already shields it
 * from the nearest sensed foe, else the nearest point within `within` right behind a cover piece
 * (along it, not at its very end), else `p`. The grid is too coarse for a thin row of sandbags.
 */
function tuckIn(world: World, p: Vec2, foe: Vec2 | null, within: number): Vec2 {
  if (!foe || within <= 0 || shieldedAt(world, p, foe)) return p;
  const t = world.tuning;
  let best: Vec2 | null = null;
  let bestD = within;
  for (const piece of standingCover(world)) {
    if (piece.bullet >= t.cover.fireOverBelow) continue;
    const r = piece.rect;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (Math.hypot(cx - p.x, cy - p.y) > within + Math.max(r.w, r.h) / 2) continue;
    const long = r.w >= r.h;
    const len = long ? r.w : r.h;
    for (const k of [0, -0.3, 0.3]) {
      const q = long ? { x: cx + k * len, y: cy } : { x: cx, y: cy + k * len };
      const d = distance(q, foe);
      if (d < 1) continue;
      const back = { x: (q.x - foe.x) / d, y: (q.y - foe.y) / d };
      // Out from the middle of the piece, away from the foe, until just clear of it.
      const half = Math.abs(back.x) * (r.w / 2) + Math.abs(back.y) * (r.h / 2);
      const step = half + t.soldier.wallRadius + t.cover.fireOverDistance * 0.3;
      const at = { x: q.x + back.x * step, y: q.y + back.y * step };
      const far = distance(at, p);
      if (far >= bestD || !isWalkable(world, at, false) || !shieldedAt(world, at, foe)) continue;
      best = at;
      bestD = far;
    }
  }
  return best ?? p;
}

export function sideTuningFor(world: World, s: SoldierState): FieldTuning {
  return { ...world.tuning.ai.tactics.field, ...(squadSkill(world, s) ?? {}) };
}

/**
 * (PHASE26, [D222]–[D226]) Fire. Heat (0..`fire.maxHeat`) on a sparse grid of small cells:
 *
 * - It adds up: every source pours heat in, up to the maximum.
 * - It dies down, slowly on what burns well (dry ground, grass), fast on what doesn't (road,
 *   concrete), and very fast out in the rain or snow. A tank rolling over it puts it out.
 * - Burnable objects (bushes, crates, sandbags, oil drums) feed it and are used up: a bush burns
 *   away and hides nobody any more, cover takes damage.
 * - Every `spread.seconds` a burning cell tries one neighbour at random. The better that burns, the
 *   likelier it catches; the heat that moves over is taken from the cell it came from. Only
 *   objects make new heat, and they run out, so every fire ends.
 *
 * Soldiers standing in it are hurt and catch fire (a level that builds up in the flames and fades
 * outside them). Deterministic: cells ascending, hashed rolls, no clock but the tick.
 */
import { vehicleOf } from '../../content/loadouts';
import { hash01 } from '../core/hash';
import { secondsToTicks } from '../core/time';
import type { Vec2 } from '../core/vec';
import {
  damageCharge,
  damageObjective,
  damageSoldier,
  damageTurret,
  damageVehicle,
} from '../combat/damage';
import { objectiveRadius } from '../entities/objective';
import { driveOf, isEligible, teamOf, type SoldierState } from '../entities/soldier';
import { laneInfo, vehicleRect } from '../entities/traffic';
import { soldierIndex } from '../soldier-index';
import type { World } from '../state';
import { isRaining, roofAt } from './atmosphere';
import { dynamicBlockers } from './blockers';
import { circleOverlapsRect } from './collision';
import { allCover, damageCover, type CoverPiece } from './cover';
import { fireView, type FireCell, type FireState } from './fire-state';
import { groundAt } from './ground';
import { wallGrid } from './rect-grid';
import { rectContains, type MapDef, type Rect } from './map';

// ---------- what the map is made of ----------

interface FireGround {
  cols: number;
  rows: number;
  /** Per cell: ground flammability, or -1 where fire can't be (walls, water, off the map). */
  ground: Float32Array;
  bush: Uint8Array;
  roofed: Uint8Array;
}

const grounds = new WeakMap<MapDef, { tuning: object; ground: FireGround }>();

function groundOf(world: World): FireGround {
  const { map } = world;
  const ft = world.tuning.fire;
  const hit = grounds.get(map);
  if (hit && hit.tuning === ft) return hit.ground;
  const cols = Math.ceil(map.width / ft.cell);
  const rows = Math.ceil(map.height / ft.cell);
  const ground = new Float32Array(cols * rows);
  const bush = new Uint8Array(cols * rows);
  const roofed = new Uint8Array(cols * rows);
  const center = (i: number): Vec2 => ({
    x: ((i % cols) + 0.5) * ft.cell,
    y: (Math.floor(i / cols) + 0.5) * ft.cell,
  });
  // Rect by rect, only the cells it covers: a neighborhood has hundreds of each.
  const mark = (rects: readonly Rect[] | undefined, on: Uint8Array, covers = rectContains) => {
    for (const r of rects ?? []) {
      const c0 = Math.max(0, Math.floor(r.x / ft.cell) - 1);
      const c1 = Math.min(cols - 1, Math.floor((r.x + r.w) / ft.cell) + 1);
      const r1 = Math.min(rows - 1, Math.floor((r.y + r.h) / ft.cell) + 1);
      for (let row = Math.max(0, Math.floor(r.y / ft.cell) - 1); row <= r1; row++) {
        for (let i = row * cols + c0; i <= row * cols + c1; i++) {
          if (!on[i] && covers(r, center(i))) on[i] = 1;
        }
      }
    }
  };
  // Any cell with a fair bit of bush in it, so no strip is left standing along the edges.
  mark(
    (map.concealment ?? []).filter((a) => a.kind === 'bush').map((a) => a.rect),
    bush,
    (r, p) => overlapsBox(r, p, ft.cell / 4),
  );
  mark(map.roofs, roofed);
  const solid = new Uint8Array(cols * rows);
  for (const rects of [map.walls, map.water, map.bounds]) mark(rects, solid);
  for (let i = 0; i < ground.length; i++) {
    const kind = groundAt(map, center(i));
    ground[i] =
      solid[i] || kind === 'K' || kind === 'X' || kind === 'W'
        ? -1
        : roofed[i] && kind !== 'R'
          ? ft.indoor
          : // Hand-made maps without painted ground are drawn as grass.
            ft.ground[kind ?? 'G'];
  }
  const out = { cols, rows, ground, bush, roofed };
  grounds.set(map, { tuning: ft, ground: out });
  return out;
}

const overlapsBox = (r: Rect, c: Vec2, half: number): boolean =>
  r.x < c.x + half && r.x + r.w > c.x - half && r.y < c.y + half && r.y + r.h > c.y - half;

/** Finds the standing burnable cover over a cell. */
type CoverOn = (cell: number) => readonly CoverPiece[];
const coverCells = new WeakMap<readonly CoverPiece[], Map<number, CoverPiece[]>>();
const NONE: readonly CoverPiece[] = [];

function burnableCover(world: World, g: FireGround): CoverOn {
  const pieces = allCover(world);
  let byCell = coverCells.get(pieces);
  if (!byCell) {
    byCell = new Map();
    const { cell } = world.tuning.fire;
    for (const p of pieces) {
      if (p.hp <= 0 || coverFlammability(world, p) <= 0) continue;
      const r = p.rect;
      for (let row = Math.floor(r.y / cell); row * cell < r.y + r.h; row++) {
        for (let col = Math.floor(r.x / cell); col * cell < r.x + r.w; col++) {
          if (row < 0 || col < 0 || row >= g.rows || col >= g.cols) continue;
          const i = row * g.cols + col;
          const list = byCell.get(i);
          if (list) list.push(p);
          else byCell.set(i, [p]);
        }
      }
    }
    coverCells.set(pieces, byCell);
  }
  const cells = byCell;
  const down = world.state.coverDestroyed;
  return (i) => {
    const list = cells.get(i) ?? NONE;
    return down?.length && list.length ? list.filter((p) => !down.includes(p.id)) : list;
  };
}

const coverFlammability = (world: World, p: CoverPiece): number =>
  world.tuning.fire.cover[p.material as keyof typeof world.tuning.fire.cover]?.flammability ?? 0;

/** How well what's on cell `i` burns, 0..1 (its best fuel); -1: fire can't be there. */
function flammability(
  world: World,
  g: FireGround,
  coverOn: CoverOn,
  burnt: ReadonlySet<number>,
  i: number,
): number {
  let f = g.ground[i]!;
  if (f < 0) return -1;
  if (burnt.has(i)) f = Math.min(f, world.tuning.fire.ash);
  else if (g.bush[i]) f = Math.max(f, world.tuning.fire.bush);
  for (const p of coverOn(i)) f = Math.max(f, coverFlammability(world, p));
  return f;
}

export function cellAt(world: World, p: Vec2): number {
  const g = groundOf(world);
  const { cell } = world.tuning.fire;
  const col = Math.floor(p.x / cell);
  const row = Math.floor(p.y / cell);
  return col < 0 || row < 0 || col >= g.cols || row >= g.rows ? -1 : row * g.cols + col;
}

/** (PHASE26) How well the place at `p` burns, 0..1; -1 where fire can't be. */
export function flammabilityAt(world: World, p: Vec2): number {
  const i = cellAt(world, p);
  if (i < 0) return -1;
  const g = groundOf(world);
  const burnt = new Set(world.state.fire?.burnt ?? []);
  return flammability(world, g, burnableCover(world, g), burnt, i);
}

/** Heat at `p` (0: no fire). */
export function heatAt(world: World, p: Vec2): number {
  const cells = world.state.fire?.cells;
  return cells ? (cells[cellAt(world, p)]?.heat ?? 0) : 0;
}

// ---------- starting fires ----------

function stateOf(world: World): FireState {
  return (world.state.fire ??= { v: 0, cells: {}, fuel: {}, burnt: [] });
}

/** Pours heat into the cell at `p`: it adds to what's burning there, up to the maximum. */
export function addHeat(world: World, p: Vec2, heat: number, by?: string): void {
  if (!world.tuning.fire.enabled || !(heat > 0)) return;
  const i = cellAt(world, p);
  if (i < 0 || groundOf(world).ground[i]! < 0) return;
  heatCell(world, i, heat, by);
}

function heatCell(world: World, i: number, heat: number, by?: string): void {
  const st = stateOf(world);
  const old = st.cells[i];
  st.cells[i] = {
    heat: Math.min(world.tuning.fire.maxHeat, (old?.heat ?? 0) + heat),
    // Whoever is feeding it now answers for it.
    ...((by ?? old?.by) !== undefined ? { by: by ?? old!.by! } : {}),
  };
  st.v++;
}

/** Walls and closed gates between two points stop fire. */
function walledOff(solids: readonly Rect[], a: Vec2, b: Vec2): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
  for (let k = 1; k <= steps; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
    if (solids.some((r) => rectContains(r, p))) return true;
  }
  return false;
}

const closedGates = (world: World): Rect[] =>
  dynamicBlockers(world)
    .filter((b) => b.blocksShots)
    .map((b) => b.rect);

function solidsNear(world: World, c: Vec2, radius: number, gates = closedGates(world)): Rect[] {
  const near = (r: Rect) => circleOverlapsRect(c, radius, r);
  return [...wallGrid(world.map.walls).near(c, radius).filter(near), ...gates.filter(near)];
}

/** A pool of burning fuel: hottest in the middle, not through walls. */
export function pourFire(
  world: World,
  c: Vec2,
  pool: { radius: number; heat: number; edgeShare: number },
  by?: string,
): void {
  const ft = world.tuning.fire;
  if (!ft.enabled) return;
  const solids = solidsNear(world, c, pool.radius);
  const n = Math.ceil(pool.radius / ft.cell);
  const col0 = Math.floor(c.x / ft.cell);
  const row0 = Math.floor(c.y / ft.cell);
  for (let row = row0 - n; row <= row0 + n; row++) {
    for (let col = col0 - n; col <= col0 + n; col++) {
      const p = { x: (col + 0.5) * ft.cell, y: (row + 0.5) * ft.cell };
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      const own = col === col0 && row === row0;
      if (!own && (d > pool.radius || walledOff(solids, c, p))) continue;
      const share = 1 - (1 - pool.edgeShare) * Math.min(1, d / pool.radius);
      addHeat(world, p, pool.heat * share, by);
    }
  }
}

/** Ordinary explosions leave a few small flames, mostly where something burns ([D224]). */
export function blastFire(
  world: World,
  kind: keyof World['tuning']['fire']['blast'],
  key: string,
  c: Vec2,
  radius: number,
  by?: string,
): void {
  const ft = world.tuning.fire;
  const { bits, heat } = ft.blast[kind];
  if (!ft.enabled || bits <= 0) return;
  const solids = solidsNear(world, c, radius);
  for (let k = 0; k < bits; k++) {
    const a = hash01(`${key}:ember${k}`) * 2 * Math.PI;
    const d = radius * 0.9 * Math.sqrt(hash01(`${key}:emberD${k}`));
    const p = { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
    if (walledOff(solids, c, p)) continue;
    addHeat(world, p, heat * (0.3 + 0.7 * Math.max(0, flammabilityAt(world, p))), by);
  }
}

// ---------- the tick ----------

const NEIGHBOURS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
] as const;

/** One tick of fire. Works in pulses; between them nothing changes. */
export function stepFire(world: World): void {
  const st = world.state;
  const ft = world.tuning.fire;
  if (!ft.enabled) return;
  const pulse = Math.max(1, secondsToTicks(ft.pulseSeconds));
  if (st.tick % pulse === 0) {
    const n = st.tick / pulse;
    stampOut(world);
    burnCells(world, n, pulse / 60);
    igniteSoldiers(world, pulse / 60);
  }
  const every = Math.max(1, secondsToTicks(ft.soldier.damageEverySeconds));
  if (st.tick % every === 0) hurt(world, every / 60);
}

/** (PHASE26, [D223]) Tanks put out the fire they roll over. */
function stampOut(world: World): void {
  const fire = world.state.fire;
  if (!fire) return;
  const { cell } = world.tuning.fire;
  const cols = groundOf(world).cols;
  for (const s of world.state.soldiers) {
    if (vehicleOf(s.roleId) !== 'tank' || !isEligible(s)) continue;
    const r = driveOf(world.tuning, s.roleId)!.bodyRadius;
    for (let row = Math.floor((s.y - r) / cell); row * cell < s.y + r; row++) {
      for (let col = Math.floor((s.x - r) / cell); col * cell < s.x + r; col++) {
        const i = row * cols + col;
        if (col < 0 || row < 0 || col >= cols || !fire.cells[i]) continue;
        delete fire.cells[i];
        fire.v++;
      }
    }
  }
}

function burnCells(world: World, n: number, dt: number): void {
  const st = world.state;
  const ft = world.tuning.fire;
  const fire = st.fire;
  if (!fire) return;
  const keys = Object.keys(fire.cells).map(Number);
  if (keys.length === 0) return;
  fire.v++;
  const g = groundOf(world);
  const coverOn = burnableCover(world, g);
  const burnt = new Set(fire.burnt);
  const wetKind = isRaining(world.map.weather)
    ? 'rain'
    : world.map.weather?.kind === 'snow'
      ? 'snow'
      : null;
  const spreadEvery = Math.max(1, Math.round(ft.spread.seconds / ft.pulseSeconds));
  const gates = closedGates(world);
  /** Damage to each burning piece this pulse, from its hottest cell. */
  const hits = new Map<string, { amount: number; by?: string }>();
  let newlyBurnt = false;

  for (const i of keys) {
    const c = fire.cells[i];
    if (!c) continue;
    const f = flammability(world, g, coverOn, burnt, i);
    const wet = wetKind && !g.roofed[i] ? ft.wet[wetKind] : 0;
    const share = c.heat / ft.maxHeat;
    // Objects feed it, and are used up.
    let feed = 0;
    if (g.bush[i] && !burnt.has(i)) {
      feed = ft.bush;
      const used = (fire.fuel[i] ?? 0) + share * dt;
      if (used >= ft.bushFuelSeconds) {
        delete fire.fuel[i];
        burnt.add(i);
        newlyBurnt = true;
      } else fire.fuel[i] = used;
    }
    for (const p of coverOn(i)) {
      const def = ft.cover[p.material as keyof typeof ft.cover];
      feed = Math.max(feed, def.flammability);
      const amount = def.damagePerSecond * share * dt;
      if (amount > (hits.get(p.id)?.amount ?? 0)) {
        hits.set(p.id, { amount, ...(c.by !== undefined ? { by: c.by } : {}) });
      }
    }
    const decay = ft.decay.bare + (ft.decay.tinder - ft.decay.bare) * Math.max(0, f) + wet;
    // A small flame takes hold slowly, a big one roars.
    const grow = ft.feedPerSecond * feed * (0.35 + 0.65 * share);
    c.heat = Math.min(ft.maxHeat, c.heat + (grow - decay) * dt);
    if (c.heat < ft.outBelow) {
      delete fire.cells[i];
      continue;
    }

    // Cells take their turns at different moments, so a fire creeps rather than pulses.
    if ((n + i) % spreadEvery !== 0 || c.heat < ft.spread.minHeat) continue;
    const key = `fire:${st.tick}:${i}`;
    const [dx, dy] = NEIGHBOURS[Math.floor(hash01(key) * 8) % 8]!;
    const col = (i % g.cols) + dx;
    const row = Math.floor(i / g.cols) + dy;
    if (col < 0 || row < 0 || col >= g.cols || row >= g.rows) continue;
    const j = row * g.cols + col;
    const to = flammability(world, g, coverOn, burnt, j);
    if (to <= 0) continue;
    // Not through a wall or a closed gate, nor diagonally between two walls.
    if (dx && dy && (g.ground[i + dx]! < 0 || g.ground[i + dy * g.cols]! < 0)) continue;
    const at = { x: (col + 0.5) * ft.cell, y: (row + 0.5) * ft.cell };
    const from = { x: at.x - dx * ft.cell, y: at.y - dy * ft.cell };
    if (walledOff(solidsNear(world, from, ft.cell * 1.5, gates), from, at)) continue;
    const chance =
      ft.spread.chance *
      to *
      (0.4 + 0.6 * (c.heat / ft.maxHeat)) *
      (wet > 0 ? ft.wet.spreadShare : 1);
    if (hash01(`${key}:catch`) >= chance) continue;
    const room = ft.maxHeat - (fire.cells[j]?.heat ?? 0);
    const moved = Math.min(room, c.heat * ft.spread.share);
    if (moved <= 0) continue;
    c.heat -= moved;
    heatCell(world, j, moved, c.by);
  }
  if (newlyBurnt) fire.burnt = [...burnt].sort((a, b) => a - b);
  for (const [id, h] of hits) damageCover(world, id, h.amount, 'burn', h.by);
}

/** Catching fire, and going out again. */
function igniteSoldiers(world: World, dt: number): void {
  const t = world.tuning.fire;
  const weather = world.map.weather;
  const wet = isRaining(weather) || weather?.kind === 'snow';
  for (const s of world.state.soldiers) {
    if (!isEligible(s) || s.drive) continue;
    const share = heatAt(world, s) / t.maxHeat;
    if (share > 0) setAlight(s, t.soldier.catchPerSecond * share * dt, byAt(world, s));
    else if (s.burning) {
      const out = t.soldier.fadePerSecond * (wet && !roofAt(world.map, s) ? t.soldier.wetFade : 1);
      s.burning = Math.max(0, s.burning - out * dt);
      if (s.burning === 0) {
        delete s.burning;
        delete s.burnedBy;
      }
    }
  }
}

function byAt(world: World, p: Vec2): string | undefined {
  return world.state.fire?.cells[cellAt(world, p)]?.by;
}

/** Raises how much a soldier is on fire (0..1). */
export function setAlight(s: SoldierState, amount: number, by?: string): void {
  if (s.drive || amount <= 0) return;
  s.burning = Math.min(1, (s.burning ?? 0) + amount);
  if (by !== undefined) s.burnedBy = by;
}

function hurt(world: World, dt: number): void {
  const st = world.state;
  const { map, tuning } = world;
  const t = tuning.fire;
  const cells = st.fire?.cells;
  const burning = !!cells && Object.keys(cells).length > 0;
  for (const s of st.soldiers) {
    if (!isEligible(s)) continue;
    const share = burning ? heatAt(world, s) / t.maxHeat : 0;
    if (share <= 0 && !s.burning) continue;
    const amount =
      t.soldier.damagePerSecond * share * (s.drive ? t.soldier.vehicleShare : 1) +
      t.soldier.burnPerSecond * (s.burning ?? 0);
    const by = (share > 0 ? byAt(world, s) : undefined) ?? s.burnedBy;
    damageSoldier(world, s, amount * dt, by, 'fire');
  }
  if (!burning) return;
  const dps = t.hazardDamagePerSecond * dt;
  /** The hottest cell under a circle. */
  const hottest = (p: Vec2, r: number, ours: boolean): FireCell | null => {
    let best: FireCell | null = null;
    const cols = groundOf(world).cols;
    for (let row = Math.floor((p.y - r) / t.cell); row * t.cell < p.y + r; row++) {
      for (let col = Math.floor((p.x - r) / t.cell); col * t.cell < p.x + r; col++) {
        const c = col >= 0 && row >= 0 && col < cols ? cells[row * cols + col] : undefined;
        if (!c || (best && best.heat >= c.heat)) continue;
        if (ours && enemys(world, c.by)) continue;
        best = c;
      }
    }
    return best;
  };
  const scorch = (
    p: Vec2,
    r: number,
    ours: boolean,
    hit: (amount: number, by: string) => void,
  ): void => {
    const c = hottest(p, r, ours);
    if (c) hit((dps * c.heat) / t.maxHeat, c.by ?? 'fire');
  };
  // Turrets and charges are the enemy's: only our fire hurts them (as with rockets).
  (map.turrets ?? []).forEach((d, i) =>
    scorch(d.position, tuning.turret.radius, true, (a, by) => damageTurret(world, i, a, by)),
  );
  (map.bridges ?? []).forEach((d, i) => {
    if (!d.charge) return;
    scorch(d.charge, tuning.bridge.chargeRadius, true, (a, by) => damageCharge(world, i, a, by));
  });
  (map.objectives ?? []).forEach((d, i) =>
    scorch(d.position, objectiveRadius(d, tuning), true, (a, by) =>
      damageObjective(world, i, a, by, 'fire'),
    ),
  );
  const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
  st.vehicles.forEach((v, i) => {
    const r = vehicleRect(v, lanes[v.lane]!);
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    scorch(c, Math.min(r.w, r.h) / 2, false, (a, by) => damageVehicle(world, i, a, by));
  });
}

function enemys(world: World, by: string | undefined): boolean {
  const s = by !== undefined ? soldierIndex(world.state.soldiers).get(by) : undefined;
  return !!s && teamOf(s) === 'enemy';
}

/** (PHASE26) Which way out of (or round) the fire near `s`, or null when there's none close. */
export function fireNear(
  world: World,
  s: Vec2,
  reach: number,
): { inIt: boolean; away: Vec2 } | null {
  const fire = fireView(world);
  if (!fire || fire.heat.length === 0) return null;
  const min = world.tuning.fire.aiAvoidHeat;
  const here = heatAt(world, s);
  let x = 0;
  let y = 0;
  let any = here >= min;
  for (const [dx, dy] of NEIGHBOURS) {
    const len = Math.hypot(dx, dy);
    for (const d of [reach / 2, reach]) {
      const h = heatAt(world, { x: s.x + (dx / len) * d, y: s.y + (dy / len) * d });
      if (h < min) continue;
      any = true;
      x -= ((dx / len) * h * reach) / d;
      y -= ((dy / len) * h * reach) / d;
    }
  }
  if (!any) return null;
  const l = Math.hypot(x, y);
  return { inIt: here >= min, away: l > 1e-6 ? { x: x / l, y: y / l } : { x: 0, y: 0 } };
}

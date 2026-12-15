/**
 * (2026-12, [D202]) The battlefield as a side sees it: a grid of cells, each with a **danger**
 * (how much of what it knows could hurt a soldier standing there) and an **opportunity** per
 * weapon reach (how much it could hit from there, and how exposed those targets are from that
 * angle). Shared by every AI soldier on the side; each picks its spot from it.
 *
 * Knowledge, not truth: foes it has seen (`SideIntel.foes`) and noises it has heard (gunfire,
 * impacts, engines, blasts: a soft patch where they seemed to come from). Every
 * `field.everySeconds` the knowledge is frozen into the world state (`intel.<side>.frozen`), and
 * the grid is a pure function of that frozen copy and the map, cached by the copy's identity: a
 * snapshot restored mid-way rebuilds exactly the same grid.
 *
 * Allies are added per soldier when it scores a spot (a small crowd ring adds danger, a wider
 * ring takes some off; a Shield's lee and a soldier who just fired a loud weapon), since those
 * depend on who is asking.
 */
import { roleDef } from '../../content/roles';
import type { AiTactics } from '../../content/tuning';
import { meters } from '../../content/units';
import { secondsToTicks, type Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import { mineHidden } from '../entities/mine';
import { soldierMaxHp, teamOf, type SoldierState, type SoldierTeam } from '../entities/soldier';
import type { World } from '../state';
import { rayRect } from '../world/collision';
import { coverCrossings, standingCover } from '../world/cover';
import { isWalkable } from '../world/nav';

export type FieldTuning = AiTactics['field'];

/** A foe the side has seen: where, when, how strong, and where its slow gun points (if any). */
export interface KnownFoe {
  id: string;
  x: number;
  y: number;
  tick: Tick;
  /** Role threat × health share. */
  str: number;
  /** Its weapon's reach, world units. */
  reach: number;
  /** Its weapon throws blasts (grenades, rockets, shells): crowds are worse. */
  blast?: true;
  /** A slow gun (turret, set-up MG, prone Sniper): where it points and half its arc. */
  aim?: number;
  half?: number;
}

/** Something heard (or shot at it) without seeing who: a soft patch of danger. */
export interface Noise {
  x: number;
  y: number;
  /** How wide the guess is, world units. */
  r: number;
  /** How dangerous (≈ a foe's strength). */
  w: number;
  tick: Tick;
}

export interface SideIntel {
  foes: KnownFoe[];
  noises: Noise[];
  /** The knowledge the current grid is built from, frozen at `at`. */
  frozen?: { at: Tick; foes: KnownFoe[]; noises: Noise[] };
}

/** Per side, in `WorldState.intel`. */
export type Intel = Partial<Record<SoldierTeam, SideIntel>>;

/** Reach classes for opportunity: short (shotgun, SMG), mid (rifle, MG…), long (sniper). */
export type ReachClass = 0 | 1 | 2;

export interface Field {
  cell: number;
  cols: number;
  rows: number;
  /** Cells computed this time (near the side's soldiers); others are 0 and not walkable. */
  walk: Uint8Array;
  danger: Float32Array;
  opp: [Float32Array, Float32Array, Float32Array];
  /** Whether the foes it knows of throw blasts. */
  blast: boolean;
  /** The reach of each class, world units. */
  reach: [number, number, number];
  /** The biggest danger or opportunity anywhere (≥ 1): spot scores are relative to it. */
  peak: number;
}

// ---------- knowledge ----------

function intelOf(world: World, side: SoldierTeam): SideIntel {
  const all = (world.state.intel ??= {});
  return (all[side] ??= { foes: [], noises: [] });
}

/** A soldier's weapon reach, world units (vehicles: the cannon / MG). */
export function reachOf(world: World, s: SoldierState): number {
  const t = world.tuning;
  if (s.roleId === 'mortar') return t.mortar.maxRange;
  switch (roleDef(s.roleId).weapon) {
    case 'smg':
      return t.smg.range;
    case 'mg':
      return t.mg.range;
    case 'grenade':
      return t.grenade.maxRange;
    case 'sniper':
      return t.sniper.range;
    case 'pistol':
      return t.pistol.range;
    case 'shotgun':
      return t.shotgun.range;
    case 'rocket':
      return t.rocket.range;
    case 'shell':
      return t.shell.range;
    default:
      return t.rifle.range;
  }
}

/** The reach class a soldier fights at. */
export function reachClass(s: SoldierState): ReachClass {
  const w = roleDef(s.roleId).weapon;
  if (w === 'shotgun' || w === 'smg' || w === 'pistol') return 0;
  if (w === 'sniper' || s.roleId === 'mortar') return 2;
  return 1;
}

/** Where a slow gun points and half its arc (radians), or null: free aim. */
export function slowGun(world: World, o: SoldierState): { aim: number; half: number } | null {
  const arc = (world.tuning.stance.arc.degrees * Math.PI) / 360;
  if (o.drive) return { aim: o.drive.turret, half: 0.5 };
  const w = roleDef(o.roleId).weapon;
  if (o.settled === 'deployed' && w === 'mg') return { aim: o.arcCenter ?? o.facing, half: arc };
  if (o.settled === 'prone' && w === 'sniper') return { aim: o.arcCenter ?? o.facing, half: arc };
  return null;
}

/** `s`'s side has seen `o` now. */
export function noteFoe(world: World, s: SoldierState, o: SoldierState): void {
  const intel = intelOf(world, teamOf(s));
  const hp = o.hp / Math.max(1, soldierMaxHp(world.tuning, o.roleId, o.team));
  const w = roleDef(o.roleId).weapon;
  const gun = slowGun(world, o);
  const foe: KnownFoe = {
    id: o.id,
    x: o.x,
    y: o.y,
    tick: world.state.tick,
    str: roleDef(o.roleId).ai.threat * Math.max(0.2, hp),
    reach: reachOf(world, o),
    ...(w === 'grenade' || w === 'rocket' || w === 'shell' ? { blast: true as const } : {}),
    ...(gun ? { aim: gun.aim, half: gun.half } : {}),
  };
  const i = intel.foes.findIndex((f) => f.id === o.id);
  if (i >= 0) intel.foes[i] = foe;
  else {
    intel.foes.push(foe);
    intel.foes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}

/** `side` heard (or was shot at from) somewhere around `at`, within about `r`. */
export function noteNoise(world: World, side: SoldierTeam, at: Vec2, r: number, w: number): void {
  const intel = intelOf(world, side);
  const tick = world.state.tick;
  // One patch per cell and tick is plenty (many hear the same shot).
  const cell = meters(world.tuning.ai.tactics.field.cellMeters);
  const same = intel.noises.find(
    (n) => n.tick === tick && Math.abs(n.x - at.x) < cell && Math.abs(n.y - at.y) < cell,
  );
  if (same) {
    same.w = Math.max(same.w, w);
    same.r = Math.max(same.r, r);
    return;
  }
  intel.noises.push({ x: at.x, y: at.y, r, w, tick });
  const cap = world.tuning.ai.tactics.field.maxNoises;
  if (intel.noises.length > cap) intel.noises.splice(0, intel.noises.length - cap);
}

/**
 * Freezes each side's knowledge every `field.everySeconds` (dropping what's too old, and foes
 * known dead). Called once per tick, before the AI thinks.
 */
export function freezeIntel(world: World): void {
  const f = world.tuning.ai.tactics.field;
  const tick = world.state.tick;
  const every = Math.max(1, secondsToTicks(f.everySeconds));
  if (tick % every !== 0 || !world.state.intel) return;
  const foeAge = secondsToTicks(f.foeMemorySeconds);
  const noiseAge = secondsToTicks(f.noiseSeconds);
  const alive = new Set(world.state.soldiers.filter((s) => s.alive).map((s) => s.id));
  for (const side of ['enemy', 'player'] as const) {
    const intel = world.state.intel[side];
    if (!intel) continue;
    intel.foes = intel.foes.filter((x) => tick - x.tick <= foeAge && alive.has(x.id));
    intel.noises = intel.noises.filter((n) => tick - n.tick <= noiseAge);
    intel.frozen = {
      at: tick,
      foes: intel.foes.map((x) => ({ ...x })),
      noises: intel.noises.map((n) => ({ ...n })),
    };
  }
}

// ---------- the grid ----------

const cache = new WeakMap<object, Field>();

/** The side's current grid (null before its first freeze or with the field off). */
export function fieldOf(world: World, side: SoldierTeam): Field | null {
  const frozen = world.state.intel?.[side]?.frozen;
  if (!frozen) return null;
  let f = cache.get(frozen);
  if (!f) {
    f = buildField(world, side, frozen);
    cache.set(frozen, f);
  }
  return f;
}

export function cellIndex(f: Field, p: Vec2): number {
  const c = Math.floor(p.x / f.cell);
  const r = Math.floor(p.y / f.cell);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return -1;
  return r * f.cols + c;
}

export function cellCentre(f: Field, i: number): Vec2 {
  return { x: ((i % f.cols) + 0.5) * f.cell, y: (Math.floor(i / f.cols) + 0.5) * f.cell };
}

/** The tuning the side plays with (its first AI soldier's skill; difficulty is per side). */
function sideTuning(world: World, side: SoldierTeam): FieldTuning {
  const s = world.state.soldiers.find((o) => o.ai && o.alive && teamOf(o) === side);
  const sk = s ? squadSkill(world, s) : undefined;
  return { ...world.tuning.ai.tactics.field, ...(sk ?? {}) };
}

function squadSkill(world: World, s: SoldierState): Partial<FieldTuning> | undefined {
  const sq = (world.map.squads ?? []).find((q) => q.id === s.ai!.squad);
  return sq?.skill?.tactics?.field as Partial<FieldTuning> | undefined;
}

function buildField(
  world: World,
  side: SoldierTeam,
  frozen: { at: Tick; foes: KnownFoe[]; noises: Noise[] },
): Field {
  const ft = sideTuning(world, side);
  const t = world.tuning;
  const cell = meters(ft.cellMeters);
  const cols = Math.max(1, Math.ceil(world.map.width / cell));
  const rows = Math.max(1, Math.ceil(world.map.height / cell));
  const n = cols * rows;
  const reach: [number, number, number] = [t.shotgun.range * 1.2, t.rifle.range, t.sniper.range];
  const f: Field = {
    cell,
    cols,
    rows,
    walk: new Uint8Array(n),
    danger: new Float32Array(n),
    opp: [new Float32Array(n), new Float32Array(n), new Float32Array(n)],
    blast: frozen.foes.some((x) => x.blast),
    reach,
    peak: 1,
  };
  // Only cells near the side's own soldiers matter (big campaign maps).
  const near = meters(ft.extentMeters);
  const ours = world.state.soldiers.filter((o) => o.ai && o.alive && teamOf(o) === side);
  for (const o of ours) {
    const c0 = Math.max(0, Math.floor((o.x - near) / cell));
    const c1 = Math.min(cols - 1, Math.floor((o.x + near) / cell));
    const r0 = Math.max(0, Math.floor((o.y - near) / cell));
    const r1 = Math.min(rows - 1, Math.floor((o.y + near) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        if (f.walk[i]) continue;
        f.walk[i] = isWalkable(world, cellCentre(f, i), false) ? 1 : 2;
      }
    }
  }
  const walls = world.map.walls;
  const cover = standingCover(world);
  const near2 = t.cover.fireOverDistance + cell * 0.5;
  const age = (tick: Tick, span: number) => Math.max(0, 1 - (frozen.at - tick) / Math.max(1, span));
  const foeSpan = secondsToTicks(ft.foeMemorySeconds);
  const noiseSpan = secondsToTicks(ft.noiseSeconds);
  const longest = Math.max(...reach);
  for (let i = 0; i < n; i++) {
    if (f.walk[i] !== 1) continue;
    const p = cellCentre(f, i);
    let danger = 0;
    let o0 = 0;
    let o1 = 0;
    let o2 = 0;
    for (const foe of frozen.foes) {
      const d = distance(p, foe);
      const fade = 0.4 + 0.6 * age(foe.tick, foeSpan);
      if (d > Math.max(foe.reach, longest) || d < 1) continue;
      const dir = { x: (foe.x - p.x) / d, y: (foe.y - p.y) / d };
      let blocked = false;
      for (const w of walls) {
        const h = rayRect(p, dir, w);
        if (h !== null && h < d) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      // Cover by the cell shields it (and it fires over); by the foe, shields the foe; between,
      // both. Solid cover nobody fires over shields both wherever it is.
      let shieldMe = 1;
      let shieldThem = 1;
      for (const x of coverCrossings(cover, p, dir, d, t, 'bullet', false)) {
        const k = 1 - x.piece.bullet;
        const solid = x.piece.bullet >= t.cover.fireOverBelow;
        if (solid || (x.distance > near2 && x.distance < d - near2)) {
          shieldMe *= k;
          shieldThem *= k;
        } else if (x.distance <= near2) shieldMe *= k;
        else shieldThem *= k;
      }
      if (d <= foe.reach) {
        let cone = 1;
        if (foe.aim !== undefined && ft.cones) {
          const to = Math.atan2(p.y - foe.y, p.x - foe.x);
          const off = Math.abs(Math.atan2(Math.sin(to - foe.aim), Math.cos(to - foe.aim)));
          if (off > (foe.half ?? 0.5)) cone = ft.coneOutside;
        }
        danger += foe.str * hitShare(d, foe.reach, ft.rangeFalloff) * shieldMe * cone * fade;
      }
      // Hits get rarer with distance (spread, and bullets weaken past their range): both ways.
      const v = foe.str * shieldThem * fade;
      if (d <= reach[0]) o0 += v * hitShare(d, reach[0], ft.rangeFalloff);
      if (d <= reach[1]) o1 += v * hitShare(d, reach[1], ft.rangeFalloff);
      if (d <= reach[2]) o2 += v * hitShare(d, reach[2], ft.rangeFalloff);
    }
    for (const noise of frozen.noises) {
      const d = distance(p, noise);
      const fade = age(noise.tick, noiseSpan);
      if (d < noise.r) danger += noise.w * (1 - d / noise.r) * fade;
      const r1 = noise.r + reach[1];
      if (d < r1) o1 += ft.noiseOpportunity * noise.w * (1 - d / r1) * fade;
    }
    f.danger[i] = danger;
    f.opp[0][i] = o0;
    f.opp[1][i] = o1;
    f.opp[2][i] = o2;
  }
  for (let i = 0; i < n; i++) {
    f.peak = Math.max(f.peak, f.danger[i]!, f.opp[0][i]!, f.opp[1][i]!, f.opp[2][i]!);
  }
  // Mines the side knows of.
  const mt = t.mine;
  const mineR = mt.triggerRadius + mt.blastRadius * 0.5;
  world.state.mines.forEach((m, k) => {
    if (m.state === 'detonated') return;
    const known = side === 'enemy' ? false : mt.hidden ? !!m.spotted : !mineHidden(world, k);
    if (!known) return;
    const at = world.map.mines![k]!.position;
    for (let i = 0; i < n; i++) {
      if (f.walk[i] !== 1) continue;
      const d = distance(cellCentre(f, i), at);
      if (d < mineR + cell * 0.5) f.danger[i] = f.danger[i]! + ft.mineDanger;
    }
  });
  return f;
}

/** How likely a hit is at `d` of a weapon's `reach`, relative to point blank. */
function hitShare(d: number, reach: number, falloff: number): number {
  return Math.max(0, 1 - falloff * (d / reach));
}

// ---------- picking a spot ----------

export type SpotMode = 'fight' | 'safe';

export interface SpotChoice {
  at: Vec2;
  score: number;
  opp: number;
  danger: number;
}

/**
 * The best cell for `s` within `field.searchMeters`: fighting, opportunity × keenness against
 * danger × caution; safe (hurt), mostly danger. Minus the walk there (and the danger on the way,
 * by `routeWeight`), cells teammates have claimed (`claims`) and the crowd. The cell it stands
 * in gets `stayBonus` (no dithering).
 */
export function bestSpot(
  world: World,
  s: SoldierState,
  mode: SpotMode,
  keen: number,
  caution: number,
): SpotChoice | null {
  const side = teamOf(s);
  const f = fieldOf(world, side);
  if (!f) return null;
  const ft = sideTuningFor(world, s);
  const cls = reachClass(s);
  const R = meters(ft.searchMeters);
  const here = cellIndex(f, s);
  const span = Math.ceil(R / f.cell);
  const c0 = Math.floor(s.x / f.cell);
  const r0 = Math.floor(s.y / f.cell);
  const tick = world.state.tick;
  const allies = world.state.soldiers.filter(
    (o) =>
      o !== s &&
      o.alive &&
      teamOf(o) === side &&
      !o.drive &&
      distance(o, s) <= R + meters(ft.supportMeters),
  );
  const claims = ft.claims
    ? allies.flatMap((o) =>
        o.ai?.spot && tick - o.ai.spot.tick < secondsToTicks(ft.repickSeconds * 3)
          ? [o.ai.spot]
          : [],
      )
    : [];
  const crowdR = meters(ft.crowdMeters);
  const supportR = meters(ft.supportMeters);
  const crowd = ft.crowdDanger * (f.blast ? 2 : 1);
  const revealedFor = secondsToTicks(ft.revealedSeconds);
  const loud = allies.filter((o) => {
    const w = roleDef(o.roleId).weapon;
    return (
      (w === 'sniper' || w === 'mg' || w === 'rocket' || w === 'shell') &&
      tick - (o.lastFiredTick ?? -1e9) <= revealedFor
    );
  });
  const shields = allies.filter((o) => o.roleId === 'shield');
  // Falling back means away: a safe spot must be farther from the nearest known foe than here.
  const known = world.state.intel?.[side]?.frozen?.foes ?? [];
  const nearestFoe = (p: Vec2) => {
    let m = Infinity;
    for (const k of known) m = Math.min(m, distance(k, p));
    return m;
  };
  const away = mode === 'safe' && known.length > 0 ? nearestFoe(s) + meters(ft.safeAwayMeters) : 0;
  let best: SpotChoice | null = null;
  let stay: SpotChoice | null = null;
  // Walking under fire costs more (and it can't shoot well on the move).
  const dangerHere = here >= 0 ? f.danger[here]! / f.peak : 0;
  const walkCost = ft.travelCost * (1 + 2 * dangerHere);
  for (let r = r0 - span; r <= r0 + span; r++) {
    if (r < 0 || r >= f.rows) continue;
    for (let c = c0 - span; c <= c0 + span; c++) {
      if (c < 0 || c >= f.cols) continue;
      const i = r * f.cols + c;
      if (f.walk[i] !== 1) continue;
      const p = cellCentre(f, i);
      const d = distance(p, s);
      if (d > R) continue;
      // Relative to the field's peak, so walking and staying put weigh the same in any fight.
      let danger = f.danger[i]! / f.peak;
      // Allies: crowding adds danger, numbers nearby take some off; a Shield's lee more.
      let support = 0;
      for (const a of allies) {
        const da = distance(a, p);
        if (da < crowdR) danger += crowd * (1 - da / crowdR);
        if (da < supportR) support++;
      }
      danger -= Math.min(danger * 0.5, ft.supportDanger * (1 - Math.pow(0.6, support)));
      for (const sh of shields) {
        if (distance(sh, p) < meters(2.5)) danger *= 1 - ft.shieldShare;
      }
      for (const a of loud) {
        const da = distance(a, p);
        if (da < meters(ft.revealedMeters)) danger += ft.revealedDanger;
      }
      if (
        away > 0 &&
        (nearestFoe(p) < meters(ft.safeFoeMeters) || (i !== here && nearestFoe(p) < away))
      )
        continue;
      const opp = f.opp[cls][i]!;
      const o = opp / f.peak;
      const dn = danger;
      let score = mode === 'fight' ? keen * o - caution * dn : -2 * dn + ft.safeOpportunity * o;
      score -= walkCost * (d / R);
      if (ft.routeWeight > 0 && d > f.cell) {
        let route = 0;
        for (const k of [0.33, 0.66]) {
          const j = cellIndex(f, { x: s.x + (p.x - s.x) * k, y: s.y + (p.y - s.y) * k });
          if (j >= 0) route += f.danger[j]! / f.peak;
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
  // Moving has to be clearly worth it (more so under fire); else it stays and fights.
  if (
    stay &&
    best &&
    best !== stay &&
    best.score < stay.score + ft.moveGain * (1 + 2 * dangerHere)
  ) {
    return { ...stay, at: { x: s.x, y: s.y } };
  }
  return best;
}

function sideTuningFor(world: World, s: SoldierState): FieldTuning {
  return { ...world.tuning.ai.tactics.field, ...(squadSkill(world, s) ?? {}) };
}

/**
 * Gunboats ([D295]): a floating platform with a crew. The boat follows its path (`MapDef.boats`) and
 * carries the soldiers of one squad at fixed spots on deck; they are ordinary soldiers and do all the
 * shooting. The hull stops some of the shots at them and takes that damage itself (`tuning.armor`'s
 * rule, front / side / rear). At 0 HP it sinks with everyone on it. With its crew dead, or the mission
 * over, it hurries off, without ever turning round. Water keeps everybody else away from it.
 */
import type { Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import { armorFrom, pierceOf, throughArmor } from '../combat/armor';
import { damageSoldier } from '../combat/damage';
import { emit, type World } from '../state';
import { rayRect } from '../world/collision';
import { rectContains, type BoatDef, type Rect } from '../world/map';
import { quantizePosition } from '../../contracts/quantize';
import type { SoldierState } from './soldier';

export interface BoatState {
  id: string;
  /** How far along its path its middle is (world units), and its speed along it (units/s). */
  along: number;
  speed: number;
  hp: number;
  /** Off for good: crew dead or mission over. */
  leaving?: true;
  /** Sunk at this tick; the wreck stays. */
  sunk?: Tick;
  /** Out of the map. */
  gone?: true;
}

/** Where a crewman stands: from the boat's middle, toward the bow and to starboard. */
export interface DeckSpot {
  boat: string;
  ahead: number;
  aside: number;
}

export interface BoatView {
  id: string;
  x: number;
  y: number;
  /** Where the bow points. */
  angle: number;
  length: number;
  beam: number;
  hp: number;
  maxHp: number;
  along: number;
  sunk?: Tick;
}

export interface Pose extends Vec2 {
  angle: number;
}

export function pathLength(path: readonly Vec2[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += distance(path[i - 1]!, path[i]!);
  return d;
}

/** The boat's middle and heading `along` its path; straight on past either end. */
export function boatPose({ path }: Pick<BoatDef, 'path'>, along: number): Pose {
  let left = along;
  for (let i = 1; ; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const d = distance(a, b);
    if (left <= d || i === path.length - 1) {
      const k = left / d;
      return {
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    left -= d;
  }
}

/** `p` as the boat sees it: x toward the bow, y to starboard. */
export function toDeck(pose: Pose, p: Vec2): Vec2 {
  return turned({ x: p.x - pose.x, y: p.y - pose.y }, -pose.angle);
}

function turned(v: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

const defOf = (world: World, id: string): BoatDef => world.map.boats!.find((b) => b.id === id)!;

const hullOf = ({ tuning }: World): Rect => {
  const { length, beam } = tuning.boat;
  return { x: -length / 2, y: -beam / 2, w: length, h: beam };
};

/** A squad has just arrived: if it crews a boat, the boat is here too. */
export function launchBoats(world: World): void {
  const st = world.state;
  for (const def of world.map.boats ?? []) {
    if (st.boats?.some((b) => b.id === def.id)) continue;
    const crew = st.soldiers.filter((s) => s.team === 'enemy' && s.spawnPointId === def.squad);
    if (crew.length === 0) continue;
    st.boats = [...(st.boats ?? []), { id: def.id, along: 0, speed: 0, hp: world.tuning.boat.hp }];
    const pose = boatPose(def, 0);
    for (const s of crew) {
      const at = toDeck(pose, s);
      s.deck = { boat: def.id, ahead: at.x, aside: at.y };
    }
  }
}

/** Moves every boat, and everyone on it (the dead too) exactly with it. */
export function stepBoats(world: World): void {
  const st = world.state;
  const t = world.tuning.boat;
  for (const b of st.boats ?? []) {
    if (b.gone) continue;
    const def = defOf(world, b.id);
    const crew = st.soldiers.filter((s) => s.deck?.boat === b.id);
    if (b.sunk === undefined) {
      if (st.missionComplete || st.retreatSince !== undefined || !crew.some((s) => s.alive))
        b.leaving = true;
      sail(world, b, def, t);
    }
    place(def, b, crew);
    if (b.gone) {
      for (const s of crew) {
        if (!s.alive) continue;
        // Got away: no longer in this battle, and nobody's kill.
        s.alive = false;
        s.gone = true;
        s.deathTick = st.tick;
      }
    }
  }
}

function sail(world: World, b: BoatState, def: BoatDef, t: World['tuning']['boat']): void {
  const end = pathLength(def.path);
  // One that stops short of something backs out; one that doesn't carries on.
  const back = def.stopAt !== undefined;
  let want: number;
  if (b.leaving) want = back ? -t.leaveSpeed : t.leaveSpeed;
  else if (back) want = Math.min(t.speed, Math.max(0, def.stopAt! - b.along));
  else want = t.speed;
  const dv = t.accel / 60;
  b.speed = b.speed < want ? Math.min(want, b.speed + dv) : Math.max(want, b.speed - dv);
  b.along += b.speed / 60;
  if (b.along < -t.length || b.along > end + t.length) b.gone = true;
}

function place(def: BoatDef, b: BoatState, crew: readonly SoldierState[]): void {
  const pose = boatPose(def, b.along);
  for (const s of crew) {
    const v = turned({ x: s.deck!.ahead, y: s.deck!.aside }, pose.angle);
    s.x = quantizePosition(pose.x + v.x);
    s.y = quantizePosition(pose.y + v.y);
  }
}

/** Where a ray meets each hull still afloat (null: it misses, or starts on board). */
export function boatsAlong(
  world: World,
  from: Vec2,
  dir: Vec2,
): { index: number; id: string; distance: number }[] {
  const out: { index: number; id: string; distance: number }[] = [];
  const hull = hullOf(world);
  world.state.boats?.forEach((b, index) => {
    if (b.gone || b.sunk !== undefined) return;
    const pose = boatPose(defOf(world, b.id), b.along);
    const at = toDeck(pose, from);
    if (rectContains(hull, at)) return;
    const d = rayRect(at, turned(dir, -pose.angle), hull);
    if (d !== null) out.push({ index, id: b.id, distance: d });
  });
  return out;
}

/** The share of a blast at `c` the hull keeps from a crewman: none if it went off on board. */
export function hullShelter(
  world: World,
  s: Pick<SoldierState, 'x' | 'y' | 'deck'>,
  c: Vec2,
): number {
  const b = s.deck && world.state.boats?.find((x) => x.id === s.deck!.boat);
  if (!b || b.sunk !== undefined) return 0;
  const at = toDeck(boatPose(defOf(world, b.id), b.along), c);
  return rectContains(hullOf(world), at) ? 0 : world.tuning.boat.stops;
}

export function damageBoat(
  world: World,
  index: number,
  amount: number,
  by: string,
  kind: string,
  from: Vec2,
): void {
  const st = world.state;
  const b = st.boats![index]!;
  // Its own side's shots and shells don't hurt it.
  if (b.gone || b.sunk !== undefined || amount <= 0) return;
  if (st.soldiers.find((s) => s.id === by)?.team === 'enemy') return;
  const pose = boatPose(defOf(world, b.id), b.along);
  const armor = armorFrom(world.tuning.boat.armor, pose, pose.angle, from);
  const through = throughArmor(armor, pierceOf(world.tuning, kind));
  const hit = amount * through;
  b.hp = Math.max(0, b.hp - hit);
  emit(world, {
    kind: 'damaged',
    tick: st.tick,
    target: b.id,
    amount: hit,
    by,
    ...(through < 0.3 ? { armored: true as const } : {}),
  });
  if (b.hp > 0) return;
  b.sunk = st.tick;
  b.speed = 0;
  emit(world, { kind: 'hazardDestroyed', tick: st.tick, id: b.id, by });
  for (const s of st.soldiers) {
    // 'drum': it blows up under them. 'crush': no armor helps.
    if (s.deck?.boat === b.id) damageSoldier(world, s, SUNK, by, 'drum', pose, 'crush');
  }
}
/** Nobody survives it. */
const SUNK = 1e6;

/** A blast at `c` hurts every hull it reaches, less toward its edge (`tuning.blast`). */
export function blastBoats(
  world: World,
  c: Vec2,
  radius: number,
  amount: number,
  by: string,
  kind: string,
): void {
  const { length, beam } = world.tuning.boat;
  world.state.boats?.forEach((b, i) => {
    const at = toDeck(boatPose(defOf(world, b.id), b.along), c);
    const d = Math.hypot(
      Math.max(0, Math.abs(at.x) - length / 2),
      Math.max(0, Math.abs(at.y) - beam / 2),
    );
    if (d > radius) return;
    const share = 1 - (1 - world.tuning.blast.edgeShare) * (d / radius);
    damageBoat(world, i, amount * share, by, kind, c);
  });
}

export function boatViews(world: World): BoatView[] | undefined {
  const { length, beam, hp: maxHp } = world.tuning.boat;
  const here = world.state.boats?.filter((b) => !b.gone);
  if (!here?.length) return undefined;
  return here.map((b) => ({
    id: b.id,
    ...boatPose(defOf(world, b.id), b.along),
    length,
    beam,
    hp: b.hp,
    maxHp,
    along: b.along,
    ...(b.sunk !== undefined ? { sunk: b.sunk } : {}),
  }));
}

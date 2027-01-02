/**
 * Guns that stand somewhere: a heavy machine gun, a mortar in its pit, an anti-tank gun. Whoever
 * steps up to one and uses it is its crew, theirs or ours, until he lets go or dies; only
 * explosives wreck it. Reach, heat and reload belong to the gun, not to the man behind it.
 *
 * Who mans a gun is only kept on the soldier (`SoldierState.mount`), so a dead crew, or an echo whose
 * recording is over, frees the gun without anybody having to notice.
 */
import type { Tuning } from '../../content/tuning';
import { hash01 } from '../core/hash';
import { DT, secondsToTicks, type Tick } from '../core/time';
import { distance, distanceSq, wrapAngle, type Vec2 } from '../core/vec';
import { recoverRecoil, spreadOf, spreadOffset, standUp } from '../combat/guns';
import { fireShot } from '../combat/shots';
import { emit, type World } from '../state';
import { currentSolids, dynamicBlockers } from '../world/blockers';
import { moveCircle } from '../world/collision';
import { goingOver } from '../world/cover-climb';
import { heightShare, withHeight } from '../world/elevation';
import type { MountedGunDef } from '../world/map';
import { throwGrenade } from './grenade';
import { launchRocket } from './rocket';
import { isEligible, teamOf, type SoldierInput, type SoldierState } from './soldier';

export interface MountedGun {
  id: string;
  /** 0: a wreck. */
  hp: number;
  /** Where it points, radians. */
  aim: number;
  /** A heavy machine gun's, 0 to 1. */
  heat: number;
  /** Too hot to fire until it has cooled down to `readyHeat`. */
  overheated?: true;
  recoil: number;
  nextFireTick: Tick;
  wreckedAt?: Tick;
}

/** A gun and its place on the map. */
export interface PlacedGun {
  def: MountedGunDef;
  gun: MountedGun;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function createMountedGuns(defs: readonly MountedGunDef[], t: Tuning): MountedGun[] {
  return defs.map((d) => ({
    id: d.id,
    hp: t.mountedGuns.hp,
    aim: d.facing,
    heat: 0,
    recoil: 0,
    nextFireTick: 0,
  }));
}

export function placedGun(world: World, id: string | undefined): PlacedGun | null {
  const i = id === undefined ? -1 : (world.map.mountedGuns ?? []).findIndex((g) => g.id === id);
  const gun = world.state.mountedGuns?.[i];
  return gun ? { def: world.map.mountedGuns![i]!, gun } : null;
}

/** The gun this soldier mans, or null. */
export function mountOf(world: World, s: SoldierState): PlacedGun | null {
  return s.mount === undefined ? null : placedGun(world, s.mount);
}

/** Where its crew stands: half a path cell clear of it, or nobody finds a way there. */
export function seatOf(t: Tuning, def: MountedGunDef): Vec2 {
  const back = t.mountedGuns.radius[def.kind] + t.soldier.wallRadius + t.nav.cellSize / 2;
  return {
    x: def.position.x - Math.cos(def.facing) * back,
    y: def.position.y - Math.sin(def.facing) * back,
  };
}

export const isSeated = (t: Tuning, def: MountedGunDef, s: Vec2): boolean =>
  distance(s, seatOf(t, def)) < 1;

export function crewOf(world: World, id: string): SoldierState | undefined {
  return world.state.soldiers.find((s) => s.mount === id && isEligible(s));
}

/** Half the arc it covers, radians. */
export const halfArc = (t: Tuning, def: MountedGunDef): number =>
  radians(t.mountedGuns[def.kind].arcDegrees) / 2;

/** Can it be turned to point at `p`? */
export function covers(t: Tuning, def: MountedGunDef, p: Vec2): boolean {
  const to = Math.atan2(p.y - def.position.y, p.x - def.position.x);
  return Math.abs(wrapAngle(to - def.facing)) <= halfArc(t, def);
}

/** How far it reaches: further from high ground, like any gun (a shell's flight is what it is). */
export function mountedRange(world: World, def: MountedGunDef): number {
  const g = world.tuning.mountedGuns;
  if (def.kind === 'mortar') return g.mortar.maxRange;
  if (def.kind === 'at') return g.at.range;
  const { elevation } = world.tuning;
  return g.hmg.range * withHeight(heightShare(world.map, elevation, def.position), elevation.range);
}

/**
 * How far `s` has to reach to take this gun, or null: he can't. There has to be a way round to
 * its crew's place, so nobody takes a pillbox's gun through the slit.
 */
export function reachToGun(world: World, s: SoldierState, { def, gun }: PlacedGun): number | null {
  const t = world.tuning;
  const seat = seatOf(t, def);
  const d = Math.min(distance(s, seat), distance(s, def.position) - t.mountedGuns.radius[def.kind]);
  const busy = s.drive || s.deck || s.ladderClimb || s.ledgeClimb || goingOver(s);
  if (d > t.interact.reach || gun.hp <= 0 || busy || crewOf(world, def.id)) return null;
  const solids = currentSolids(
    world,
    dynamicBlockers(world).filter((b) => b.id !== def.id),
  );
  const way = { x: seat.x - s.x, y: seat.y - s.y };
  return distance(moveCircle(s, way, t.soldier.wallRadius, solids), seat) < 4 ? d : null;
}

export function getOn(world: World, s: SoldierState, { def }: PlacedGun): void {
  standUp(s);
  delete s.reload;
  delete s.building;
  delete s.trenchClimb;
  delete s.iceStep;
  s.sprinting = false;
  s.mount = def.id;
  emit(world, {
    kind: 'interacted',
    tick: world.state.tick,
    by: s.id,
    targetId: def.id,
    mounted: true,
  });
}

/** Lets go, if he has reached his place: halfway round the gun he would be stuck in it. */
export function getOff(world: World, s: SoldierState): boolean {
  const at = mountOf(world, s);
  if (!at || !isSeated(world.tuning, at.def, s)) return false;
  letGo(world, s);
  emit(world, {
    kind: 'interacted',
    tick: world.state.tick,
    by: s.id,
    targetId: at.def.id,
    mounted: false,
  });
  return true;
}

function letGo(world: World, s: SoldierState): void {
  delete s.mount;
  const ready = world.state.tick + secondsToTicks(world.tuning.mountedGuns.leaveSeconds);
  s.nextFireTick = Math.max(s.nextFireTick, ready);
}

/** Where the crew's aim falls, seen from the gun instead of from its crew. */
function fromTheGun(def: MountedGunDef, s: SoldierState, input: SoldierInput) {
  const d = input.aimDistance ?? 600;
  const dx = s.x + Math.cos(input.aim) * d - def.position.x;
  const dy = s.y + Math.sin(input.aim) * d - def.position.y;
  const away = Math.hypot(dx, dy);
  return { aim: away < 40 ? input.aim : Math.atan2(dy, dx), distance: away };
}

/** The movement step of a live soldier on a gun: round to his place, then he turns the gun. */
export function moveCrew(world: World, s: SoldierState, input: SoldierInput): void {
  const t = world.tuning;
  const { def, gun } = mountOf(world, s)!;
  s.moveFrac = 0;
  s.sprinting = false;
  const seat = seatOf(t, def);
  const d = distance(s, seat);
  if (d >= 1) {
    const step = Math.min(1, (t.mountedGuns.boardSpeed * DT) / d);
    s.x += (seat.x - s.x) * step;
    s.y += (seat.y - s.y) * step;
    s.facing = gun.aim;
    return;
  }
  const half = halfArc(t, def);
  const now = wrapAngle(gun.aim - def.facing);
  const want = clamp(wrapAngle(fromTheGun(def, s, input).aim - def.facing), -half, half);
  const most = radians(t.mountedGuns[def.kind].turnDegrees) * DT;
  s.facing = wrapAngle(def.facing + now + clamp(want - now, -most, most));
}

/** After everyone moved: a gun points where its crew faces (so a recorded life turns it too). */
export function stepMountedGuns(world: World): void {
  const { state: st, tuning: t } = world;
  if (!st.mountedGuns) return;
  const { hmg, regenSeconds } = t.mountedGuns;
  st.mountedGuns.forEach((gun, i) => {
    const def = world.map.mountedGuns![i]!;
    gun.heat = Math.max(0, gun.heat - hmg.coolPerSecond * DT);
    if (gun.heat <= hmg.readyHeat) delete gun.overheated;
    gun.recoil = recoverRecoil(gun.recoil, hmg);
    if (def.regen && gun.hp <= 0 && st.tick - gun.wreckedAt! >= secondsToTicks(regenSeconds)) {
      st.mountedGuns![i] = createMountedGuns([def], t)[0]!;
    }
  });
  for (const s of st.soldiers) {
    const at = s.alive ? mountOf(world, s) : null;
    if (!at) continue;
    // An echo that was shoved off its recording before it let go.
    if (distance(s, seatOf(t, at.def)) > t.interact.reach * 2) {
      letGo(world, s);
      continue;
    }
    const half = halfArc(t, at.def);
    at.gun.aim = wrapAngle(at.def.facing + clamp(wrapAngle(s.facing - at.def.facing), -half, half));
  }
}

/** Where a mounted mortar's shell lands, aimed like this. */
export function mountedMortarDistance(t: Tuning, d: number): number {
  return clamp(d, t.mountedGuns.mortar.minRange, t.mountedGuns.mortar.maxRange);
}

/** The action step of a live soldier on a gun. */
export function crewAttack(world: World, s: SoldierState, input: SoldierInput): void {
  const at = mountOf(world, s)!;
  const { def, gun } = at;
  const t = world.tuning.mountedGuns;
  if (!isEligible(s) || !isSeated(world.tuning, def, s)) return;
  const aimed = fromTheGun(def, s, input).distance;
  const d = mountedMortarDistance(world.tuning, aimed);
  if (def.kind === 'mortar') s.windupAim = d;
  const tick = world.state.tick;
  if (!input.fire || gun.overheated || tick < gun.nextFireTick) return;
  const key = `${s.id}@${tick}`;
  if (def.kind === 'mortar') {
    // The AI means what it aims at: nobody that close gets a shell thrown past him.
    if (s.ai && aimed < t.mortar.minRange) return;
    const angle = gun.aim + spreadOffset(`${key}:mortarA`, t.mortar.spread);
    const far = d * (1 + (hash01(`${key}:mortarD`) * 2 - 1) * t.mortar.distanceSpread);
    fireMounted(world, s, at, angle, far);
  } else {
    const spread = spreadOf(t[def.kind], 0, gun.recoil);
    fireMounted(world, s, at, gun.aim + spreadOffset(`${key}:aim`, spread));
  }
}

/** Fires it at exactly this angle: a live crew's shot, or an echo's recorded one. */
export function fireMounted(
  world: World,
  s: SoldierState,
  { def, gun }: PlacedGun,
  angle: number,
  far = 0,
): void {
  const { tuning } = world;
  const t = tuning.mountedGuns;
  const from = { x: def.position.x, y: def.position.y };
  const team = teamOf(s);
  gun.nextFireTick = world.state.tick + Math.max(1, secondsToTicks(t[def.kind].cooldownSeconds));
  if (def.kind === 'mortar') {
    throwGrenade(world, s.id, from, angle, far, 'mortar');
    return;
  }
  if (def.kind === 'at') {
    launchRocket(world, s.id, from, angle, team, 'shell', 'mounted');
    return;
  }
  gun.recoil = Math.min(t.hmg.maxRecoil, gun.recoil + t.hmg.kick);
  gun.heat = Math.min(1, gun.heat + t.hmg.heatPerShot);
  if (gun.heat >= 1) gun.overheated = true;
  const { bullets } = tuning;
  fireShot(world, {
    by: s.id,
    team,
    from,
    angle,
    range: mountedRange(world, def),
    damage: t.hmg.damage,
    cause: 'mg',
    weapon: 'mg',
    headshots: true,
    ...(bullets.enabled
      ? { speed: bullets.speed.mg, drag: bullets.drag.mg, minSpeedShare: bullets.minSpeedShare }
      : {}),
  });
}

/** What a blast at `c` does to the guns in it, whoever's it is. */
export function blastMountedGuns(
  world: World,
  c: Vec2,
  radius: number,
  amount: number,
  by: string,
): void {
  const { state: st, tuning: t } = world;
  st.mountedGuns?.forEach((gun, i) => {
    const def = world.map.mountedGuns![i]!;
    const reach = radius + t.mountedGuns.radius[def.kind];
    if (gun.hp <= 0 || distanceSq(def.position, c) > reach * reach) return;
    gun.hp = Math.max(0, gun.hp - amount);
    emit(world, { kind: 'damaged', tick: st.tick, target: gun.id, amount, by });
    if (gun.hp > 0) return;
    gun.wreckedAt = st.tick;
    for (const s of st.soldiers) if (s.mount === gun.id) letGo(world, s);
    emit(world, { kind: 'hazardDestroyed', tick: st.tick, id: gun.id, by });
  });
}

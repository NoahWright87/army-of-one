/**
 * (07-c) What a live soldier's fire input does, by role ([D36]): the Rifleman and Machine Gunner
 * fire their guns (`guns.ts`);
 * the Grenadier holds fire to wind up a throw and releases to throw ([D37]).
 *
 * (PHASE18, [D159]) No wind-up: pressing fire throws at once, to the aimed distance; then it
 * reloads (`cooldownSeconds`). Holding fire throws again each time it's ready. Moving scatters
 * the throw (angle and distance), like it spreads rifle shots ([D35]).
 * The recording stores the throw's final angle and distance, so echoes replay the same throw.
 */
import { hasLightCannon, launcherStats } from '../../content/gun-stats';
import type { Tuning } from '../../content/tuning';
import { hash01 } from '../core/hash';
import { secondsToTicks, type Tick } from '../core/time';
import { baseRole, hasGear, roleDef } from '../../content/roles';
import {
  aimWithinVehicleArc,
  isEligible,
  teamOf,
  type SoldierInput,
  type SoldierState,
} from '../entities/soldier';
import { launchRocket } from '../entities/rocket';
import { throwGrenade } from '../entities/grenade';
import { stepBuilder } from '../entities/sandbags';
import type { World } from '../state';
import { sprayFlame } from './flame';
import { movingAimOffset } from './shots';
import {
  arcAim,
  gunOf,
  reloadScale,
  isSettling,
  rocketSteadiness,
  spreadOf,
  spreadOffset,
  stepGunner,
  stepMagazine,
  stepStance,
  mortarBand,
} from './guns';

/** Aimed throw distance, clamped to the grenade's range (default: a mid-range throw). */
export function aimedThrowDistance(
  world: World,
  input: SoldierInput,
  thrown: 'grenade' | 'molotov' = 'grenade',
): number {
  const gt = world.tuning[thrown];
  const d = input.aimDistance ?? (gt.minRange + gt.maxRange) / 2;
  return Math.max(gt.minRange, Math.min(gt.maxRange, d));
}

/**
 * (PHASE18, [D159]) Reload progress 0..1 of a throw/launch weapon (Grenadier, Bazooka, tank
 * cannon) after it fires; null when ready (or not such a weapon).
 */
export function reloadProgress(world: World, s: SoldierState): number | null {
  const w = roleDef(s.roleId).weapon;
  if (w !== 'grenade' && w !== 'molotov' && w !== 'rocket' && w !== 'shell') return null;
  const left = s.nextFireTick - world.state.tick;
  if (left <= 0) return null;
  const total = Math.max(
    1,
    secondsToTicks(world.tuning[w].cooldownSeconds * reloadScale(world.tuning, s.roleId)),
  );
  return Math.max(0, Math.min(1, 1 - left / total));
}

/** Applies one tick of a live soldier's fire input. */
export function soldierAttack(world: World, s: SoldierState, input: SoldierInput): void {
  // (PHASE12-b) A vehicle fires where its turret points, not straight at the aim.
  if (s.drive) {
    input = {
      ...input,
      fire: input.fire && aimWithinVehicleArc(world.tuning, s.roleId, s.facing, input.aim),
      aim: s.drive.turret,
    };
  }
  if (s.ladderClimb || s.ledgeClimb) input = { ...input, fire: false, frag: false, molotov: false };
  // (PHASE20, [D160]) Every soldier can steady itself; nobody fires while settling or swapping.
  if (!s.drive) {
    stepStance(world, s, input);
    stepMagazine(world, s, input);
    if (isSettling(world, s)) input = { ...input, fire: false, frag: false, molotov: false };
    for (const gear of THROWN_GEAR) if (input[gear]) throwGear(world, s, input, gear);
    // ([D261]) One or the other: no shooting while aiming a throw, nor right after it.
    if (input.aimingThrow || world.state.tick < (s.throwingUntil ?? 0)) {
      input = { ...input, fire: false };
    }
    // (2026-12, [D198]) A set-up MG or prone Sniper fires within its arc; past it, the mount turns.
    const aim = arcAim(world, s, input.aim);
    if (aim !== input.aim) {
      input = { ...input, aim };
      s.facing = aim;
    }
  }
  // (PHASE12-a) The Bazooka: aim, then launch ([D62]); (PHASE12-b) the tank's cannon too.
  const weapon = roleDef(s.roleId).weapon;
  if (weapon === 'rocket' || weapon === 'shell') {
    stepBazooka(world, s, input, weapon);
    return;
  }
  // (07-e) Sprinting: no firing ([D49]); (PHASE24, [D180]) except a Grenadier's throw.
  const thrown = weapon === 'molotov' ? 'molotov' : 'grenade';
  const throwsOnTheRun = weapon === thrown && world.tuning[thrown].throwWhileSprinting;
  if (s.sprinting && !throwsOnTheRun) input = { ...input, fire: false };
  // (PHASE24, [D184], [D190]) A Mortar set up lobs a shell to the aimed distance.
  if (baseRole(s.roleId) === 'mortar' && s.settled === 'deployed') {
    if (isEligible(s)) stepMortar(world, s, input);
    return;
  }
  // (PHASE24, [D183]) An Engineer holding sandbags builds instead of shooting.
  if (s.building) {
    if (isEligible(s)) stepBuilder(world, s, !!input.fire, input.aim);
    return;
  }
  const gun = gunOf(s, world.tuning);
  if (gun) {
    stepGunner(world, s, input, gun);
    return;
  }
  if (!isEligible(s)) return;
  // (PHASE26) The Flamethrower sprays for as long as fire is held.
  if (weapon === 'flame') {
    if (!input.fire || world.state.tick < s.nextFireTick) return;
    sprayFlame(world, s, input.aim);
    s.nextFireTick =
      world.state.tick + Math.max(1, secondsToTicks(world.tuning.flame.cooldownSeconds));
    return;
  }
  const aimDist = aimedThrowDistance(world, input, thrown);
  s.windupAim = aimDist;
  if (!input.fire || world.state.tick < s.nextFireTick) return;
  // (PHASE18, [D159]) Throw now; the reload comes after.
  throwAt(world, s, input.aim, aimDist, thrown);
  s.nextFireTick =
    world.state.tick +
    Math.max(
      1,
      secondsToTicks(world.tuning[thrown].cooldownSeconds * reloadScale(world.tuning, s.roleId)),
    );
}

/** (PHASE27, [D234]) Gear you throw: each has its own button and long cooldown. */
export type ThrownGear = 'frag' | 'molotov';
export const THROWN_GEAR: readonly ThrownGear[] = ['frag', 'molotov'];

/**
 * Whether it carries that gear: its loadout's, or, on an AI Rifleman, frag grenades for about
 * `ai.gear.riflemanFragShare` of them ([D241]). Always the same soldiers on a map.
 * TODO (#90): not in the arena once its sides have loadouts of their own.
 */
export function carriesGear(world: World, s: SoldierState, gear: ThrownGear): boolean {
  if (hasGear(s.roleId, gear)) return true;
  const share = world.tuning.ai.gear.riflemanFragShare;
  return (
    share > 0 &&
    gear === 'frag' &&
    !!s.ai &&
    (s.roleId ?? 'rifleman') === 'rifleman' &&
    hash01(`${world.map.id}/${world.map.aiSeed ?? ''}/${s.id}:carriesFrag`) < share &&
    !world.map.squads?.some((q) => q.noGrenades && q.id === (s.ai!.origSquad ?? s.ai!.squad))
  );
}

/** Throws gear at the aim, whatever's in hand. */
function throwGear(world: World, s: SoldierState, input: SoldierInput, gear: ThrownGear): void {
  if (!carriesGear(world, s, gear) || !isEligible(s)) return;
  if (gearCooldown(world, s, gear) > 0) return;
  const thrown = gear === 'frag' ? 'grenade' : 'molotov';
  if (s.sprinting && !world.tuning[thrown].throwWhileSprinting) return;
  throwAt(world, s, input.aim, aimedThrowDistance(world, input, thrown), thrown);
  startGearCooldown(world, s, gear);
  s.throwingUntil =
    world.state.tick + Math.max(1, secondsToTicks(world.tuning.loadout.gear.throwSeconds));
}

const gearCooldownTicks = (t: Tuning, gear: ThrownGear): Tick =>
  Math.max(1, secondsToTicks(t.loadout.gear[gear].cooldownSeconds));

/** 0 ready … 1 just thrown. */
export function gearCooldown(world: World, s: SoldierState, gear: ThrownGear): number {
  const next = (gear === 'frag' ? s.nextFragTick : s.nextMolotovTick) ?? 0;
  const left = (next - world.state.tick) / gearCooldownTicks(world.tuning, gear);
  return Math.max(0, Math.min(1, left));
}

export function startGearCooldown(world: World, s: SoldierState, gear: ThrownGear): void {
  const next = world.state.tick + gearCooldownTicks(world.tuning, gear);
  if (gear === 'frag') s.nextFragTick = next;
  else s.nextMolotovTick = next;
}

/** Throws a grenade; moving scatters it. */
function throwAt(
  world: World,
  s: SoldierState,
  aim: number,
  aimDist: number,
  thrown: 'grenade' | 'molotov',
): void {
  const gt = world.tuning[thrown];
  const angle = aim + movingAimOffset(world, s, 'throw', gt.movingSpread);
  const distScatter =
    (hash01(`${s.id}@${world.state.tick}:throwDist`) * 2 - 1) *
    gt.movingDistanceSpread *
    s.moveFrac;
  const distance = Math.max(0, aimDist * (1 + distScatter));
  throwGrenade(world, s.id, s, angle, distance, thrown);
}

/**
 * (PHASE12-a) One live tick of a Bazooka ([D62]) or tank cannon: fire (off cooldown, not
 * sprinting) launches at once, at the aim plus the rolled spread; then it reloads
 * (`cooldownSeconds`). (PHASE18, [D159]: no aiming wind-up before the shot.)
 */
function stepBazooka(
  world: World,
  s: SoldierState,
  input: SoldierInput,
  weapon: 'rocket' | 'shell',
): void {
  if (!isEligible(s)) return;
  const tick = world.state.tick;
  if (!input.fire || s.sprinting || tick < s.nextFireTick) return;
  const rt = launcherStats(world.tuning, weapon, s.roleId);
  const angle =
    input.aim +
    spreadOffset(
      `${s.id}@${tick}:aim`,
      spreadOf(rt, s.moveFrac, 0) * rocketSteadiness(world, s, input.aim),
    );
  const team = teamOf(s) === 'enemy' ? 'enemy' : 'player';
  launchRocket(world, s.id, s, angle, team, weapon, hasLightCannon(s.roleId));
  s.nextFireTick =
    tick + Math.max(1, secondsToTicks(rt.cooldownSeconds * reloadScale(world.tuning, s.roleId)));
}

/** (PHASE24, [D184], [D190]) The aimed shell distance, clamped to the Mortar's band. */
export function mortarDistance(world: World, input: SoldierInput, s?: SoldierState): number {
  const mt = world.tuning.mortar;
  const d = input.aimDistance ?? (mt.minRange + mt.maxRange) / 2;
  const { min, max } = mortarBand(world.tuning, s);
  return Math.max(min, Math.min(max, d));
}

/** One live tick of a set-up Mortar: fire launches a shell (with a little scatter), then reloads. */
function stepMortar(world: World, s: SoldierState, input: SoldierInput): void {
  const mt = world.tuning.mortar;
  const aimDist = mortarDistance(world, input, s);
  s.windupAim = aimDist;
  const tick = world.state.tick;
  if (!input.fire || tick < s.nextFireTick) return;
  // Its pistol's trigger, still held as the tube goes up, isn't a shell at someone too near.
  if (s.ai && (input.aimDistance ?? aimDist) < mortarBand(world.tuning, s).min) return;
  const { spread, distanceSpread } = s.heavyGuns ? world.tuning.heavyGuns.mortar : mt;
  const angle = input.aim + (hash01(`${s.id}@${tick}:mortarA`) * 2 - 1) * spread;
  const distance = aimDist * (1 + (hash01(`${s.id}@${tick}:mortarD`) * 2 - 1) * distanceSpread);
  throwGrenade(world, s.id, s, angle, distance, 'mortar');
  s.nextFireTick =
    tick + Math.max(1, secondsToTicks(mt.cooldownSeconds * reloadScale(world.tuning, s.roleId)));
}

/** (PHASE24) A set-up Mortar's reload, 0..1 (1 = ready). */
export function mortarReload(world: World, s: SoldierState): number {
  const left = s.nextFireTick - world.state.tick;
  if (left <= 0) return 1;
  const total = Math.max(
    1,
    secondsToTicks(world.tuning.mortar.cooldownSeconds * reloadScale(world.tuning, s.roleId)),
  );
  return Math.max(0, Math.min(1, 1 - left / total));
}

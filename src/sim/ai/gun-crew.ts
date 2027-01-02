/**
 * The AI and mounted guns (`entities/mounted-gun.ts`): whoever mans one works it, whatever he was
 * before, and someone near an empty one runs to it. A crew only looks where its gun can point; a foe
 * up close on its blind side makes it let go and fight like anybody else.
 */
import { hash01 } from '../core/hash';
import { compareIds } from '../core/ids';
import { secondsToTicks } from '../core/time';
import { distance, leadPoint, wrapAngle, type Vec2 } from '../core/vec';
import { hasLineOfSight } from '../combat/shots';
import { bodyOf } from '../entities/head';
import {
  covers,
  crewOf,
  isSeated,
  mountedRange,
  mountOf,
  placedGun,
  reachToGun,
  seatOf,
  type PlacedGun,
} from '../entities/mounted-gun';
import { IDLE_INPUT, isEligible, type SoldierInput, type SoldierState } from '../entities/soldier';
import type { World } from '../state';
import { soldierIndex } from '../soldier-index';
import { perceivedVisibility } from '../world/concealment';
import { rectContains } from '../world/map';
import { findPath } from '../world/nav';
import { sightZone } from '../world/vision';
import {
  followPath,
  friendInBlast,
  holdsPost,
  perceive,
  salt,
  setDest,
  shakyAim,
  skillOf,
  spottedFor,
  squadById,
  tacticsOf,
  trackTarget,
  zoneBurst,
  zoneFire,
  type AiState,
} from './brain';

/** On a gun, or on the way to one: what it does this tick. null: nothing to do with guns. */
export function stepGunCrew(
  world: World,
  s: SoldierState,
  ai: AiState,
  foes: readonly SoldierState[],
): SoldierInput | null {
  if (!world.state.mountedGuns) return null;
  const at = mountOf(world, s);
  return at ? workGun(world, s, ai, foes, at) : ai.awake ? runToGun(world, s, ai, foes) : null;
}

/** Lets go of its gun. */
export const letGoOfGun = (s: SoldierState): SoldierInput => ({
  ...IDLE_INPUT,
  aim: s.facing,
  interact: !s.interactHeld,
});

function workGun(
  world: World,
  s: SoldierState,
  ai: AiState,
  foes: readonly SoldierState[],
  at: PlacedGun,
): SoldierInput {
  const { def, gun } = at;
  const { tuning: t } = world;
  const { tick } = world.state;
  const { crew } = t.mountedGuns;
  delete ai.manning;
  /** What to do to have the gun point at `p`. */
  const point = (p: Vec2, fire: boolean): SoldierInput => ({
    ...IDLE_INPUT,
    aim: Math.atan2(p.y - s.y, p.x - s.x),
    aimDistance: distance(s, p),
    fire,
  });
  const along = (angle: number, d: number): Vec2 => ({
    x: def.position.x + Math.cos(angle) * d,
    y: def.position.y + Math.sin(angle) * d,
  });
  const range = mountedRange(world, def);
  const rest = point(along(def.facing, range), false);
  if (!ai.awake || !isSeated(t, def, s)) return rest;

  if (tick >= ai.nextThink) {
    ai.nextThink = tick + Math.max(1, secondsToTicks(t.ai.thinkSeconds));
    if (foes.some((o) => !covers(t, def, o) && crowds(world, s, ai, o))) {
      ai.gunShyUntil = tick + secondsToTicks(crew.shySeconds);
      return letGoOfGun(s);
    }
    const ahead = foes.filter((o) => covers(t, def, o));
    const seen = perceive(world, s, ai, ahead).targetVisible;
    ai.behavior = seen ? 'engage' : 'hold';
    ai.aimErr =
      (hash01(`${salt(world)}${s.id}@${tick}:aimErr`) * 2 - 1) * skillOf(world, s).aimError;
  }

  const target = ai.targetId ? soldierIndex(world.state.soldiers).get(ai.targetId) : undefined;
  const live = ai.behavior === 'engage' && target && isEligible(target) ? target : undefined;

  if (def.kind === 'mortar') {
    const spot = live ?? spottedFor(world, s);
    if (!spot || !covers(t, def, spot)) return rest;
    const { minRange, maxRange } = t.mountedGuns.mortar;
    const d = distance(def.position, spot);
    const clear = !friendInBlast(world, s, spot, t.mortar.blastRadius);
    return point(
      spot,
      d >= minRange && d <= maxRange && clear && onto(gun.aim, def.position, spot),
    );
  }

  if (live) {
    trackTarget(ai, live, tick);
    const big = def.kind === 'at';
    const skill = skillOf(world, s);
    const speed = (big ? t.mountedGuns.at.speed : t.bullets.speed.mg) / 60;
    const body = bodyOf(t, live);
    let p = { x: live.x, y: live.y };
    if (live.drive && big) {
      const v = live.drive.speed / 60;
      const way = { x: Math.cos(live.facing) * v, y: Math.sin(live.facing) * v };
      p = leadPoint(def.position, live, way, speed);
    } else if (!live.drive && ai.track) {
      const way = { x: ai.track.vx * skill.leadShare, y: ai.track.vy * skill.leadShare };
      p = leadPoint(def.position, live, way, speed);
    }
    p = { x: p.x + body.x - live.x, y: p.y + body.y - live.y };
    const d = distance(def.position, p);
    const steady = tacticsOf(world, s)?.mountedAimScale ?? 1;
    const clean = Math.atan2(p.y - def.position.y, p.x - def.position.x);
    let aim = shakyAim(world, s, ai, live, perceivedVisibility(world, s, live), steady, clean);
    if (big) {
      if (!live.drive) {
        const miss = hash01(`${salt(world)}${s.id}@${ai.nextThink}:shell`) * 2 - 1;
        aim += miss * t.mountedGuns.at.soldierAimError;
      }
      const { blastRadius } = t.mountedGuns.at;
      const fire =
        tick >= ai.reactAt &&
        d <= range &&
        d > blastRadius * 1.5 &&
        onto(gun.aim, def.position, p) &&
        !friendInBlast(world, s, live, blastRadius);
      return point(along(aim, d), fire);
    }
    // A heavy machine gun sprays: its fire swings to and fro across the target.
    const wave =
      tick / secondsToTicks(crew.sprayWaveSeconds) + hash01(`${salt(world)}${s.id}:spray`);
    aim += Math.sin(wave * Math.PI * 2) * ((crew.sprayDegrees * Math.PI) / 180);
    const on = secondsToTicks(skill.burstSeconds);
    const off = secondsToTicks(skill.burstPauseSeconds);
    const cycle = on + off;
    const phase =
      off > 0 && on > 0
        ? (tick + Math.floor(hash01(`${salt(world)}${s.id}:burst`) * cycle)) % cycle
        : 0;
    return point(along(aim, d), tick >= ai.reactAt && phase < on && onto(gun.aim, def.position, p));
  }
  if (def.kind !== 'hmg') return rest;

  // It lost sight of someone: it sprays round where they were, cover and all.
  const zone = squadById(world, ai.origSquad ?? ai.squad)?.fireZone;
  const lost = target && isEligible(target) ? ai.lastSeen : null;
  if (
    lost &&
    tick - lost.tick <= secondsToTicks(crew.searchSeconds) &&
    covers(t, def, lost) &&
    (!zone || rectContains(zone, lost))
  ) {
    const d = distance(def.position, lost);
    const wide = Math.atan2(crew.searchRadius, d);
    const wave =
      tick / secondsToTicks(crew.sprayWaveSeconds) + hash01(`${salt(world)}${s.id}:spray`);
    const aim = Math.atan2(lost.y - def.position.y, lost.x - def.position.x);
    return point(along(aim + Math.sin(wave * Math.PI * 2) * wide, d), zoneBurst(world, s));
  }
  const raking = zoneFire(world, s, ai);
  return raking ? point(along(raking.aim, raking.distance), raking.fire) : rest;
}

/** The gun has come round far enough to fire at `p`. */
function onto(aim: number, from: Vec2, p: Vec2): boolean {
  return Math.abs(wrapAngle(Math.atan2(p.y - from.y, p.x - from.x) - aim)) < 0.15;
}

/** A foe it knows of, too close to ignore. */
function crowds(world: World, s: SoldierState, ai: AiState, o: SoldierState): boolean {
  const { leaveRadius } = world.tuning.mountedGuns.crew;
  if (distance(s, o) > leaveRadius) return false;
  const shot = world.state.tick - ai.hurtTick < secondsToTicks(1) || s.hp < ai.lastHp;
  return (
    (shot || sightZone(world.tuning.vision, s, s.facing, o, leaveRadius) !== null) &&
    hasLineOfSight(world, s, o, 'enemy', s.id)
  );
}

function runToGun(
  world: World,
  s: SoldierState,
  ai: AiState,
  foes: readonly SoldierState[],
): SoldierInput | null {
  const { tick } = world.state;
  if (tick >= ai.nextThink) {
    const pick = gunToMan(world, s, ai, foes);
    if (pick) {
      ai.manning = pick.def.id;
      ai.nextThink = tick + Math.max(1, secondsToTicks(world.tuning.ai.thinkSeconds));
      setDest(world, s, ai, seatOf(world.tuning, pick.def));
    } else delete ai.manning;
  }
  const at = placedGun(world, ai.manning);
  if (!at) return null;
  if (reachToGun(world, s, at) !== null) {
    return { ...IDLE_INPUT, aim: at.def.facing, interact: !s.interactHeld };
  }
  const move = followPath(s, ai);
  const walking = move.x !== 0 || move.y !== 0;
  return {
    ...IDLE_INPUT,
    move,
    aim: walking ? Math.atan2(move.y, move.x) : s.facing,
    ...(world.tuning.ai.sprints ? { sprint: true } : {}),
  };
}

/** The empty gun it should man: the nearest it can get to that nobody else is running to. */
function gunToMan(
  world: World,
  s: SoldierState,
  ai: AiState,
  foes: readonly SoldierState[],
): PlacedGun | null {
  const t = world.tuning;
  const { takeOverRadius } = t.mountedGuns.crew;
  if (s.drive || s.deck || ai.wounded || ai.behavior === 'evade' || ai.behavior === 'retreat')
    return null;
  if (world.state.tick < (ai.gunShyUntil ?? 0)) return null;
  if (squadById(world, ai.origSquad ?? ai.squad)?.order.kind === 'advance') return null;
  const reach = holdsPost(world, ai, s) ? t.interact.reach : takeOverRadius;
  const free = (world.map.mountedGuns ?? [])
    .flatMap((def) => placedGun(world, def.id) ?? [])
    .map((at) => ({ at, d: distance(s, seatOf(t, at.def)) }))
    .filter(
      ({ at: { def, gun }, d }) =>
        d <= reach &&
        gun.hp > 0 &&
        !crewOf(world, def.id) &&
        !world.state.soldiers.some((o) => o !== s && o.ai?.manning === def.id && isEligible(o)),
    )
    .sort((a, b) => a.d - b.d || compareIds(a.at.def.id, b.at.def.id));
  if (!free.length || foes.some((o) => crowds(world, s, ai, o))) return null;
  const way = (at: PlacedGun) => findPath(world, s, seatOf(t, at.def), { maxLength: reach * 2 });
  return free.find(({ at }) => way(at))?.at ?? null;
}

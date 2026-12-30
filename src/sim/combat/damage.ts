import { hasGear } from '../../content/roles';
import { BLAST_CASUALTY } from '../../content/tuning';
import { addSmoke } from '../world/concealment';
import { CORPSE_OFFSET_RADII } from '../../content/miniatures';
import type { BlastEvent } from '../events';
import { secondsToTicks } from '../core/time';
import { distanceSq, type Vec2 } from '../core/vec';
import { pushSoldiersOffBridge, soldiersOnBridge } from '../entities/bridge';
import { allObjectivesDone } from '../entities/capture-point';
import { armMine } from '../entities/mine';
import { objectiveRadius } from '../entities/objective';
import {
  isEligible,
  isExplosiveDeath,
  isVehicleRole,
  fullHp,
  type SoldierState,
} from '../entities/soldier';
import { laneInfo, vehicleRect } from '../entities/traffic';
import { emit, type World } from '../state';
import { circleOverlapsRect } from '../world/collision';
import { blastFire } from '../world/fire';
import { armorFrom, pierceOf, roleArmor, throughArmor } from './armor';
import { blastSoldiers } from './blast';

/**
 * Damage and deaths are always simulated, never replayed ([E3]). HP is floored at `minHp`
 * (lead-in invulnerability, [D5]): damage still applies, but a floored soldier can't die.
 */
export function damageSoldier(
  world: World,
  s: SoldierState,
  amount: number,
  by: string | undefined,
  cause: string,
  /** (PHASE12-a) Where the damage comes from (a shot's origin, a blast's centre): armor. */
  from?: Vec2,
  /** (PHASE12-b) Damage kind for pierce (default `cause`), e.g. 'fragment' for shrapnel. */
  kind: string = cause,
  directBlast = false,
  /** ([D308]) A headshot. */
  critical = false,
): void {
  if (!isEligible(s) || amount <= 0) return;
  // (PHASE16) Enemies hit softer ([D136]).
  // (PHASE18) A squad's own `skill.enemyDamageScale` wins (basic training's ambushes).
  if (by !== undefined && s.team !== 'enemy') {
    const shooter = world.state.soldiers.find((o) => o.id === by);
    if (shooter?.team === 'enemy') {
      const squad = shooter.ai?.origSquad;
      const own = squad
        ? (world.map.squads ?? []).find((q) => q.id === squad)?.skill?.enemyDamageScale
        : undefined;
      const scale = own ?? world.tuning.ai.enemyDamageScale;
      if (scale !== 1) amount *= scale;
    }
  }
  // (PHASE12-b) Unified armor ([D70]).
  const armor = armorFrom(roleArmor(world.tuning, s.roleId), s, s.facing, from);
  const through = throughArmor(armor, pierceOf(world.tuning, kind));
  const raw = amount;
  amount *= through;
  const before = s.hp;
  s.hp = Math.max(s.hp - amount, s.minHp, 0);
  const tick = world.state.tick;
  const applied = before - s.hp;
  const dx = from ? s.x - from.x : 0;
  const dy = from ? s.y - from.y : 0;
  const angle = dx !== 0 || dy !== 0 ? Math.atan2(dy, dx) : s.facing;
  const blast = isExplosiveDeath(cause);
  const infantry = !isVehicleRole(s.roleId);
  if (raw > 0) s.hurtTick = tick; // (PHASE16) regeneration waits ([D133])
  if (applied > 0 || (raw > 0 && through < 0.3)) {
    emit(world, {
      kind: 'damaged',
      tick,
      target: s.id,
      amount: applied,
      ...(infantry && applied > 0 && through >= 0.3 && cause !== 'fire'
        ? { wound: { x: s.x, y: s.y, angle, force: amount, blast } }
        : {}),
      ...(cause === 'fire' ? { burn: true as const } : {}),
      ...(by ? { by } : {}),
      // (PHASE12-b) Armor ate most of it: the renderer shows a ricochet.
      ...(through < 0.3 ? { armored: true as const } : {}),
      ...(critical ? { critical: true as const } : {}),
    });
  }
  if (s.hp <= 0) {
    s.alive = false;
    s.deathTick = tick;
    s.deathCause = cause;
    s.deathDirection = angle;
    if (critical) s.deathCritical = true;
    if (infantry && blast) {
      const overkill = amount / Math.max(1, before);
      const away = from ? Math.hypot(dx, dy) : Infinity;
      const directShell = directBlast && cause === 'shell';
      const fragmented =
        directShell ||
        away <= BLAST_CASUALTY.directReach ||
        (overkill >= BLAST_CASUALTY.fragmentedRatio && amount >= BLAST_CASUALTY.fragmentedDamage);
      const mangled =
        away <= BLAST_CASUALTY.nearReach ||
        (overkill >= BLAST_CASUALTY.mangledRatio && amount >= BLAST_CASUALTY.mangledDamage);
      s.blastRemains = {
        tick,
        direction: angle,
        severity: fragmented ? 3 : mangled ? 2 : 1,
        force: amount * (directShell ? BLAST_CASUALTY.directShellLaunchScale : 1),
        havoc: directShell ? 1 : havoc(amount, overkill, away),
      };
    }
    emit(world, { kind: 'soldierDied', tick, id: s.id, cause, ...(by ? { by } : {}) });
    // (PHASE17) Killing every enemy soldier also wins ([D139]).
    const st = world.state;
    if (s.team === 'enemy' && world.map.winByKillAll && !st.missionComplete) {
      if (!st.soldiers.some((o) => o.team === 'enemy' && o.alive)) {
        st.missionComplete = { tick, ...(by ? { by } : {}) };
      }
    }
    // ([D272]) The last of a squad that has to die may have been the last objective.
    if (s.team === 'enemy' && !st.missionComplete) {
      const hunted = (world.map.squads ?? []).some((q) => q.objective && q.id === s.spawnPointId);
      // (Killed by a squad of ours: `stepRetreat` finds who gets the credit, [D296].)
      const ally = st.soldiers.some((o) => o.id === by && o.viewRole === 'ally');
      if (hunted && !ally && allObjectivesDone(world))
        st.missionComplete = { tick, ...(by ? { by } : {}) };
    }
  }
}

/** How badly a blast tears a body up, 0 to 1. Only for show. */
function havoc(amount: number, overkill: number, away: number): number {
  const { overkill: over, near, big, bigDamage } = BLAST_CASUALTY.havoc;
  const share = (v: number): number => Math.max(0, Math.min(1, v));
  const total =
    over * share((overkill - 1) / (BLAST_CASUALTY.fragmentedRatio - 1)) +
    near * share(1 - away / BLAST_CASUALTY.nearReach) +
    big * share(amount / bigDamage);
  return Math.round(share(total) * 100) / 100;
}

/**
 * Scatters ordinary infantry corpses caught in a blast (and counts the ones it just killed): true
 * if any, so the blast leaves a crater. Run after the blast's damage (`blastSoldiers`, [D193]).
 */
export function scatterCorpses(
  world: World,
  center: Vec2,
  radius: number,
  /** The blast's damage: how hard it throws what it scatters. */
  amount: number,
): boolean {
  const { tick, soldiers } = world.state;
  const offset = world.tuning.soldier.spriteRadius * CORPSE_OFFSET_RADII;
  const radiusSq = radius * radius;
  const corpseReachSq = (radius + offset) ** 2;
  let scattered = false;
  for (const soldier of soldiers) {
    if (soldier.alive) continue;
    if (soldier.blastRemains?.tick === tick) {
      scattered = true;
      continue;
    }
    if (
      soldier.deathTick === null ||
      isVehicleRole(soldier.roleId) ||
      (soldier.blastRemains && soldier.blastRemains.tick !== tick) ||
      distanceSq(soldier, center) > corpseReachSq
    )
      continue;

    // Test the fallen figure where it is drawn, offset from the original standing position.
    const direction = soldier.deathDirection ?? soldier.facing;
    const dx = soldier.x + Math.cos(direction) * offset - center.x;
    const dy = soldier.y + Math.sin(direction) * offset - center.y;
    if (dx * dx + dy * dy > radiusSq) continue;
    soldier.blastRemains ??= {
      tick,
      severity: amount >= BLAST_CASUALTY.fragmentedDamage ? 3 : 2,
      force: amount,
      havoc: havoc(amount, 1 + amount / 100, Math.hypot(dx, dy)),
      direction: dx !== 0 || dy !== 0 ? Math.atan2(dy, dx) : direction,
    };
    scattered = true;
  }
  return scattered;
}

export function damageTurret(world: World, index: number, amount: number, by: string): void {
  const t = world.state.turrets[index]!;
  if (t.mode === 'destroyed') return;
  t.hp = Math.max(0, t.hp - amount);
  emit(world, { kind: 'damaged', tick: world.state.tick, target: t.id, amount, by });
  if (t.hp === 0) {
    t.mode = 'destroyed';
    t.targetId = null;
    emit(world, { kind: 'hazardDestroyed', tick: world.state.tick, id: t.id, by });
  }
}

/** A destroyed vehicle stops where it is and becomes a wreck (blocks movement). */
export function damageVehicle(world: World, index: number, amount: number, by: string): void {
  const v = world.state.vehicles[index]!;
  if (v.state === 'wreck') return;
  v.hp = Math.max(0, v.hp - amount);
  emit(world, { kind: 'damaged', tick: world.state.tick, target: v.id, amount, by });
  if (v.hp === 0) {
    v.state = 'wreck';
    emit(world, { kind: 'hazardDestroyed', tick: world.state.tick, id: v.id, by });
  }
}

/** `kind`: the damage kind, for a bunker's armor. */
export function damageObjective(
  world: World,
  index: number,
  hit: number,
  by: string,
  kind: string,
): void {
  const st = world.state;
  const o = st.objectives[index]!;
  if (o.destroyed) return;
  const armor = world.map.objectives![index]!.armor;
  const amount = armor ? hit * throughArmor(armor, pierceOf(world.tuning, kind)) : hit;
  o.hp = Math.max(0, o.hp - amount);
  if (world.map.objectives?.[index]?.regen) o.hitAt = st.tick;
  emit(world, { kind: 'damaged', tick: st.tick, target: o.id, amount, by });
  if (o.hp > 0) return;
  o.destroyed = true;
  emit(world, { kind: 'objectiveDestroyed', tick: st.tick, id: o.id, by });
  if (!st.missionComplete && allObjectivesDone(world)) {
    st.missionComplete = { tick: st.tick, by };
  }
}

/** Shooting a destructible bridge's charge; at 0 HP the bridge collapses. */
export function damageCharge(world: World, index: number, amount: number, by: string): void {
  const b = world.state.bridges[index]!;
  if (b.state === 'destroyed' || b.chargeHp <= 0) return;
  b.chargeHp = Math.max(0, b.chargeHp - amount);
  emit(world, { kind: 'damaged', tick: world.state.tick, target: b.id, amount, by });
  if (b.chargeHp === 0) collapseBridge(world, index, by);
}

/** The bridge becomes impassable for good. Anyone on it dies (or, if HP-floored, is pushed off). */
export function collapseBridge(world: World, index: number, by: string): void {
  const def = world.map.bridges![index]!;
  const b = world.state.bridges[index]!;
  if (b.state === 'destroyed') return;
  b.state = 'destroyed';
  b.chargeHp = 0;
  emit(world, { kind: 'hazardDestroyed', tick: world.state.tick, id: b.id, by });
  emit(world, { kind: 'bridgeChanged', tick: world.state.tick, id: b.id, state: b.state });
  for (const i of soldiersOnBridge(world, def)) {
    const s = world.state.soldiers[i]!;
    damageSoldier(world, s, world.tuning.bridge.collapseDamage, b.id, 'bridgeCollapse');
  }
  pushSoldiersOffBridge(world, def);
}

/**
 * Blast: hurts soldiers within the radius, damages hazards/objectives (if enabled) and sets off
 * nearby mines after a short chain fuse. `by` is credited for hazard/objective damage (e.g. the
 * soldier who shot the mine); soldier deaths are credited to the mine itself.
 */
export function detonateMine(world: World, index: number, by: string): void {
  const { map, state: st, tuning } = world;
  const mt = tuning.mine;
  const m = st.mines[index]!;
  if (m.state === 'detonated') return;
  m.state = 'detonated';
  m.fuseTicks = 0;
  const def = map.mines![index]!;
  const c = def.position;
  if (def.smoke) addSmoke(world, m.id, c, mt.blastRadius);
  const blast: Extract<BlastEvent, { kind: 'mineDetonated' }> = {
    kind: 'mineDetonated',
    tick: st.tick,
    id: m.id,
    x: c.x,
    y: c.y,
    radius: mt.blastRadius,
    by,
  };
  emit(world, blast);

  // (2026-12, [D193]) Falls off to the edge; cover in the way absorbs some, walls all of it.
  blastSoldiers(
    world,
    c,
    mt.blastRadius,
    mt.blastDamage,
    m.id,
    (s, amount) => damageSoldier(world, s, amount, m.id, 'mine', c),
    tuning.blast.mineEdgeShare,
  );
  if (scatterCorpses(world, c, mt.blastRadius, mt.blastDamage)) blast.crater = true;

  if (mt.damagesHazards) {
    const within = (p: { x: number; y: number }, extra: number) =>
      distanceSq(p, c) <= (mt.blastRadius + extra) ** 2;
    (map.turrets ?? []).forEach((def, i) => {
      if (within(def.position, tuning.turret.radius)) damageTurret(world, i, mt.hazardDamage, by);
    });
    const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
    st.vehicles.forEach((v, i) => {
      if (circleOverlapsRect(c, mt.blastRadius, vehicleRect(v, lanes[v.lane]!))) {
        damageVehicle(world, i, mt.hazardDamage, by);
      }
    });
    (map.objectives ?? []).forEach((def, i) => {
      if (within(def.position, objectiveRadius(def, tuning))) {
        damageObjective(world, i, mt.hazardDamage, by, 'mine');
      }
    });
    (map.bridges ?? []).forEach((def, i) => {
      if (def.charge && within(def.charge, tuning.bridge.chargeRadius)) {
        damageCharge(world, i, mt.hazardDamage, by);
      }
    });
  }

  blastFire(world, 'mine', `${m.id}@${st.tick}`, c, mt.blastRadius, by);

  const r2 = mt.blastRadius * mt.blastRadius;
  const chain = secondsToTicks(mt.chainFuseSeconds);
  (map.mines ?? []).forEach((def, i) => {
    if (i !== index && distanceSq(def.position, c) <= r2) armMine(st.mines[i]!, chain);
  });
}

/**
 * Turrets, traffic, objectives, bridge charges and mines within `radius` of a grenade's or an oil
 * drum's blast.
 */
export function damageHazards(
  world: World,
  c: Vec2,
  radius: number,
  amount: number,
  by: string,
  kind = 'grenade',
): void {
  const { map, state: st, tuning } = world;
  const within = (p: Vec2, extra: number) => distanceSq(p, c) <= (radius + extra) ** 2;
  (map.turrets ?? []).forEach((def, i) => {
    if (within(def.position, tuning.turret.radius)) damageTurret(world, i, amount, by);
  });
  const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
  st.vehicles.forEach((v, i) => {
    if (circleOverlapsRect(c, radius, vehicleRect(v, lanes[v.lane]!))) {
      damageVehicle(world, i, amount, by);
    }
  });
  (map.objectives ?? []).forEach((def, i) => {
    if (within(def.position, objectiveRadius(def, tuning))) {
      damageObjective(world, i, amount, by, kind);
    }
  });
  (map.bridges ?? []).forEach((def, i) => {
    if (def.charge && within(def.charge, tuning.bridge.chargeRadius)) {
      damageCharge(world, i, amount, by);
    }
  });
  (map.mines ?? []).forEach((def, i) => {
    if (within(def.position, tuning.mine.radius)) detonateMine(world, i, by);
  });
}

/**
 * (PHASE16) Slight regeneration ([D133]): soldiers (not vehicles; enemies too with
 * `regen.enemies`, [D138]) unhurt for
 * `soldier.regen.delaySeconds` get `perSecond` HP back, up to max.
 */
export function stepRegen(world: World): void {
  const r = world.tuning.soldier.regen;
  if (!(r.perSecond > 0)) return;
  const tick = world.state.tick;
  const wait = secondsToTicks(r.delaySeconds);
  // (PHASE24, [D185], [D191]) Medics: faster, sooner regen around them, themselves included.
  const md = world.tuning.medic;
  const medics = world.state.soldiers.filter((s) => hasGear(s.roleId, 'medkit') && isEligible(s));
  const aura2 = md.auraRadius * md.auraRadius;
  for (const s of world.state.soldiers) {
    if (!isEligible(s) || s.drive || (s.team === 'enemy' && !r.enemies)) continue;
    const healed =
      medics.length > 0 && medics.some((m) => m.team === s.team && distanceSq(m, s) <= aura2);
    const delay = healed ? Math.round(wait * md.delayMultiplier) : wait;
    if (s.hurtTick !== undefined && tick - s.hurtTick < delay) continue;
    const rate = healed
      ? r.perSecond * md.regenMultiplier
      : hasGear(s.roleId, 'medkit')
        ? r.perSecond * md.ownRegenMultiplier
        : r.perSecond;
    const max = fullHp(world.tuning, s);
    if (s.hp < max) {
      s.hp = Math.min(max, s.hp + rate / 60);
      if (healed) s.healTick = tick;
    }
  }
}

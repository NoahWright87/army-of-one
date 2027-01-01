import { freeRole } from '../content/roles';
import { startsReady, timerSeconds } from '../content/spawn-timers';
import type { Tuning } from '../content/tuning';
import type {
  CaptureTruth,
  LaneTruth,
  LossTruth,
  RoleId,
  SoldierRecord,
  SpawnOption,
} from '../contracts/mission';
import {
  planArrival,
  timerUp,
  type ArrivalPlan,
  type ArrivalTimers,
  type Arrived,
} from './arrivals';
import { pointLostAfter } from './losses';
import { oursTicks } from './captures';
import { compareIds } from '../sim/core/ids';
import { secondsToTicks, type Tick } from '../sim/core/time';
import type { MapDef, SpawnPointDef } from '../sim/world/map';

export interface SpawnRules {
  /** Gap between successive new soldiers at the same spawn point. */
  spawnIntervalTicks: Tick;
  /** Lead-in before control. */
  leadInTicks: Tick;
  /** Minimum share of max HP to offer a resume; 0 = any. */
  minResumeHp?: number;
  /** Each class's timer at each spawn point; absent: none. */
  timers?: Tuning['spawnTimers'];
}

/** The spawn rules a mission is played with, from `tuning.spawn`. */
export function spawnRules(tuning: Pick<Tuning, 'spawn' | 'spawnTimers'>): SpawnRules {
  return {
    spawnIntervalTicks: secondsToTicks(tuning.spawn.intervalSeconds),
    leadInTicks: secondsToTicks(tuning.spawn.leadInSeconds),
    minResumeHp: tuning.spawn.minResumeHp,
    timers: tuning.spawnTimers,
  };
}

/**
 * Tick a spawn point opens in the current truth: 0 for initial points, the capture tick
 * for capture points held as ours in `captures`, null if it isn't open.
 */
export function spawnPointOpenTick(
  map: MapDef,
  spawnPointId: string,
  captures: readonly CaptureTruth[] = [],
): Tick | null {
  const p = map.spawnPoints.find((sp) => sp.id === spawnPointId);
  if (!p) return null;
  if (p.kind === 'initial') return 0;
  return p.capturePointId !== undefined
    ? (oursTicks(captures).get(p.capturePointId) ?? null)
    : null;
}

/** When reinforcements can start coming: a little after it opens, if they have to get here first. */
function stagedOpen(map: MapDef, p: SpawnPointDef, openTick: Tick, rules: SpawnRules): Tick {
  const capture = map.capturePoints?.find((cp) => cp.id === p.capturePointId);
  // These reinforcements start their approach once the gate opens or the AA is down.
  const staged = p.kind === 'capture' && (p.transport || capture?.antiAirTurrets);
  return openTick + (staged ? rules.leadInTicks : 0);
}

function timersAt(map: MapDef, p: SpawnPointDef, rules: SpawnRules): ArrivalTimers | undefined {
  const tuning = rules.timers;
  return (
    tuning && {
      ticks: (r) => secondsToTicks(timerSeconds(r, tuning, map, p)),
      startReady: startsReady(map, p),
    }
  );
}

/**
 * Whether `roleId` could join at exactly `tick` (a teammate coming along): only its class's timer
 * counts, not the gaps between arrivals.
 */
export function canJoinAt(
  map: MapDef,
  spawnPointId: string,
  soldiers: readonly Arrived[],
  rules: SpawnRules,
  roleId: RoleId,
  tick: Tick,
  captures: readonly CaptureTruth[],
): boolean {
  const p = map.spawnPoints.find((sp) => sp.id === spawnPointId);
  const openTick = spawnPointOpenTick(map, spawnPointId, captures);
  if (!p || openTick === null) return false;
  const open = stagedOpen(map, p, openTick, rules);
  return timerUp(p, open, soldiers, roleId, timersAt(map, p, rules), tick);
}

/**
 * When `roleId` would next arrive at an open spawn point, or null if it can't: it doesn't come
 * that way, or the point is lost again before its timer is up. `notBefore`: when joining a battle
 * that's already under way.
 */
export function planAt(
  map: MapDef,
  p: SpawnPointDef,
  openTick: Tick,
  soldiers: readonly Arrived[],
  rules: SpawnRules,
  roleId: RoleId | undefined,
  losses?: LossTruth,
  notBefore?: Tick,
): ArrivalPlan | null {
  const plan = planArrival(
    p,
    stagedOpen(map, p, openTick, rules),
    soldiers,
    rules.spawnIntervalTicks,
    roleId,
    timersAt(map, p, rules),
    notBefore,
  );
  if (!plan) return null;
  // A forward point lost to enemy soldiers closes from that tick on.
  if (p.kind === 'capture' && p.capturePointId !== undefined) {
    const lost = pointLostAfter(losses, p.capturePointId, openTick);
    if (lost !== null && plan.entryTick >= lost) return null;
  }
  return plan;
}

/**
 * Every respawn choice currently available. New soldiers: one option per open spawn point, at
 * its earliest entry, which is the free class's (the others: `optionForRole`); capture points that are ours in the capture truth
 * open at their capture tick. Resumes: every lane ending in O. Interrupted
 * and unresolved lanes are not offered.
 */
export function deriveSpawnOptions(
  map: MapDef,
  soldiers: readonly SoldierRecord[],
  lanes: readonly LaneTruth[],
  rules: SpawnRules,
  captures: readonly CaptureTruth[] = [],
  losses?: LossTruth,
): SpawnOption[] {
  const options: SpawnOption[] = [];
  for (const p of map.spawnPoints) {
    const openTick = spawnPointOpenTick(map, p.id, captures);
    if (openTick === null) continue;
    const plan = planAt(map, p, openTick, soldiers, rules, freeRole(map.roles), losses);
    if (!plan) continue;
    options.push({
      kind: 'new',
      spawnPointId: p.id,
      entryTick: plan.entryTick,
      // Hand-built points without arrival settings: everyone on the one spot, as before.
      ...(p.arrival || p.transport ? { arrival: plan.arrival } : {}),
    });
  }

  // Too hurt to be worth resuming: not offered.
  const minHp = rules.minResumeHp ?? 0;
  const resumable = lanes
    .filter((l) => l.end.kind === 'open' && (l.end.hp === undefined || l.end.hp >= minHp))
    .sort((a, b) => compareIds(a.soldierId, b.soldierId));
  for (const l of resumable) {
    if (l.end.kind !== 'open') continue;
    options.push({
      kind: 'resume',
      soldierId: l.soldierId,
      resumeTick: l.end.tick,
      leadInFromTick: Math.max(l.recordedFrom, l.end.tick - rules.leadInTicks),
    });
  }
  return options;
}

/** Tick at which a deployment's lead-in countdown starts (may be negative: a pre-battle hold). */
export function leadInStart(option: SpawnOption, rules: SpawnRules): Tick {
  const controlTick = option.kind === 'resume' ? option.resumeTick : option.entryTick;
  return controlTick - rules.leadInTicks;
}

/**
 * A new soldier's option as `roleId`: when they'd be in control, once their class's timer there
 * is up, and their arrival ticket; or null if that role can't arrive at this spawn point.
 */
export function optionForRole(
  map: MapDef,
  option: Extract<SpawnOption, { kind: 'new' }>,
  soldiers: readonly Arrived[],
  rules: SpawnRules,
  roleId: RoleId | undefined,
  captures: readonly CaptureTruth[] = [],
  losses?: LossTruth,
  notBefore?: Tick,
): Extract<SpawnOption, { kind: 'new' }> | null {
  const p = map.spawnPoints.find((sp) => sp.id === option.spawnPointId);
  const openTick = spawnPointOpenTick(map, option.spawnPointId, captures);
  if (!p || openTick === null) return option;
  const plan = planAt(map, p, openTick, soldiers, rules, roleId, losses, notBefore);
  if (!plan) return null;
  return {
    ...option,
    entryTick: plan.entryTick,
    ...(p.arrival || p.transport ? { arrival: plan.arrival } : {}),
  };
}

/** How a class stands at a spawn option: here now, later, or not at all. */
export interface RoleTimer {
  roleId: RoleId;
  /** Its own arrival; null: it can't come here. */
  option: Extract<SpawnOption, { kind: 'new' }> | null;
  /** Its timer doesn't hold it back: it comes at the point's earliest entry, or right behind. */
  ready: boolean;
  /** Ticks after the point's earliest entry. 0 when ready. */
  waitTicks: Tick;
  /** Its whole timer here, in ticks. */
  timerTicks: Tick;
}

export function roleTimer(
  map: MapDef,
  option: Extract<SpawnOption, { kind: 'new' }>,
  soldiers: readonly Arrived[],
  rules: SpawnRules,
  roleId: RoleId,
  captures: readonly CaptureTruth[] = [],
  losses?: LossTruth,
): RoleTimer {
  const sp = map.spawnPoints.find((p) => p.id === option.spawnPointId);
  const at = (r: SpawnRules) => optionForRole(map, option, soldiers, r, roleId, captures, losses);
  const own = at(rules);
  const timerTicks = rules.timers ? secondsToTicks(timerSeconds(roleId, rules.timers, map, sp)) : 0;
  const { timers: _, ...noTimers } = rules;
  // A vehicle waits for a gap in the traffic even when it's ready: that isn't its timer.
  const ready =
    own !== null &&
    (own.entryTick <= option.entryTick || at(noTimers)?.entryTick === own.entryTick);
  return {
    roleId,
    option: own,
    ready,
    waitTicks: own && !ready ? own.entryTick - option.entryTick : 0,
    timerTicks,
  };
}

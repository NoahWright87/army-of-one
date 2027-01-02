import type { Tuning } from '../content/tuning';
import type {
  CaptureTruth,
  LaneTruth,
  LossTruth,
  RoleId,
  SoldierRecord,
  SpawnOption,
} from '../contracts/mission';
import { planArrival } from './arrivals';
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
}

/** The spawn rules a mission is played with, from `tuning.spawn`. */
export function spawnRules(tuning: Pick<Tuning, 'spawn'>): SpawnRules {
  return {
    spawnIntervalTicks: secondsToTicks(tuning.spawn.intervalSeconds),
    leadInTicks: secondsToTicks(tuning.spawn.leadInSeconds),
    minResumeHp: tuning.spawn.minResumeHp,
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

/**
 * Next entry slot at a spawn point: the Nth soldier there enters at openTick + (N-1) ×
 * interval. Only soldiers who entered at or after the current open tick count (a capture that
 * moved later leaves earlier soldiers there never spawning), and a slot is never closer than one
 * interval after the latest of them, so entries never collide.
 */
export function nextEntryTick(
  openTick: Tick,
  spawnPointId: string,
  soldiers: readonly Pick<SoldierRecord, 'spawnPointId' | 'spawnTick'>[],
  rules: SpawnRules,
): Tick {
  let n = 0;
  let last = -Infinity;
  for (const s of soldiers) {
    if (s.spawnPointId !== spawnPointId || s.spawnTick < openTick) continue;
    n++;
    last = Math.max(last, s.spawnTick);
  }
  return Math.max(openTick + n * rules.spawnIntervalTicks, last + rules.spawnIntervalTicks);
}

/** A forward point lost to enemy soldiers closes from that tick on. */
function lostBefore(p: SpawnPointDef, losses: LossTruth | undefined, open: Tick, entry: Tick) {
  if (p.kind !== 'capture' || p.capturePointId === undefined) return false;
  const lost = pointLostAfter(losses, p.capturePointId, open);
  return lost !== null && entry >= lost;
}

/**
 * Every respawn choice currently available. New soldiers: one option per open spawn point, at
 * that point's next free entry slot; capture points that are ours in the capture truth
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
    const capture = map.capturePoints?.find((cp) => cp.id === p.capturePointId);
    // These reinforcements start their approach once the gate opens or the AA is down.
    const stagingTicks =
      p.kind === 'capture' && (p.transport || capture?.antiAirTurrets) ? rules.leadInTicks : 0;
    // The next infantry arrival; a role's own plan comes from `planArrival`.
    const plan = planArrival(p, openTick + stagingTicks, soldiers, rules.spawnIntervalTicks);
    if (!plan) continue;
    const entryTick = plan.entryTick;
    if (lostBefore(p, losses, openTick, entryTick)) continue;
    options.push({
      kind: 'new',
      spawnPointId: p.id,
      entryTick,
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
 * A new soldier's option as `roleId`: when they'd be in control and
 * their arrival ticket, or null if that role can't arrive at this spawn point.
 */
export function optionForRole(
  map: MapDef,
  option: Extract<SpawnOption, { kind: 'new' }>,
  soldiers: readonly SoldierRecord[],
  rules: SpawnRules,
  roleId: RoleId | undefined,
  captures: readonly CaptureTruth[] = [],
  losses?: LossTruth,
): Extract<SpawnOption, { kind: 'new' }> | null {
  const p = map.spawnPoints.find((sp) => sp.id === option.spawnPointId);
  const openTick = spawnPointOpenTick(map, option.spawnPointId, captures);
  if (!p || openTick === null) return option;
  const capture = map.capturePoints?.find((cp) => cp.id === p.capturePointId);
  const stagingTicks =
    p.kind === 'capture' && (p.transport || capture?.antiAirTurrets) ? rules.leadInTicks : 0;
  const plan = planArrival(p, openTick + stagingTicks, soldiers, rules.spawnIntervalTicks, roleId);
  if (!plan || lostBefore(p, losses, openTick, plan.entryTick)) return null;
  return {
    ...option,
    entryTick: plan.entryTick,
    ...(p.arrival || p.transport ? { arrival: plan.arrival } : {}),
  };
}

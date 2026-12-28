/**
 * ([D299]) How the autopilot plays as a team: which echo to carry on with (the later the better,
 * unless it's too hurt for the danger around it), and which friends are about to die where, so the
 * next life can go and prevent it, as a player who has just watched it happen would.
 */
import { CAMPAIGN_AUTOPILOT as defaults, type AutopilotTuning } from '../content/tuning';
import type { LaneTruth, SoldierId, SpawnOption } from '../contracts/mission';
import { secondsToTicks, TICKS_PER_SECOND, type Tick } from '../sim/core/time';
import { distance, type Vec2 } from '../sim/core/vec';
import type { Tape } from '../sim/tape/tape';
import type { WorldView } from '../sim/view';

export type ResumeOption = Extract<SpawnOption, { kind: 'resume' }>;

/** A friend who dies in the current truth: when, where, and where the killer was. */
export interface Casualty {
  id: SoldierId;
  tick: Tick;
  at: Vec2;
  killer: Vec2 | null;
}

/** Echoes that stepped out together, unnoticed, to wait for more friends. */
export interface Muster {
  tick: Tick;
  at: Vec2;
  ids: SoldierId[];
}

export function casualtiesOf(tape: Tape, lanes: readonly LaneTruth[]): Casualty[] {
  const out: Casualty[] = [];
  for (const { soldierId: id, end } of lanes) {
    if (end.kind !== 'death') continue;
    const view = tape.viewAt(end.tick + 1, end.tick - 3) ?? tape.viewAt(end.tick, end.tick - 3);
    const body = view?.soldiers.find((s) => s.id === id);
    if (!view || !body) continue;
    const by = view.events.find((e) => e.kind === 'soldierDied' && e.id === id);
    const killerId = by?.kind === 'soldierDied' ? by.by : undefined;
    const killer =
      view.soldiers.find((s) => s.id === killerId) ?? view.turrets.find((t) => t.id === killerId);
    out.push({
      id,
      tick: end.tick,
      at: { x: body.x, y: body.y },
      killer: killer ? { x: killer.x, y: killer.y } : null,
    });
  }
  return out.sort((a, b) => a.tick - b.tick || (a.id < b.id ? -1 : 1));
}

/** Could someone at `from` at `tick` still get to where this friend dies in time to help? */
export function canSave(
  casualty: Casualty,
  from: Vec2,
  tick: Tick,
  /** World units a second. */
  speed: number,
  limits: AutopilotTuning = defaults,
): boolean {
  const seconds = (casualty.tick - tick) / TICKS_PER_SECOND;
  if (seconds < 1 || seconds > limits.rescueSeconds) return false;
  return (
    distance(from, casualty.at) <= limits.rescueReach + speed * limits.rescueSpeedShare * seconds
  );
}

/** Nothing near `soldier` could hurt it right now. */
export function clearOfDanger(view: WorldView, soldier: Vec2, limits = defaults): boolean {
  return (
    !view.soldiers.some(
      (other) =>
        other.alive &&
        other.role === 'enemy' &&
        distance(other, soldier) <= limits.safeEnemyDistance,
    ) &&
    !view.turrets.some(
      (turret) => turret.state !== 'destroyed' && distance(turret, soldier) <= turret.range,
    ) &&
    !view.mines.some(
      (mine) =>
        !mine.hidden && mine.state !== 'detonated' && distance(mine, soldier) <= mine.triggerRadius,
    ) &&
    !view.bullets?.some(
      (bullet) => bullet.hostile && distance(bullet, soldier) <= limits.safeProjectileDistance,
    ) &&
    !view.rockets?.some(
      (rocket) => rocket.hostile && distance(rocket, soldier) <= limits.safeProjectileDistance,
    ) &&
    !view.grenades?.some((grenade) => distance(grenade, soldier) <= limits.safeProjectileDistance)
  );
}

/**
 * Is it healthy enough (`hp`, a share of its maximum) for the danger around it in `view`? Nearly
 * dead: only when nothing threatens it. `view.events` holds the last moments (hits, near misses).
 */
export function fitToResume(
  view: WorldView,
  soldierId: SoldierId,
  hp: number,
  limits = defaults,
): boolean {
  const soldier = view.soldiers.find((s) => s.id === soldierId && s.alive);
  if (!soldier) return false;
  const shotAt = view.events.some(
    (e) => (e.kind === 'damaged' || e.kind === 'nearMiss') && e.target === soldierId,
  );
  if (hp <= limits.resumeLowHp) return !shotAt && clearOfDanger(view, soldier, limits);
  const near = view.soldiers.filter(
    (s) => s.alive && s.id !== soldierId && distance(s, soldier) <= limits.safeEnemyDistance,
  );
  const foes =
    near.filter((s) => s.role === 'enemy').length +
    view.turrets.filter((t) => t.state !== 'destroyed' && distance(t, soldier) <= t.range).length;
  const friends = near.filter((s) => s.role === 'echo' || s.role === 'live').length;
  const danger = Math.max(0, foes - friends * limits.resumeAllySupport) + (shotAt ? 1 : 0);
  return hp >= Math.min(limits.resumeHpCap, limits.resumeLowHp + danger * limits.resumeHpPerThreat);
}

/** `fitToResume` at the moment its recording ends. */
export function fitAtEnd(
  tape: Tape,
  soldierId: SoldierId,
  tick: Tick,
  hp: number,
  limits = defaults,
): boolean {
  const view = tape.viewAt(tick, tick - secondsToTicks(limits.safeDamageLookbackSeconds));
  return !!view && fitToResume(view, soldierId, hp, limits);
}

/**
 * The echo to carry on with: the later the better, with a head start for one that can still save a
 * friend, and a small one for good health.
 */
export function bestResume(
  options: readonly SpawnOption[],
  lanes: readonly LaneTruth[],
  allowed: (option: ResumeOption, hp: number) => boolean,
  saves: (option: ResumeOption) => boolean = () => false,
  limits = defaults,
): ResumeOption | undefined {
  let best: ResumeOption | undefined;
  let bestScore = -Infinity;
  for (const option of options) {
    if (option.kind !== 'resume') continue;
    const end = lanes.find((lane) => lane.soldierId === option.soldierId)?.end;
    if (end?.kind !== 'open') continue;
    const hp = end.hp ?? 0;
    if (!allowed(option, hp)) continue;
    const score =
      option.resumeTick / TICKS_PER_SECOND +
      hp * limits.resumeHealthSeconds +
      (saves(option) ? limits.resumeRescueSeconds : 0);
    if (score > bestScore) {
      best = option;
      bestScore = score;
    }
  }
  return best;
}

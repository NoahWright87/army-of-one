import { DEFAULT_ROLE } from '../content/roles';
import { str } from '../content/strings';
import { CAMPAIGN_AUTOPILOT as limits } from '../content/tuning';
import type { LaneTruth, RoleId, SoldierId, SpawnOption } from '../contracts/mission';
import { createWaypointDriver, findCoverSpot } from '../sim/ai/brain';
import { hash01 } from '../sim/core/hash';
import { secondsToTicks } from '../sim/core/time';
import { distance, type Vec2 } from '../sim/core/vec';
import { CAPTURE_FULL } from '../sim/entities/capture-point';
import { IDLE_INPUT, isOurEligible, soldierMaxHp } from '../sim/entities/soldier';
import type { Tape } from '../sim/tape/tape';
import type { WorldView } from '../sim/view';
import type { MapDef } from '../sim/world/map';
import { findPath, isSegmentWalkable } from '../sim/world/nav';
import type { GameController } from './game';
import type { LiveRun } from './live-run';

// General-purpose infantry first. Keep specialized roles in the purchase roster for later.
export const AUTOPILOT_ROLES: readonly RoleId[] = [
  'gunner',
  'rifleman',
  'grenadier',
  'smg',
  'sniper',
  'shotgun',
  'bazooka',
  'tank',
  'truck',
  'scout',
  'medic',
  'engineer',
  'shield',
  'mortar',
  'sidecar',
];

export function healthyResume(
  options: readonly SpawnOption[],
  lanes: readonly LaneTruth[],
  newestFirst: readonly SoldierId[],
  stalled: ReadonlySet<SoldierId>,
  safe: (option: Extract<SpawnOption, { kind: 'resume' }>) => boolean = () => false,
): SpawnOption | undefined {
  for (const id of newestFirst) {
    if (stalled.has(id)) continue;
    const end = lanes.find((lane) => lane.soldierId === id)?.end;
    const option = options.find((o) => o.kind === 'resume' && o.soldierId === id);
    if (option?.kind !== 'resume' || end?.kind !== 'open') continue;
    if ((end.hp ?? 0) > 0.5 || safe(option)) return option;
  }
}

function clearOfDanger(view: WorldView, soldier: Vec2): boolean {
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

export function safeResume(tape: Tape, soldierId: SoldierId, tick: number): boolean {
  const view = tape.viewAt(tick, tick - secondsToTicks(limits.safeDamageLookbackSeconds));
  const soldier = view?.soldiers.find((s) => s.id === soldierId && s.alive);
  return (
    !!view &&
    !!soldier &&
    clearOfDanger(view, soldier) &&
    !view.events.some(
      (event) =>
        (event.kind === 'damaged' || event.kind === 'nearMiss') && event.target === soldierId,
    )
  );
}

/** Sample the walkable route at fixed intervals so later lives can meet the earlier recordings. */
function rallyPoints(path: readonly Vec2[]): Vec2[] {
  const points: Vec2[] = [];
  let remaining = limits.rallySpacing;
  for (let i = 1; i < path.length; i++) {
    let from = path[i - 1]!;
    const to = path[i]!;
    let span = distance(from, to);
    while (span >= remaining) {
      const fraction = remaining / span;
      from = { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
      points.push(from);
      span = distance(from, to);
      remaining = limits.rallySpacing;
    }
    remaining -= span;
  }
  const end = path.at(-1);
  if (end && points.length && distance(points.at(-1)!, end) < limits.rallyArrival * 2) points.pop();
  return points;
}

export class CampaignAutopilot {
  private readonly stalled = new Map<SoldierId, number>();
  private deployments = 0;
  private newLives = 0;
  private lastDecision = '';
  stopped = false;

  constructor(
    private readonly map: MapDef,
    private readonly report: (detail: string) => void,
  ) {}

  stop(detail: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.report(this.lastDecision ? `${detail} (${this.lastDecision})` : detail);
  }

  async deploy(controller: GameController): Promise<void> {
    if (this.stopped || controller.flow.kind !== 'respawn' || controller.resolving) return;
    if (this.deployments >= limits.maxDeployments) {
      this.stop(str('campaign.autopilotDeploymentLimit', { count: this.deployments }));
      return;
    }
    const options = controller.options();
    const recentlyStalled = new Set(
      [...this.stalled].filter(([, until]) => this.deployments < until).map(([id]) => id),
    );
    const resume = healthyResume(
      options,
      controller.mission.lanes,
      [...controller.mission.soldiers].sort((a, b) => b.ordinal - a.ordinal).map((s) => s.id),
      recentlyStalled,
      (o) => safeResume(controller.tape, o.soldierId, o.resumeTick),
    );
    const spawns = options
      .filter((o) => o.kind === 'new')
      .sort((a, b) => a.entryTick - b.entryTick);
    // Rotate across open entries if a first approach fails. Use only the latest slot at each.
    const entries = [...new Map(spawns.map((o) => [o.spawnPointId, o] as const)).values()].sort(
      (a, b) => b.entryTick - a.entryTick,
    );
    const wave = Math.floor(this.newLives / limits.livesPerApproach);
    const option = resume ?? (entries.length ? entries[wave % entries.length] : undefined);
    if (!option) {
      this.stop(str('campaign.autopilotNoDeployment'));
      return;
    }
    if (option.kind === 'new') {
      const available = AUTOPILOT_ROLES.filter(
        (role) => controller.affordableRole(option.entryTick, role) === role,
      );
      const roll = hash01(`${this.map.id}:${controller.mission.attemptCount}:role`);
      controller.roleId = available[Math.floor(roll * available.length)] ?? DEFAULT_ROLE;
      this.newLives++;
      this.lastDecision = `${controller.roleId} at ${option.spawnPointId}, tick ${option.entryTick}`;
    } else {
      this.lastDecision = `resume ${option.soldierId} at tick ${option.resumeTick}`;
    }
    this.deployments++;
    await controller.deploy(option);
  }

  attach(run: LiveRun): void {
    const brain = createWaypointDriver();
    let began: number | undefined;
    let lastProgress = 0;
    let closest = Infinity;
    let bestCapture = 0;
    let goal: NonNullable<MapDef['capturePoints']>[number] | undefined;
    let posts: Vec2[] = [];
    let postIndex = 0;
    let pausedAt: number | undefined;
    let fallback: Vec2 | undefined;
    let previousHp = 0;
    let lastWaypoint: Vec2 | undefined;
    let start: Vec2 | undefined;
    const flags = this.map.capturePoints?.filter((point) => point.objective) ?? [];
    run.drive = () => {
      const soldier = run.attempt.liveSoldier();
      if (!soldier?.alive) return IDLE_INPUT;
      const world = run.attempt.world;
      const tick = run.tick;
      if (began === undefined) {
        began = lastProgress = tick;
        start = { x: soldier.x, y: soldier.y };
      }
      let capture = world.state.capturePoints.find((c) => c.id === goal?.id);
      if (!goal || capture?.stage === 'ours') {
        const pending = flags.filter(
          (point) => world.state.capturePoints.find((c) => c.id === point.id)?.stage !== 'ours',
        );
        pending.sort((a, b) => distance(soldier, a.position) - distance(soldier, b.position));
        const wave = Math.floor(Math.max(0, this.newLives - 1) / limits.livesPerApproach);
        goal = pending.length ? pending[wave % pending.length] : undefined;
        capture = world.state.capturePoints.find((c) => c.id === goal?.id);
        const path = goal && findPath(world, soldier, goal.position, { vehicle: !!soldier.drive });
        posts =
          path && !soldier.drive
            ? rallyPoints(path).map((post) => {
                const cover = findCoverSpot(
                  world,
                  { ...soldier, ...post },
                  goal!.position,
                  limits.rallyCoverSearch,
                );
                return cover && isSegmentWalkable(world, post, cover) ? cover : post;
              })
            : [];
        postIndex = 0;
        pausedAt = undefined;
        bestCapture = 0;
      }
      const hp = soldier.hp / soldierMaxHp(world.tuning, soldier.roleId, soldier.team);
      if (fallback && hp >= limits.regroupHp) fallback = undefined;
      if (!fallback && hp < limits.fallbackHp && hp < previousHp) {
        fallback = posts[postIndex - 1] ?? start;
      }
      previousHp = hp;
      const post = posts[postIndex];
      const gunner = soldier.roleId === 'gunner';
      const arrival = gunner ? limits.gunnerRallyArrival : limits.rallyArrival;
      const atPost = !!post && distance(soldier, post) <= arrival;
      if (!fallback && atPost) {
        const company = world.state.soldiers.some(
          (other) =>
            other !== soldier &&
            isOurEligible(other) &&
            distance(other, post) <= limits.formationDistance,
        );
        const holdSeconds = gunner
          ? limits.supportSeconds
          : company
            ? limits.rallyWithCompanySeconds
            : limits.rallySeconds;
        pausedAt ??= tick;
        if (tick - pausedAt >= secondsToTicks(holdSeconds)) {
          postIndex++;
          pausedAt = undefined;
        }
      } else {
        pausedAt = undefined;
      }
      const waypoint = fallback ?? posts[postIndex] ?? goal?.position;
      if (waypoint) {
        if (lastWaypoint !== waypoint) {
          lastWaypoint = waypoint;
          lastProgress = tick;
          closest = Infinity;
        }
        const gap = distance(soldier, waypoint);
        if (gap < closest - limits.progressDistance) {
          closest = gap;
          lastProgress = tick;
        }
        const progress =
          capture && (capture.stage === 'neutral' ? 1 : 0) + capture.progress / CAPTURE_FULL;
        if (progress !== undefined && progress > bestCapture) {
          bestCapture = progress;
          lastProgress = tick;
        }
      }
      if (
        !goal ||
        !waypoint ||
        tick - lastProgress >= secondsToTicks(limits.stalledSeconds) ||
        tick - began >= secondsToTicks(limits.lifeSeconds)
      ) {
        this.stalled.set(run.liveId, this.deployments + limits.stalledResumeCooldown);
        this.lastDecision += `; stepped out at tick ${tick}, objective ${goal?.id ?? 'unavailable'}`;
        if (!goal) this.stop(str('campaign.autopilotNoWaypoint'));
        return null;
      }
      const holding =
        (!fallback && pausedAt !== undefined) ||
        (!!fallback && distance(soldier, fallback) <= limits.rallyArrival);
      const gap = distance(soldier, waypoint);
      const catchingUp = world.state.soldiers.some((other) => {
        if (other === soldier || !isOurEligible(other)) return false;
        const separation = distance(soldier, other);
        return (
          separation > limits.formationDistance &&
          separation <= limits.catchUpDistance &&
          distance(other, waypoint) < gap
        );
      });
      const input = brain(world, soldier, waypoint, {
        ...(holding ? { face: goal.position } : {}),
        fallBack: !!fallback && !holding,
        pace: catchingUp ? 1 : limits.infantryPace,
      });
      return { ...input, aimDistance: input.aimDistance ?? limits.idleAimDistance };
    };
  }
}

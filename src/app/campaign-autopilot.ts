import { gunStats } from '../content/gun-stats';
import { baseRole, freeRole, hasGear, pickerRoster, roleDef, ROLES } from '../content/roles';
import { str } from '../content/strings';
import { CAMPAIGN_AUTOPILOT as defaults, type AutopilotTuning } from '../content/tuning';
import type { LaneTruth, RoleId, SoldierId, SpawnOption } from '../contracts/mission';
import { coveredFrom, createWaypointDriver, findCoverSpot } from '../sim/ai/brain';
import {
  accessRevision,
  accessRoute,
  attackRoute,
  shouldOpenLever,
  type AccessRoute,
} from '../sim/bots/access-route';
import { castRay } from '../sim/combat/shots';
import { gearFor } from '../sim/ai/gear';
import { canArriveAs } from '../sim/world/arrivals';
import { buildRecharge, sandbagFits, sandbagRect } from '../sim/entities/sandbags';
import { gunOf } from '../sim/combat/guns';
import { AutoAimInput } from '../render/input/auto-aim';
import { hash01 } from '../sim/core/hash';
import { secondsToTicks } from '../sim/core/time';
import { distance, type Vec2 } from '../sim/core/vec';
import { CAPTURE_FULL } from '../sim/entities/capture-point';
import { mineHidden } from '../sim/entities/mine';
import {
  IDLE_INPUT,
  isOurEligible,
  soldierMaxHp,
  type SoldierState,
  type SoldierInput,
} from '../sim/entities/soldier';
import type { World } from '../sim/state';
import type { Tape } from '../sim/tape/tape';
import type { WorldView } from '../sim/view';
import type { MapDef } from '../sim/world/map';
import { isSegmentWalkable } from '../sim/world/nav';
import { weatherSight } from '../sim/world/atmosphere';
import type { GameController } from './game';
import type { LiveRun } from './live-run';
import { getSoldier } from '../sim/sim';
import { soldierPerformance, type SoldierPerformance } from '../sim/tape/soldier-performance';
import { balanceAt } from '../timeline/economy';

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
  'molotov',
  'flamethrower',
  'sidecar',
];

export function chooseAutopilotRole(
  seed: string,
  affordable: (role: RoleId) => boolean,
  rows: readonly SoldierPerformance[] = [],
  balance = 0,
  limits = defaults,
  /** (PHASE27) The map's roster: the classes and vehicles as configured. */
  roles: readonly RoleId[] | undefined,
): RoleId {
  const roster = pickerRoster(roles);
  const choices = (roster.length < ROLES.length ? roster : AUTOPILOT_ROLES).filter(affordable);
  const allies = rows.filter((row) => row.team === 'player');
  const impact = (row: SoldierPerformance) =>
    row.damageDone +
    row.kills * limits.roleKillCredit +
    row.interactions * limits.roleInteractionCredit;
  const average = Math.max(
    1,
    allies.reduce((sum, row) => sum + impact(row), 0) / Math.max(1, allies.length),
  );
  const maxCost = Math.max(1, ...choices.map((role) => roleDef(role).cost));
  const weighted = choices.map((role) => {
    const samples = allies.filter((row) => row.role === role);
    const score =
      (samples.reduce((sum, row) => sum + impact(row), 0) + average * limits.rolePriorLives) /
      (samples.length + limits.rolePriorLives);
    const performance = Math.max(
      limits.rolePerformanceFloor,
      Math.min(limits.rolePerformanceCeiling, score / average),
    );
    const exploration = limits.roleExplorationWeight / (1 + samples.length);
    const savings = Math.min(1, balance / (maxCost * limits.roleSavingsCostMultiple));
    const investment = 1 + (savings * roleDef(role).cost) / maxCost;
    return { role, weight: (performance + exploration) * investment };
  });
  let pick = hash01(seed) * weighted.reduce((sum, choice) => sum + choice.weight, 0);
  for (const choice of weighted) {
    pick -= choice.weight;
    if (pick < 0) return choice.role;
  }
  return weighted.at(-1)?.role ?? freeRole(roles);
}

/** ([D211]) No vehicle by parachute, no Tank by boat: don't pick what would become Infantry. */
export function canArriveAt(map: MapDef, spawnPointId: string, role: RoleId): boolean {
  const point = map.spawnPoints.find((p) => p.id === spawnPointId);
  return !point || canArriveAs(point, role);
}

export function autopilotPerformance(controller: GameController): SoldierPerformance[] {
  return soldierPerformance(controller.performanceFrames());
}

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

export function safeResume(
  tape: Tape,
  soldierId: SoldierId,
  tick: number,
  limits = defaults,
): boolean {
  const view = tape.viewAt(tick, tick - secondsToTicks(limits.safeDamageLookbackSeconds));
  const soldier = view?.soldiers.find((s) => s.id === soldierId && s.alive);
  return (
    !!view &&
    !!soldier &&
    clearOfDanger(view, soldier, limits) &&
    !view.events.some(
      (event) =>
        (event.kind === 'damaged' || event.kind === 'nearMiss') && event.target === soldierId,
    )
  );
}

function spawnThreat(
  tape: Tape,
  map: MapDef,
  option: Extract<SpawnOption, { kind: 'new' }>,
  limits = defaults,
): number {
  const view = tape.viewAt(option.entryTick);
  const point = map.spawnPoints.find((s) => s.id === option.spawnPointId);
  if (!view || !point) return 0;
  const nearby = view.soldiers.filter(
    (s) => s.alive && distance(s, point.position) <= limits.safeEnemyDistance,
  );
  const enemies = nearby.filter((s) => s.role === 'enemy').length;
  const support = nearby.filter((s) => s.role === 'echo' || s.role === 'live').length;
  const turrets = view.turrets.filter(
    (s) => s.state !== 'destroyed' && distance(s, point.position) <= s.range,
  ).length;
  return Math.max(0, enemies + turrets - support);
}

/** Sample the walkable route at fixed intervals so later lives can meet the earlier recordings. */
function rallyPoints(path: readonly Vec2[], firstSpacing: number, limits: AutopilotTuning): Vec2[] {
  const points: Vec2[] = [];
  let remaining = firstSpacing;
  for (let i = 1; i < path.length; i++) {
    let from = path[i - 1]!;
    const to = path[i]!;
    let span = distance(from, to);
    while (span >= remaining) {
      const fraction = remaining / span;
      from = { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
      points.push(from);
      span = distance(from, to);
      remaining =
        points.length === 1 && firstSpacing < limits.rallySpacing
          ? limits.rallySpacing - firstSpacing
          : limits.rallySpacing;
    }
    remaining -= span;
  }
  const end = path.at(-1);
  if (end && points.length && distance(points.at(-1)!, end) < limits.rallyArrival * 2) points.pop();
  return points;
}

/** Mines are manually cleared when advancing; the ordinary auto-aim handles all combat targets. */
function shootMine(world: World, soldier: SoldierState, input: SoldierInput): SoldierInput {
  const gun = gunOf(soldier, world.tuning);
  if (!gun || input.sprint) return input;
  const range = gunStats(world.tuning, gun, soldier.roleId).range;
  const visibleRange = Math.min(
    range,
    world.tuning.ai.sightRange * weatherSight(world.map.weather, world.state.tick),
  );
  const candidates = (world.map.mines ?? [])
    .filter((_, i) => !mineHidden(world, i) && world.state.mines[i]?.state !== 'detonated')
    .sort((a, b) => distance(soldier, a.position) - distance(soldier, b.position));
  for (const target of candidates) {
    const gap = distance(soldier, target.position);
    if (gap > visibleRange) break;
    const aim = Math.atan2(target.position.y - soldier.y, target.position.x - soldier.x);
    const hit = castRay(world, soldier, aim, gap, 'player', { ignoreId: soldier.id }).target;
    if (!hit || !('id' in hit) || hit.id !== target.id) continue;
    return {
      ...input,
      aim,
      aimDistance: gap,
      fire: true,
      move: { x: 0, y: 0 },
      ...(baseRole(soldier.roleId) === 'gunner'
        ? { autoStance: false, stance: !soldier.stance }
        : {}),
    };
  }
  return input;
}

function shortRange(s: SoldierState): boolean {
  const weapon = roleDef(s.roleId).weapon;
  return weapon === 'shotgun' || weapon === 'flame';
}

export class CampaignAutopilot {
  private readonly stalled = new Map<SoldierId, number>();
  private deployments = 0;
  private newLives = 0;
  private freshSinceResume = Infinity;
  private waveSpawn?: string;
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
    if (this.stopped || !controller.canAutopilotDeploy) return;
    const limits = controller.tuning.autopilot ?? defaults;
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
      (o) => safeResume(controller.tape, o.soldierId, o.resumeTick, limits),
    );
    const spawns = options
      .filter((o) => o.kind === 'new')
      .sort((a, b) => a.entryTick - b.entryTick);
    // Rotate across open entries if a first approach fails. Use only the latest slot at each.
    const entries = [...new Map(spawns.map((o) => [o.spawnPointId, o] as const)).values()].sort(
      (a, b) => b.entryTick - a.entryTick,
    );
    const wave = Math.floor(this.newLives / limits.livesPerApproach);
    // Use the timeline visible to the player to avoid arriving alone into an overrun entry.
    const ranked = entries.map((entry) => ({
      entry,
      threat: spawnThreat(controller.tape, this.map, entry, limits),
    }));
    const safest = Math.min(...ranked.map((r) => r.threat));
    const choices = ranked.filter((r) => r.threat === safest).map((r) => r.entry);
    const sameApproach =
      this.newLives % limits.livesPerApproach !== 0
        ? ranked.find(
            (r) =>
              r.entry.spawnPointId === this.waveSpawn &&
              r.threat <= safest + limits.approachThreatMargin,
          )?.entry
        : undefined;
    const fresh = sameApproach ?? (choices.length ? choices[wave % choices.length] : undefined);
    const option =
      (this.freshSinceResume >= limits.freshLivesBetweenResumes ? resume : undefined) ??
      fresh ??
      resume;
    if (!option) {
      this.stop(str('campaign.autopilotNoDeployment'));
      return;
    }
    if (option.kind === 'new') {
      controller.roleId = chooseAutopilotRole(
        `${this.map.id}:${controller.mission.attemptCount}:role${controller.autopilotSeat}`,
        (role) =>
          controller.affordableRole(option.entryTick, role) === role &&
          canArriveAt(this.map, option.spawnPointId, role),
        autopilotPerformance(controller),
        balanceAt(controller.ledger(), option.entryTick),
        limits,
        this.map.roles,
      );
      this.newLives++;
      this.freshSinceResume++;
      this.waveSpawn = option.spawnPointId;
      this.lastDecision = `${controller.roleId} at ${option.spawnPointId}, tick ${option.entryTick}`;
    } else {
      this.freshSinceResume = 0;
      this.stalled.set(option.soldierId, this.deployments + limits.stalledResumeCooldown);
      this.lastDecision = `resume ${option.soldierId} at tick ${option.resumeTick}`;
    }
    this.deployments++;
    await controller.deploy(option);
  }

  attach(run: LiveRun): void {
    run.drive = this.driver(
      run.attempt.world,
      run.liveId,
      () => run.view(),
      (pointer) => {
        run.drivenPointer = pointer;
      },
    );
  }

  /** Same tactics and weapon controller for a teammate in the primary world. */
  companionDriver(
    world: World,
    id: SoldierId,
    mode: SpawnOption['kind'],
    view: () => WorldView,
  ): () => SoldierInput | null {
    this.deployments++;
    if (mode === 'new') this.newLives++;
    return this.driver(world, id, view);
  }

  /** An Engineer waiting in the open puts sandbags up toward the enemy, then takes its gun back. */
  private digIn(
    world: World,
    soldier: SoldierState,
    toward: Vec2,
    input: SoldierInput,
  ): SoldierInput {
    const aim = Math.atan2(toward.y - soldier.y, toward.x - soldier.x);
    if (
      buildRecharge(world, soldier) !== null ||
      coveredFrom(world, soldier, toward) ||
      !sandbagFits(world, sandbagRect(world, soldier, aim))
    )
      return input;
    return {
      ...input,
      aim,
      move: { x: 0, y: 0 },
      autoStance: false,
      autoWeapon: false,
      ...(soldier.building ? { fire: true } : { fire: false, swap: true }),
    };
  }

  private driver(
    world: World,
    liveId: SoldierId,
    view: () => WorldView,
    pointer?: (point: Vec2 | null) => void,
  ): () => SoldierInput | null {
    const limits = world.tuning.autopilot ?? defaults;
    const brain = createWaypointDriver();
    let tacticalInput: SoldierInput = IDLE_INPUT;
    let idlePointer: Vec2 | null = null;
    const autoAttack = new AutoAimInput(
      {
        read: () => tacticalInput,
        pointerWorld: () => idlePointer,
        destroy: () => {},
      },
      {
        map: this.map,
        tuning: world.tuning,
        liveId,
        fireMode: () => 'auto',
      },
    );
    let began: number | undefined;
    let lastProgress = 0;
    let closest = Infinity;
    let bestCapture = 0;
    let goal: { id: string; position: Vec2; kind: 'flag' | 'target' } | undefined;
    let route: AccessRoute | undefined;
    let topology = '';
    let posts: Vec2[] = [];
    let postIndex = 0;
    let pausedAt: number | undefined;
    let fallback: Vec2 | undefined;
    let previousHp = 0;
    let lastWaypoint: Vec2 | undefined;
    let start: Vec2 | undefined;
    let assemblyUntil = 0;
    let assembled = false;
    /** It knew of a foe last tick. */
    let contact = false;
    const flags = (this.map.capturePoints ?? []).map((point) => ({
      ...point,
      kind: 'flag' as const,
    }));
    const targets = (this.map.objectives ?? [])
      .filter((point) => !point.target)
      .map((point) => ({ ...point, kind: 'target' as const }));
    return () => {
      const soldier = getSoldier(world, liveId);
      if (!soldier?.alive) return IDLE_INPUT;
      const tick = world.state.tick;
      if (
        world.state.events.some(
          (event) =>
            (event.kind === 'damaged' && event.by === liveId && event.amount > 0) ||
            (event.kind === 'interacted' && event.by === liveId) ||
            (event.kind === 'soldierDied' && event.by === liveId),
        )
      )
        lastProgress = tick;
      if (began === undefined) {
        began = lastProgress = tick;
        start = { x: soldier.x, y: soldier.y };
        const waveTicks = Math.max(
          1,
          secondsToTicks(world.tuning.spawn.intervalSeconds * limits.livesPerApproach),
        );
        assemblyUntil = (Math.floor(tick / waveTicks) + 1) * waveTicks;
      }
      let capture = world.state.capturePoints.find((c) => c.id === goal?.id);
      const goalDone =
        goal?.kind === 'flag'
          ? capture?.stage === 'ours'
          : world.state.objectives.find((o) => o.id === goal?.id)?.destroyed;
      let changed = false;
      if (!goal || goalDone) {
        let pending: NonNullable<typeof goal>[] = flags.filter(
          (point) => world.state.capturePoints.find((c) => c.id === point.id)?.stage !== 'ours',
        );
        if (!pending.length)
          pending = targets.filter(
            (point) => !world.state.objectives.find((o) => o.id === point.id)?.destroyed,
          );
        pending.sort((a, b) => distance(soldier, a.position) - distance(soldier, b.position));
        const wave = Math.floor(Math.max(0, this.newLives - 1) / limits.livesPerApproach);
        goal = pending.length ? pending[wave % pending.length] : undefined;
        capture = world.state.capturePoints.find((c) => c.id === goal?.id);
        changed = true;
        bestCapture = 0;
      }
      const revision = accessRevision(world);
      if (goal && (changed || revision !== topology || !route)) {
        topology = revision;
        route =
          goal.kind === 'target'
            ? attackRoute(world, soldier, goal)
            : accessRoute(world, soldier, goal.position);
        const path = route.path;
        posts =
          path && !soldier.drive
            ? rallyPoints(
                path,
                baseRole(soldier.roleId) === 'gunner'
                  ? limits.rallySpacing
                  : Math.min(limits.firstRallySpacing, limits.rallySpacing),
                limits,
              ).map((post) => {
                const cover = findCoverSpot(
                  world,
                  { ...soldier, ...post },
                  route!.destination,
                  limits.rallyCoverSearch,
                );
                return cover && isSegmentWalkable(world, post, cover) ? cover : post;
              })
            : [];
        postIndex = 0;
        pausedAt = undefined;
      }
      const hp = soldier.hp / soldierMaxHp(world.tuning, soldier.roleId, soldier.team);
      if (fallback && hp >= limits.regroupHp) fallback = undefined;
      if (!fallback && hp < limits.fallbackHp && hp < previousHp) {
        fallback = posts[postIndex - 1] ?? start;
      }
      previousHp = hp;
      const post = posts[postIndex];
      const gunner = baseRole(soldier.roleId) === 'gunner';
      const arrival = gunner ? limits.gunnerRallyArrival : limits.rallyArrival;
      const atPost = !!post && distance(soldier, post) <= arrival;
      const allies = world.state.soldiers.filter(
        (other) => other !== soldier && isOurEligible(other),
      );
      const assembledLive = allies.some(
        (other) => other.controllable && distance(other, soldier) <= limits.formationDistance,
      );
      if (
        !assembled &&
        (tick >= assemblyUntil ||
          (assembledLive && tick - began >= secondsToTicks(limits.rallyWithCompanySeconds)))
      )
        assembled = true;
      const assemblyHold =
        !assembled &&
        !fallback &&
        !gunner &&
        !!start &&
        (atPost || distance(soldier, start) >= limits.firstRallySpacing);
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
        if (!assemblyHold && tick - pausedAt >= secondsToTicks(holdSeconds)) {
          postIndex++;
          pausedAt = undefined;
        }
      } else {
        pausedAt = undefined;
      }
      const waypoint = fallback ?? posts[postIndex] ?? route?.destination;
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
        this.stalled.set(liveId, this.deployments + limits.stalledResumeCooldown);
        this.lastDecision += `; stepped out at tick ${tick}, objective ${goal?.id ?? 'unavailable'}`;
        if (!goal) this.stop(str('campaign.autopilotNoWaypoint'));
        return null;
      }
      // A Shotgunner or Flamethrower does nothing from a rally point: with a foe about, it goes in.
      const closeIn = contact && !fallback && shortRange(soldier);
      const holding =
        (assemblyHold && !closeIn) ||
        (!fallback && !closeIn && pausedAt !== undefined) ||
        (!!fallback && distance(soldier, fallback) <= limits.rallyArrival);
      const objective = goal.position;
      const gap = distance(soldier, objective);
      const catchingUp = allies.some((other) => {
        const separation = distance(soldier, other);
        return (
          separation > limits.formationDistance &&
          separation <= limits.catchUpDistance &&
          distance(other, objective) < gap - limits.formationDistance
        );
      });
      const trailing = allies.some((other) => {
        if (roleDef(other.roleId).ai.anchor) return false;
        return (
          distance(soldier, other) <= limits.catchUpDistance &&
          distance(other, objective) > gap + limits.formationDistance
        );
      });
      const pace =
        catchingUp || closeIn
          ? 1
          : trailing
            ? baseRole(soldier.roleId) === 'shield'
              ? limits.shieldLeadPace
              : limits.formationLeadPace
            : limits.infantryPace;
      const input = brain(world, soldier, waypoint, {
        ...(holding ? { face: goal.position } : {}),
        fallBack: !!fallback && !holding,
        pace,
      });
      contact = input.aimDistance !== undefined;
      const open = !fallback && shouldOpenLever(world, soldier, route?.lever);
      tacticalInput = {
        ...input,
        fire: false,
        interact: open,
        aimDistance: input.aimDistance ?? limits.idleAimDistance,
      };
      // Feed the same read-only, per-tick view the human input source receives.
      autoAttack.observe(view());
      let combat = autoAttack.read(soldier);
      const target = autoAttack.currentTarget;
      if (target && !fallback && !input.sprint) {
        // Set up and fire at stationary emplacements from the current firing position.
        const stationary =
          this.map.turrets?.some((t) => t.id === target.id) ||
          this.map.objectives?.some((t) => t.id === target.id);
        if (stationary && input.aimDistance === undefined) {
          combat = { ...combat, move: { x: 0, y: 0 } };
        }
        if (gunner && combat.move.x === 0 && combat.move.y === 0) {
          combat = { ...combat, autoStance: false, stance: !soldier.stance };
        }
      } else if (!target && !fallback) {
        combat = shootMine(world, soldier, combat);
      }
      // Its hands are full for a moment: a grenade or Molotov from its gear, or a sandbag wall.
      const emplacement =
        target && this.map.turrets?.some((t) => t.id === target.id) ? target : undefined;
      const thrown = emplacement && !fallback ? gearFor(world, soldier, emplacement) : null;
      if (thrown && emplacement) {
        combat = {
          ...combat,
          fire: false,
          aim: Math.atan2(emplacement.y - soldier.y, emplacement.x - soldier.x),
          aimDistance: distance(soldier, emplacement),
          [thrown]: true,
        };
      } else if (input.frag || input.molotov) {
        combat = { ...combat, fire: false, aim: input.aim, aimDistance: input.aimDistance };
      } else if (holding && !target && !soldier.stance && hasGear(soldier.roleId, 'sandbags')) {
        combat = this.digIn(world, soldier, goal.position, combat);
      }
      const reach = combat.aimDistance ?? limits.idleAimDistance;
      idlePointer = {
        x: soldier.x + Math.cos(combat.aim) * reach,
        y: soldier.y + Math.sin(combat.aim) * reach,
      };
      pointer?.(autoAttack.pointerWorld());
      return {
        ...combat,
        aimDistance: reach,
      };
    };
  }
}

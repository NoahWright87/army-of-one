import { gunStats } from '../content/gun-stats';
import { baseRole, freeRole, hasGear, pickerRoster, roleDef, ROLES } from '../content/roles';
import { str } from '../content/strings';
import {
  CAMPAIGN_AUTOPILOT as defaults,
  type AutopilotTuning,
  type Tuning,
} from '../content/tuning';
import type { RoleId, SoldierId, SpawnOption } from '../contracts/mission';
import {
  clearLane,
  coveredFrom,
  createWaypointDriver,
  findCoverSpot,
  overwhelmed,
} from '../sim/ai/brain';
import {
  accessRevision,
  accessRoute,
  attackRoute,
  shouldOpenLever,
  type AccessRoute,
} from '../sim/bots/access-route';
import { breachInput, breachPending } from '../sim/bots/breach';
import { castRay } from '../sim/combat/shots';
import { bestShell, fragWorth, rocketWorth } from '../sim/ai/ordnance';
import { bestTrade, damageRate, quietDanger, type KnownFoe } from '../sim/ai/trade';
import { calmDanger, spoilOpportunity } from '../sim/ai/field';
import { gearFor } from '../sim/ai/gear';
import { canArriveAs } from '../sim/world/arrivals';
import { buildRecharge, sandbagFits, sandbagRect } from '../sim/entities/sandbags';
import { gunOf } from '../sim/combat/guns';
import { AutoAimInput, autoAimError } from '../render/input/auto-aim';
import { hash01 } from '../sim/core/hash';
import { secondsToTicks, TICKS_PER_SECOND } from '../sim/core/time';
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
import { strengthOf } from '../sim/ai/tactics';
import {
  bestResume,
  canSave,
  casualtiesOf,
  fitAtEnd,
  type Casualty,
  type Muster,
  type ResumeOption,
} from './autopilot-teamwork';
import { AllyPlans } from './ally-plans';
import { heavyTargets, isForHeavy, openGround, rangeFit, rolesSent } from './autopilot-roles';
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
  /** The ground it will fight on: short guns are for close quarters. */
  ground?: { map: MapDef; tuning: Tuning },
  /** Classes already sent, oldest first: it doesn't send the same one over and over. */
  sent: readonly RoleId[] = [],
  /** Something out there needs a rocket. */
  heavy = true,
): RoleId {
  const roster = pickerRoster(roles);
  const payable = (roster.length < ROLES.length ? roster : AUTOPILOT_ROLES).filter(affordable);
  const useful = payable.filter((role) => heavy || !isForHeavy(role));
  const choices = useful.length ? useful : payable;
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
  const open = ground && openGround(ground.map, limits.roleOpenGround);
  const recent = limits.roleRepeatLives > 0 ? sent.slice(-limits.roleRepeatLives) : [];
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
    const fit = ground ? rangeFit(role, open!, ground.tuning, limits) : 1;
    // The free class is the standard one: sending it again is no waste.
    const repeats = roleDef(role).cost > 0 ? recent.filter((r) => r === role).length : 0;
    const repeat = limits.roleRepeatWeight ** repeats;
    return { role, weight: (performance + exploration) * investment * fit * repeat };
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
  // A Shield too: up close it covers more, and its pistol reaches.
  return weapon === 'shotgun' || weapon === 'flame' || baseRole(s.roleId) === 'shield';
}

export class CampaignAutopilot {
  private readonly stalled = new Map<SoldierId, number>();
  private deployments = 0;
  private newLives = 0;
  /** Resumes in a row that died quickly for nothing. */
  private failedResumes = 0;
  private lastResume?: { id: SoldierId; tick: number; saving: SoldierId[]; started?: true };
  /** Friends who die in the current truth, for this life to prevent. */
  casualties: readonly Casualty[] = [];
  /** Where our recorded soldiers go from here. */
  plans?: AllyPlans;
  private muster?: Muster;
  /** The last life ended by joining the muster, so it's still on. */
  private mustering = false;
  /** Stepped out for friends once already: next time it fights. */
  private readonly mustered = new Map<SoldierId, number>();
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
    this.reviewResume(controller, limits);
    if (!this.mustering) this.muster = undefined;
    this.mustering = false;
    const muster = this.muster;
    this.casualties = casualtiesOf(controller.tape, controller.mission.lanes);
    this.plans = new AllyPlans(controller.mission.soldiers, controller.mission.lanes);
    const speed = controller.tuning.soldier.speed;
    const endOf = (o: ResumeOption) =>
      controller.tape.viewAt(o.resumeTick)?.soldiers.find((s) => s.id === o.soldierId);
    const savedBy = (o: ResumeOption) => {
      const at = endOf(o);
      return at
        ? this.casualties.filter(
            (c) => c.id !== o.soldierId && canSave(c, at, o.resumeTick, speed, limits),
          )
        : [];
    };
    /** With friends waiting for company: only someone who can be there about then. */
    const joins = (o: ResumeOption) => {
      if (!muster) return true;
      if (muster.ids.includes(o.soldierId)) return false;
      const at = endOf(o);
      const ticks = muster.tick + secondsToTicks(limits.musterSlackSeconds) - o.resumeTick;
      return (
        !!at &&
        ticks > 0 &&
        distance(at, muster.at) <=
          limits.musterRadius + (speed * limits.rescueSpeedShare * ticks) / TICKS_PER_SECOND
      );
    };
    const resume = bestResume(
      options,
      controller.mission.lanes,
      (o, hp) =>
        !recentlyStalled.has(o.soldierId) &&
        joins(o) &&
        fitAtEnd(controller.tape, o.soldierId, o.resumeTick, hp, limits),
      (o) => savedBy(o).length > 0,
      limits,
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
    const toMuster =
      muster &&
      entries
        .map((entry) => ({
          entry,
          at: this.map.spawnPoints.find((p) => p.id === entry.spawnPointId)?.position,
        }))
        .filter(({ entry, at }) => at && entry.entryTick < muster.tick)
        .sort((a, b) => distance(a.at!, muster.at) - distance(b.at!, muster.at))[0]?.entry;
    const fresh =
      toMuster ?? sameApproach ?? (choices.length ? choices[wave % choices.length] : undefined);
    const option =
      (this.failedResumes < limits.failedResumesBeforeFresh ? resume : undefined) ??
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
        { map: this.map, tuning: controller.tuning },
        rolesSent(controller.mission.soldiers),
        heavyTargets(this.map, controller.tape, option.entryTick),
      );
      this.newLives++;
      this.failedResumes = 0;
      this.waveSpawn = option.spawnPointId;
      this.lastDecision = `${controller.roleId} at ${option.spawnPointId}, tick ${option.entryTick}`;
    } else {
      this.lastResume = {
        id: option.soldierId,
        tick: option.resumeTick,
        saving: savedBy(option).map((c) => c.id),
      };
      this.lastDecision = `resume ${option.soldierId} at tick ${option.resumeTick}`;
    }
    this.deployments++;
    await controller.deploy(option);
  }

  /**
   * Did the last resume come to nothing: dead at once without a kill or a friend saved, or never
   * started (history shifted, [D23])? Then not that one for a while.
   */
  private reviewResume(controller: GameController, limits: AutopilotTuning): void {
    const last = this.lastResume;
    this.lastResume = undefined;
    if (!last) return;
    const lanes = controller.mission.lanes;
    const end = lanes.find((lane) => lane.soldierId === last.id)?.end;
    const quick =
      end?.kind === 'death' && end.tick - last.tick < secondsToTicks(limits.quickDeathSeconds);
    const saved = lanes.some((l) => last.saving.includes(l.soldierId) && l.end.kind !== 'death');
    const killed = controller
      .performanceFrames()
      .some(
        (f) =>
          f.tick >= last.tick &&
          f.view.events.some((e) => e.kind === 'soldierDied' && e.by === last.id),
      );
    if (last.started && (!quick || saved || killed)) {
      this.failedResumes = 0;
      return;
    }
    this.failedResumes++;
    this.stalled.set(last.id, this.deployments + limits.stalledResumeCooldown);
  }

  attach(run: LiveRun): void {
    if (this.lastResume?.id === run.liveId) this.lastResume.started = true;
    // Stepping out ends the life for everyone in the battle, so only when it's playing alone.
    const alone = !run.deployment && !run.attempt.localLives.length;
    run.drive = this.driver(
      run.attempt.world,
      run.liveId,
      () => run.view(),
      (pointer) => {
        run.drivenPointer = pointer;
      },
      alone,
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

  /**
   * By guns, not health: how many times stronger the foes are than it and the friends here (or waiting here). 0 when it
   * may not step out: enough friends wait already, or it did so itself a moment ago.
   */
  private odds(
    world: World,
    soldier: SoldierState,
    foes: readonly SoldierState[],
    limits: AutopilotTuning,
  ): number {
    const last = this.mustered.get(soldier.id);
    if (last !== undefined && world.state.tick < last + secondsToTicks(limits.musterAgainSeconds))
      return 0;
    const waiting = this.muster?.ids ?? [];
    if (waiting.length >= limits.musterMax) return 0;
    let ours = strengthOf(world, soldier, false);
    for (const other of world.state.soldiers) {
      if (other === soldier || !other.alive || distance(other, soldier) > limits.musterRadius)
        continue;
      if (isOurEligible(other) || waiting.includes(other.id))
        ours += strengthOf(world, other, false);
    }
    const theirs = foes.reduce((sum, foe) => sum + strengthOf(world, foe, false), 0);
    return theirs / Math.max(0.01, ours);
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
    canMuster = false,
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
        prefer: () => shellAt?.soldier.id ?? null,
      },
    );
    let began: number | undefined;
    let lastProgress = 0;
    let closest = Infinity;
    let bestCapture = 0;
    let goal: { id: string; position: Vec2; kind: 'flag' | 'target' | 'hold' } | undefined;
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
    let saving: { friend: Casualty; post: Vec2 } | undefined;
    let nextSaveCheck = 0;
    let nextPlanCheck = 0;
    /** What was left of the thing it's breaking (< 0: not started). */
    let breachLeft = -1;
    /** Last tick there was shooting at it or near it. */
    let lastShots = -Infinity;
    /** Foes it saw lately, and when: a narrow view never holds a whole crowd at once. */
    const seen = new Map<SoldierId, { tick: number; at: Vec2 }>();
    /** Where it's going to get a better trade. */
    let press: Vec2 | undefined;
    /** Foes it knows of, where it last saw them; and the one its rocket or grenade does the most to. */
    let foes: KnownFoe[] = [];
    let shellAt: KnownFoe | undefined;
    const steady = (foe: KnownFoe) =>
      (seen.get(foe.soldier.id)?.tick ?? -1) >= world.state.tick - 1 &&
      foe.soldier.moveFrac <= world.tuning.ai.gear.stillFrac
        ? 1
        : limits.ordnanceMoving;
    let joining = canMuster && !this.mustered.has(liveId) ? this.muster : undefined;
    const flags = (this.map.capturePoints ?? []).map((point) => ({
      ...point,
      kind: 'flag' as const,
    }));
    const targets = (this.map.objectives ?? [])
      .filter((point) => !point.target)
      .map((point) => ({ ...point, kind: 'target' as const }));
    const isOurs = (id: string) =>
      world.state.capturePoints.find((c) => c.id === id)?.stage === 'ours';
    /** Last tick anyone fired, anywhere. */
    let lastFight = 0;
    return () => {
      const soldier = getSoldier(world, liveId);
      if (!soldier?.alive) return IDLE_INPUT;
      const tick = world.state.tick;
      if (
        world.state.events.some(
          (event) =>
            (event.kind === 'damaged' && event.by === liveId && event.amount > 0) ||
            (event.kind === 'interacted' && event.by === liveId) ||
            (event.kind === 'soldierDied' && event.by === liveId) ||
            // Under fire and still alive isn't stuck.
            ((event.kind === 'damaged' || event.kind === 'nearMiss') && event.target === liveId),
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
          : goal?.kind === 'hold'
            ? flags.some((f) => !isOurs(f.id))
            : world.state.objectives.find((o) => o.id === goal?.id)?.destroyed;
      let changed = false;
      if (
        world.state.events.some(
          (event) =>
            ((event.kind === 'damaged' || event.kind === 'nearMiss') && event.target === liveId) ||
            (event.kind === 'shotFired' &&
              distance(soldier, { x: event.fromX, y: event.fromY }) <= limits.musterRadius),
        )
      )
        lastShots = tick;
      if (!goal || goalDone) {
        let pending: NonNullable<typeof goal>[] = flags.filter((point) => !isOurs(point.id));
        if (!pending.length)
          pending = targets.filter(
            (point) => !world.state.objectives.find((o) => o.id === point.id)?.destroyed,
          );
        // Everything taken and the battle isn't over: defend what we hold.
        if (!pending.length) pending = flags.map((flag) => ({ ...flag, kind: 'hold' as const }));
        pending.sort((a, b) => distance(soldier, a.position) - distance(soldier, b.position));
        const wave = Math.floor(Math.max(0, this.newLives - 1) / limits.livesPerApproach);
        goal = pending.length ? pending[wave % pending.length] : undefined;
        capture = world.state.capturePoints.find((c) => c.id === goal?.id);
        changed = true;
        bestCapture = 0;
      }
      // A hole opened, by anyone: only matters to one with something in its way.
      const access = () =>
        accessRevision(world) +
        (route?.breach || route?.partial ? `:${world.state.coverDestroyed?.length ?? 0}` : '');
      const revision = access();
      if (goal && (changed || revision !== topology || !route)) {
        // Beside the way friends are about to take, not in their footsteps.
        const extra = this.plans?.routeCost(world, liveId, soldier, goal.position, limits);
        route =
          goal.kind === 'target'
            ? attackRoute(world, soldier, goal, extra, true)
            : accessRoute(world, soldier, goal.position, extra, true);
        topology = access();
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
        breachLeft = -1;
      }
      const hp = soldier.hp / soldierMaxHp(world.tuning, soldier.roleId, soldier.team);
      if (fallback && hp >= limits.regroupHp) fallback = undefined;
      if (!fallback && hp < limits.fallbackHp && hp < previousHp) {
        fallback = posts[postIndex - 1] ?? start;
      }
      previousHp = hp;
      // A friend about to die near enough to help comes before anything but saving itself.
      if (saving) {
        const friend = getSoldier(world, saving.friend.id);
        if (!friend || !isOurEligible(friend) || tick > saving.friend.tick + TICKS_PER_SECOND) {
          saving = undefined;
          lastProgress = tick;
          closest = Infinity;
        }
      }
      if (!saving && tick >= nextSaveCheck) {
        nextSaveCheck = tick + secondsToTicks(world.tuning.ai.thinkSeconds);
        const friend = this.casualties.find((c) => {
          const s = c.id === liveId ? undefined : getSoldier(world, c.id);
          return (
            !!s && isOurEligible(s) && canSave(c, soldier, tick, world.tuning.soldier.speed, limits)
          );
        });
        if (friend) {
          const cover =
            friend.killer &&
            !soldier.drive &&
            findCoverSpot(
              world,
              { ...soldier, ...friend.at },
              friend.killer,
              limits.rallyCoverSearch,
            );
          saving = { friend, post: cover || friend.at };
        }
      }
      // Friends stepped out up ahead to wait for company: join them first.
      if (
        joining &&
        (tick > joining.tick + secondsToTicks(limits.musterSlackSeconds) ||
          distance(soldier, joining.at) <= limits.formationDistance)
      )
        joining = undefined;
      const meet =
        saving?.post ??
        (joining && distance(soldier, joining.at) <= limits.catchUpDistance
          ? joining.at
          : undefined);
      const post = meet ? undefined : posts[postIndex];
      const gunner = baseRole(soldier.roleId) === 'gunner';
      const arrival = gunner ? limits.gunnerRallyArrival : limits.rallyArrival;
      const atPost = !!post && distance(soldier, post) <= arrival;
      const allies = world.state.soldiers.filter(
        (other) => other !== soldier && isOurEligible(other),
      );
      const toGoal = distance(soldier, goal?.position ?? soldier);
      const trailing = allies.some((other) => {
        if (roleDef(other.roleId).ai.anchor) return false;
        return (
          distance(soldier, other) <= limits.catchUpDistance &&
          !!goal &&
          distance(other, goal.position) > toGoal + limits.formationDistance
        );
      });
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
        !meet &&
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
        const holdSeconds =
          (gunner
            ? limits.supportSeconds
            : company
              ? limits.rallyWithCompanySeconds
              : limits.rallySeconds) + (trailing ? limits.waitForFriendsSeconds : 0);
        pausedAt ??= tick;
        if (!assemblyHold && tick - pausedAt >= secondsToTicks(holdSeconds)) {
          postIndex++;
          pausedAt = undefined;
        }
      } else {
        pausedAt = undefined;
      }
      const waypoint = fallback ?? meet ?? posts[postIndex] ?? route?.destination;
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
      if (world.state.events.some((event) => event.kind === 'shotFired')) lastFight = tick;
      // Standing guard is the job: only a battle that has gone quiet for good ends it.
      const onGuard =
        goal?.kind === 'hold' && distance(soldier, goal.position) <= limits.guardRadius;
      if (onGuard && tick - Math.max(began, lastFight) < secondsToTicks(limits.quietSeconds))
        lastProgress = tick;
      if (!goal || !waypoint || tick - lastProgress >= secondsToTicks(limits.stalledSeconds)) {
        this.stalled.set(liveId, this.deployments + limits.stalledResumeCooldown);
        this.lastDecision += `; stepped out at tick ${tick}, objective ${goal?.id ?? 'unavailable'}`;
        if (!goal) this.stop(str('campaign.autopilotNoWaypoint'));
        return null;
      }
      // A Shotgunner or Flamethrower does nothing from a rally point: with a foe about, it goes in.
      const closeIn = contact && !fallback && shortRange(soldier);
      const guarding =
        !fallback && !!saving && distance(soldier, saving.post) <= limits.rallyArrival;
      const holding =
        guarding ||
        (assemblyHold && !closeIn) ||
        (!fallback && !closeIn && pausedAt !== undefined) ||
        (!!fallback && distance(soldier, fallback) <= limits.rallyArrival);
      const objective = goal.position;
      const gap = toGoal;
      const catchingUp = allies.some((other) => {
        const separation = distance(soldier, other);
        return (
          separation > limits.formationDistance &&
          separation <= limits.catchUpDistance &&
          distance(other, objective) < gap - limits.formationDistance
        );
      });
      const pace =
        catchingUp || closeIn || saving
          ? 1
          : trailing
            ? baseRole(soldier.roleId) === 'shield'
              ? limits.shieldLeadPace
              : limits.formationLeadPace
            : limits.infantryPace;
      if (tick >= nextPlanCheck) {
        nextPlanCheck = tick + secondsToTicks(world.tuning.ai.thinkSeconds);
        const crowd = this.plans?.crowding(
          world,
          liveId,
          secondsToTicks(limits.crowdSeconds),
          limits.crowdRadius,
        );
        spoilOpportunity(world, liveId, crowd ? (p) => limits.crowdOpportunity * crowd(p) : null);
        foes = world.state.soldiers.flatMap((s) => {
          const last = s.alive ? seen.get(s.id) : undefined;
          return last && tick - last.tick <= secondsToTicks(limits.tradeMemorySeconds)
            ? [{ soldier: s, at: last.at }]
            : [];
        });
        shellAt = bestShell(world, soldier, foes)?.foe;
        calmDanger(world, liveId, quietDanger(world, foes));
        press = fallback ? undefined : bestTrade(world, soldier, foes)?.at;
      }
      const input = brain(world, soldier, waypoint, {
        ...(press ? { press } : {}),
        ...(holding && !press
          ? { face: (guarding && saving?.friend.killer) || goal.position }
          : {}),
        fallBack: !!fallback && !holding,
        pace,
      });
      contact = input.aimDistance !== undefined;
      for (const foe of brain.sees()) seen.set(foe.id, { tick, at: { x: foe.x, y: foe.y } });
      const known = world.state.soldiers.filter(
        (s) =>
          s.alive &&
          tick - (seen.get(s.id)?.tick ?? -Infinity) <= secondsToTicks(limits.musterMemorySeconds),
      );
      const odds = canMuster && known.length ? this.odds(world, soldier, known, limits) : 0;
      if (
        canMuster &&
        !soldier.drive &&
        odds >=
          (!saving && !fallback && tick - lastShots >= secondsToTicks(limits.musterQuietSeconds)
            ? limits.musterRatio
            : limits.overwhelmedRatio)
      ) {
        const ids = [...(this.muster?.ids ?? []), liveId];
        this.muster = { tick, at: { x: soldier.x, y: soldier.y }, ids };
        this.mustered.set(liveId, tick);
        this.mustering = true;
        this.lastDecision += `; stepped out at tick ${tick} for reinforcements (${ids.length})`;
        return null;
      }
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
      const lob = !fallback && !emplacement ? bestLob(world, soldier, foes, steady, limits) : null;
      if (thrown && emplacement) {
        combat = {
          ...combat,
          fire: false,
          aim: Math.atan2(emplacement.y - soldier.y, emplacement.x - soldier.x),
          aimDistance: distance(soldier, emplacement),
          [thrown]: true,
        };
      } else if (lob) {
        combat = {
          ...combat,
          fire: false,
          sprint: false,
          aim: Math.atan2(lob.at.y - soldier.y, lob.at.x - soldier.x),
          aimDistance: distance(soldier, lob.at),
          frag: true,
        };
      } else if (
        input.frag &&
        limits.ordnanceSeconds > 0 &&
        gunOf(soldier, world.tuning) &&
        !foes.some((f) => f.soldier.drive)
      ) {
        combat = { ...combat, frag: false }; // the gun does more
      } else if (input.frag || input.molotov) {
        combat = { ...combat, fire: false, aim: input.aim, aimDistance: input.aimDistance };
      } else if (holding && !target && !soldier.stance && hasGear(soldier.roleId, 'sandbags')) {
        combat = this.digIn(world, soldier, goal.position, combat);
      }
      // A rocket that would go off on cover or a wall on the way only hurts our own side.
      const launcher = roleDef(soldier.roleId).weapon;
      if (combat.fire && target && (launcher === 'rocket' || launcher === 'shell')) {
        const person = foes.find((f) => f.soldier.id === target.id && !f.soldier.drive);
        const good =
          person && limits.ordnanceSeconds > 0
            ? rocketWorth(world, soldier, soldier, person.at, foes) > 0
            : clearLane(world, soldier, target, launcher);
        if (!good) combat = { ...combat, fire: false };
      } else if (!target && shellAt && launcher === 'rocket' && !fallback && !input.sprint) {
        // Out of sight a moment ago: what it hides behind may do.
        const worth = rocketWorth(world, soldier, soldier, shellAt.at, foes);
        if (worth * limits.ordnanceMoving >= limits.ordnanceMinDamage)
          combat = {
            ...combat,
            fire: true,
            aim:
              Math.atan2(shellAt.at.y - soldier.y, shellAt.at.x - soldier.x) +
              autoAimError(
                world.tuning,
                'rocket',
                { id: shellAt.soldier.id, soldier: true, speedFrac: 0 },
                tick,
              ),
            aimDistance: distance(soldier, shellAt.at),
          };
      }
      // Something in the way: break it, unless there's fighting to do first.
      const breach = route?.breach;
      if (
        breach &&
        breachPending(world, breach) &&
        !fallback &&
        !saving &&
        !combat.frag &&
        (!target || breach.seconds <= limits.breachUnderFireSeconds)
      ) {
        const work = breachInput(world, soldier, breach);
        if (work) {
          combat = { ...combat, fire: false, sprint: false, ...work, move: { x: 0, y: 0 } };
          const left = world.state.coverHp?.[breach.target] ?? Infinity;
          if (left < breachLeft || breachLeft < 0 || work.frag) lastProgress = tick;
          breachLeft = left;
        }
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

/** The foe a grenade does clearly more to than its gun would meanwhile, if it can throw one now. */
function bestLob(
  world: World,
  soldier: SoldierState,
  foes: readonly KnownFoe[],
  steady: (foe: KnownFoe) => number,
  limits: AutopilotTuning,
): KnownFoe | null {
  // A launcher's own rockets are worth more than stopping to throw.
  if (!gunOf(soldier, world.tuning)) return null;
  if (limits.ordnanceSeconds <= 0 || !hasGear(soldier.roleId, 'frag')) return null;
  let best: KnownFoe | null = null;
  let most = 0;
  for (const foe of foes) {
    if (foe.soldier.drive || gearFor(world, soldier, foe.at) !== 'frag') continue;
    // Pinned down, it won't notice in time.
    const caught =
      limits.ordnanceCalm + (1 - limits.ordnanceCalm) * overwhelmed(world, foe.soldier);
    const worth = fragWorth(world, soldier, soldier, foe.at, foes) * steady(foe) * caught;
    const gun = Math.min(
      foe.soldier.hp,
      damageRate(world, soldier, soldier, foe.at, limits) * limits.ordnanceSeconds,
    );
    if (worth > most && worth >= limits.ordnanceMinDamage && worth > gun * limits.ordnanceGain) {
      best = foe;
      most = worth;
    }
  }
  return best;
}

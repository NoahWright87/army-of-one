/**
 * The game controller (PHASE04): wires the attempt runner (03-a), the timeline truth and respawn
 * screen (03-b) and persistence (03-c) into the loop die → echo → rescue → O → resume.
 *
 * No DOM and no Phaser: screens, the battle view, timers, storage and the background resolve are
 * injected (GameAdapters), so the whole flow runs headless in tests with fakes. The browser
 * wiring lives in main.ts / adapters.ts.
 */
import type { Tuning } from '../content/tuning';
import { DEFAULT_ROLE, freeRole } from '../content/roles';
import type {
  RoleId,
  AttemptObservation,
  CaptureChange,
  InProgressLife,
  LaneChange,
  MissionState,
  SpawnOption,
} from '../contracts/mission';
import { clearMission, loadMission, MissionSaver } from '../persistence/mission-store';
import {
  createAutosavePolicy,
  markSaved,
  resetForLife,
  shouldSaveInProgress,
  type AutosavePolicy,
} from '../persistence/autosave';
import type { KeyValueStore } from '../persistence/storage';
import {
  addSegment,
  nextSoldierId,
  recordedTo,
  SnapshotStore,
  snapshotThinning,
  startAttempt,
  type Attempt,
  type AttemptFrom,
  type LiveSpec,
  type WorldSnapshot,
} from '../sim/attempt';
import type { LocalCompanions } from '../sim/attempt/attempt';
import { secondsToTicks, type Tick } from '../sim/core/time';
import type { Vec2 } from '../sim/core/vec';
import { getSoldier } from '../sim/sim';
import type { MapDef } from '../sim/world/map';
import { Tape, type TapeFrame } from '../sim/tape/tape';
import { packJson, unpackJson } from './share';
import { compareViews } from '../sim/tape/drift';
import { canArriveAs } from '../sim/world/arrivals';
import {
  deriveSpawnOptions,
  leadInStart,
  optionForRole,
  spawnRules,
} from '../timeline/spawn-options';
import { applyObservation } from '../timeline/truth';
import { applyCaptureObservation } from '../timeline/captures';
import {
  balanceAt,
  buildLedger,
  canAfford,
  rateAt,
  reservesLeft,
  roleCost,
  type Ledger,
  type LedgerInput,
} from '../timeline/economy';
import { applyLossObservation } from '../timeline/losses';
import { revealOptions } from '../timeline/reveal';
import type { RespawnProps, RespawnUpdate } from '../ui/respawn/respawn-model';
import {
  canQuickRedeploy,
  FlowError,
  freshMissionOption,
  INITIAL_FLOW,
  quickRedeployOption,
  transition,
  type FlowEvent,
  type FlowNotice,
  type FlowState,
} from './flow';
import type { BattleParty, PartyDeployment } from './multiplayer/battle';
import { LiveRun } from './live-run';
import type { ResolveJob, ResolveRunner } from './resolve-runner';

// ---------- Adapters ----------

export interface Clock {
  /** Calls `fn` after `ms` of real time. Returns a cancel function. */
  after(ms: number, fn: () => void): () => void;
  /** (06-c) Real-time ms (spinner estimate). Optional: without it the tick-count rule applies. */
  nowMs?(): number;
}

export interface RespawnHandle {
  update(u: RespawnUpdate): void;
  destroy(): void;
}

export interface MissionStats {
  battleTicks: Tick;
  soldiersUsed: number;
  /** Lanes that flipped from X to O (or ✓) over the whole mission. */
  rescues: number;
  attempts: number;
}

/** (07-a) What the results screen and the after-action replay need ([D42]). */
export interface CompleteResults {
  mission: MissionState;
  tuning: Tuning;
  map: MapDef;
  rescues: number;
  /** (PHASE19) What actually played: the replay plays this, not a re-simulation. */
  tape: Tape;
}

export interface GameUi {
  showTitle(p: { canContinue: boolean; onNew(): void; onContinue(): void }): void;
  showRespawn(
    props: RespawnProps,
    onDeploy: (option: SpawnOption) => void,
    notice: FlowNotice,
  ): RespawnHandle;
  showComplete(stats: MissionStats, onPlayAgain: () => void, results?: CompleteResults): void;
  /** Hides the title / mission-complete screens. */
  hideScreens(): void;
  /** Big caption over the battlefield ("KIA" in the death beat); null hides it. */
  showCaption(text: 'kia' | 'complete' | null): void;
  /** "Preparing…" spinner while a fast-forward / reload re-simulation runs. */
  showBusy(on: boolean): void;
  /**
   * (06-c) Quick-redeploy hint ("R / Space: redeploy at Road"): the option R / Space would deploy
   * now, or null to hide it. Shown on the death beat and the respawn screen.
   */
  showQuickRedeploy?(option: SpawnOption | null): void;
}

export interface BattleHost {
  /** Shows this life (the Phaser scene steps it), or drives it headless. */
  start(run: LiveRun): void;
  /** Takes the battle off screen. */
  stop(): void;
}

export interface GameOptions {
  /**
   * (PHASE19) Death beat length override in seconds (the continuous view slows time instead of
   * freezing on the death). Default: `tuning.deathBeatSeconds`.
   */
  deathBeatSeconds?: () => number | null;
  /**
   * Scrubber pace in battle ticks per real second; null = as fast as possible. `spanTicks` is the
   * battle time the pass will sweep (06-c: the default paces it to finish in about 1 s).
   */
  resolvePace(spanTicks: Tick): number | null;
  /** [D6]: on boot with a life in progress, go straight into its resume lead-in (no title). */
  resumeOnReload: boolean;
  /** (06-c) A brand-new mission skips the empty respawn screen (setting `flow.skipEmptyRespawn`). */
  skipEmptyRespawn?: () => boolean;
  /**
   * (06-c) Show the "Preparing…" spinner only for work estimated to take longer than this (ms).
   * Default 150.
   */
  spinnerThresholdMs?: () => number;
}

export interface GameAdapters {
  map: MapDef;
  /** Tuning for a new mission (read at New mission / boot; fixed for the session after that). */
  tuning(): Tuning;
  store: KeyValueStore;
  ui: GameUi;
  battle: BattleHost;
  clock: Clock;
  resolver: ResolveRunner;
  party?: BattleParty;
  localCompanions?: (
    controller: GameController,
    live: LiveSpec,
    deployment?: PartyDeployment,
  ) => LocalCompanions;
  options: GameOptions;
  /** Notifications for dev tools / autoplay / tests. */
  onEvent?: (e: GameEvent) => void;
  log?: (msg: string) => void;
}

export type GameEvent =
  | { type: 'flow'; state: FlowState }
  /** A fresh start ("Play again" too), before its first soldier is chosen. */
  | { type: 'newMission' }
  | { type: 'respawnShown'; options: SpawnOption[] }
  | { type: 'runStarted'; run: LiveRun }
  | {
      type: 'attemptEnded';
      observation: AttemptObservation;
      changes: LaneChange[];
      captureChanges: CaptureChange[];
    }
  | { type: 'resolveProgress'; observation: AttemptObservation; done: boolean }
  | { type: 'resolveFailed'; message: string }
  | { type: 'saved' };

/** Fast-forwards longer than this show the spinner first (≈150 ms as measured on the old, bigger mission-01). */
const SPINNER_TICKS = 1500;
/** (06-c) First guess of fast-forward cost (ms per battle tick) before one has been measured. */
const FF_MS_PER_TICK_GUESS = 0.1;
const DEFAULT_SPINNER_MS = 150;

export function emptyMission(missionId: string, mapRev = 0): MissionState {
  return {
    schemaVersion: 1,
    missionId,
    attemptCount: 0,
    soldiers: [],
    lanes: [],
    ...(mapRev ? { mapRev } : {}),
  };
}

export function isRescue(c: LaneChange): boolean {
  return c.before.kind === 'death' && (c.after.kind === 'open' || c.after.kind === 'complete');
}

export class GameController {
  flow: FlowState = INITIAL_FLOW;
  mission: MissionState;
  tuning: Tuning;
  snapshots = new SnapshotStore();
  /** (PHASE19) The battle tape: what actually played (truth for playback and replays). */
  tape = new Tape();
  /**
   * (PHASE19) After a reload the tape is loaded from the save; the background re-simulation
   * from 0:00 only rebuilds snapshots up to here and never overwrites what played.
   */
  private keepTapeUntil = -1;
  /** (PHASE19) The tape as last saved (end tick and frame count): skip unchanged saves. */
  private tapeSaved = '';
  run: LiveRun | null = null;
  rescues = 0;
  /** Last simulated tick of the latest attempt (respawn header). */
  reachedTick: Tick | null = null;
  lastObservation: AttemptObservation | null = null;
  /** Scrubber position while a resolve runs, else null. */
  resolvedUntil: Tick | null = null;

  private saver: MissionSaver;
  private respawn: RespawnHandle | null = null;
  private pendingChanges: LaneChange[] = [];
  private pendingCaptureChanges: CaptureChange[] = [];
  /** (05-a) Capture changes from the latest fold. */
  private lastCaptureChanges: CaptureChange[] = [];
  private resolveJob: ResolveJob | null = null;
  private resolve: { attempt: number; fromTick: Tick; snaps: WorldSnapshot[] } | null = null;
  private policy: AutosavePolicy;
  private saveChain: Promise<void> = Promise.resolve();
  private beatTimer: (() => void) | null = null;
  /** (06-c) Spawn point of the latest deployment (quick redeploy uses its next slot). */
  lastSpawnPointId: string | null = null;
  /**
   * (07-c) Role for the next new soldier ([D36]): picked on the respawn screen, and reused by
   * quick redeploy (the last role picked). A resumed soldier keeps their own role.
   */
  roleId: RoleId;
  /** (06-c) Measured fast-forward cost, ms per battle tick (EMA), for the spinner rule. */
  private ffMsPerTick: number | null = null;

  constructor(private readonly a: GameAdapters) {
    this.mission = emptyMission(a.map.id, a.map.rev);
    this.roleId = freeRole(a.map.roles);
    this.tuning = a.tuning();
    this.saver = new MissionSaver(a.store, a.map.id);
    this.policy = createAutosavePolicy(secondsToTicks(this.tuning.autosaveIntervalSeconds));
    this.snapshots.setThinning(snapshotThinning(this.tuning));
  }

  // ---------- Boot / title ----------

  async boot(): Promise<void> {
    let res = await loadMission(this.a.store, this.a.map.id);
    // (PHASE18) A save from another revision of the map can't replay on this one: drop it.
    if (res.ok && (res.state.mapRev ?? 0) !== (this.a.map.rev ?? 0)) {
      this.log(`Save is for another version of ${this.a.map.id}; starting fresh`);
      await clearMission(this.a.store, this.a.map.id);
      res = { ok: false, error: 'notFound', message: 'other map revision' };
    }
    if (res.ok) {
      this.mission = res.state;
      await this.loadStats();
      // (PHASE19, owner 2026-11-21) Saves from before the tape are dropped: a mission with
      // recorded lives but no tape starts fresh.
      if (!(await this.loadTape()) && res.state.soldiers.length > 0) {
        this.log('Save has no battle tape (older version); starting fresh');
        await clearMission(this.a.store, this.a.map.id);
        this.mission = emptyMission(this.a.map.id, this.a.map.rev);
        this.rescues = 0;
        this.reachedTick = null;
        res = { ok: false, error: 'notFound', message: 'no tape' };
      }
    } else if (res.error === 'corrupt') {
      this.log(`Save unreadable (${res.message}); starting fresh`);
    }
    const hasSave =
      res.ok && (res.state.soldiers.length > 0 || !!res.state.completed || !!res.state.inProgress);
    if (hasSave && this.mission.inProgress && this.a.options.resumeOnReload) {
      if (await this.recover()) return;
    }
    this.go({ type: 'loaded', hasSave });
    this.a.ui.showTitle({
      canContinue: hasSave,
      onNew: () => void this.newMission(),
      onContinue: () => void this.continueMission(),
    });
  }

  /**
   * Clears any save and starts a fresh mission at the (empty) respawn screen, or (06-c, setting
   * `flow.skipEmptyRespawn`) deploys the default spawn straight away.
   */
  async newMission(opts: { deploy?: boolean } = {}): Promise<void> {
    this.teardown();
    await clearMission(this.a.store, this.a.map.id);
    this.saver.reset();
    this.mission = emptyMission(this.a.map.id, this.a.map.rev);
    this.tuning = this.a.tuning();
    this.policy = createAutosavePolicy(secondsToTicks(this.tuning.autosaveIntervalSeconds));
    this.snapshots = new SnapshotStore(snapshotThinning(this.tuning));
    this.tape = new Tape();
    this.keepTapeUntil = -1;
    this.tapeSaved = '';
    this.rescues = 0;
    this.reachedTick = null;
    this.lastObservation = null;
    this.pendingChanges = [];
    this.pendingCaptureChanges = [];
    this.lastSpawnPointId = null;
    this.emit({ type: 'newMission' });
    this.a.ui.hideScreens();
    this.go(this.flow.kind === 'title' ? { type: 'newMission' } : { type: 'reset' });
    const skip = (opts.deploy ?? true) && (this.a.options.skipEmptyRespawn?.() ?? false);
    const fresh = freshMissionOption(this.mission.soldiers.length, this.options(), skip);
    if (fresh) {
      await this.deploy(fresh);
      return;
    }
    this.showRespawn();
  }

  /**
   * (05-b stress mode) Replaces the mission with a prepared one (e.g. generated bot lives, whose
   * truth and snapshots are already known) and opens the respawn screen.
   */
  async adoptMission(state: MissionState, snapshots?: SnapshotStore): Promise<void> {
    await this.newMission({ deploy: false });
    this.respawn?.destroy();
    this.respawn = null;
    this.mission = state;
    if (snapshots) this.snapshots = snapshots;
    this.reachedTick = state.lanes.reduce((m, l) => Math.max(m, l.recordedTo), 0);
    this.saveMission();
    this.showRespawn();
  }

  async continueMission(): Promise<void> {
    if (this.flow.kind !== 'title') return;
    if (this.mission.inProgress && (await this.recover())) return;
    this.a.ui.hideScreens();
    this.go({ type: 'continue', completed: !!this.mission.completed });
    if (this.mission.completed) {
      this.showComplete();
      return;
    }
    // Snapshots aren't persisted: re-derive the battle from tick 0 in the background. This also
    // finishes a resolve the last session didn't get to.
    this.startResolve(null, 'max');
    this.showRespawn();
  }

  // ---------- Respawn → deploy ----------

  options(): SpawnOption[] {
    return deriveSpawnOptions(
      this.a.map,
      this.mission.soldiers,
      this.mission.lanes,
      spawnRules(this.tuning),
      this.mission.captureTruth ?? [],
      this.mission.lossTruth,
    ).filter(
      (option) => option.kind === 'new' || !this.a.party || this.a.party.owns(option.soldierId),
    );
  }

  /** Autopilot must wait for the party's spawn grant and the next shared history. */
  get canAutopilotDeploy(): boolean {
    return (
      this.flow.kind === 'respawn' &&
      !this.resolving &&
      (!this.a.party || (this.a.party.ready && !this.a.party.waiting))
    );
  }

  get autopilotSeat(): string {
    return this.a.party?.seat ?? '';
  }

  /** (PHASE11) The money in the current truth ([D51]), optionally with a not-yet-recorded life. */
  ledger(pending?: LedgerInput['pending']): Ledger {
    return buildLedger({
      map: this.a.map,
      tuning: this.tuning,
      soldiers: this.mission.soldiers,
      lanes: this.mission.lanes,
      captures: this.mission.captureTruth ?? [],
      ...(this.mission.lossTruth ? { losses: this.mission.lossTruth } : {}),
      ...(pending ? { pending } : {}),
    });
  }

  /** (PHASE27) Who you get when you can't have what you picked: always free ([D18]). */
  get freeRole(): RoleId {
    return freeRole(this.a.map.roles);
  }

  /**
   * (PHASE11) The role a new soldier at `entryTick` deploys as: the picked role if the money
   * available then covers it ([Q30]), else the free class ([D18]; quick redeploy relies on it).
   */
  affordableRole(
    entryTick: Tick,
    roleId: RoleId = this.roleId,
    pending?: LedgerInput['pending'],
  ): RoleId {
    const open = this.a.map.roles; // (PHASE27) the classes as configured, and the vehicles
    if (open && !open.includes(roleId)) return this.freeRole;
    const l = this.ledger(pending);
    if (reservesLeft(l, roleId) > 0) return roleId; // (PHASE14) a free reserve ([D117])
    return canAfford(l, entryTick, roleCost(roleId, this.tuning)) ? roleId : this.freeRole;
  }

  /**
   * (PHASE25) A new soldier's option as the role they'd deploy as ([D211], [D212]): its own
   * entry tick and arrival ticket. A role that can't arrive there falls back to a Rifleman.
   */
  arrivalFor(option: SpawnOption, roleId: RoleId = this.roleId): SpawnOption {
    if (option.kind !== 'new') return option;
    const plan = (r: RoleId) =>
      optionForRole(
        this.a.map,
        option,
        this.mission.soldiers,
        spawnRules(this.tuning),
        r,
        this.mission.captureTruth ?? [],
      );
    const role = this.affordableRole(option.entryTick, roleId);
    return plan(role) ?? plan(this.freeRole) ?? option;
  }

  /** Deploys a spawn option from the respawn screen. */
  async deploy(option: SpawnOption): Promise<void> {
    if (this.flow.kind !== 'respawn') return;
    if (this.a.party) {
      this.a.party.choose(
        option,
        option.kind === 'new' ? this.affordableRole(option.entryTick) : DEFAULT_ROLE,
      );
      return;
    }
    await this.deployNow(option);
  }

  async deployWithParty(deployment: PartyDeployment): Promise<void> {
    if (this.flow.kind !== 'respawn') {
      deployment.finish(0, null);
      return;
    }
    await this.deployNow(deployment.option, deployment);
  }

  private async deployNow(option: SpawnOption, deployment?: PartyDeployment): Promise<void> {
    this.cancelResolve();
    this.respawn?.destroy();
    this.respawn = null;
    this.go({ type: 'deploy', option });
    await this.prepare(option, deployment);
  }

  /** (06-c) The option R / Space would deploy now, or null when quick redeploy isn't possible. */
  quickRedeployOption(): SpawnOption | null {
    if (!canQuickRedeploy(this.flow)) return null;
    return quickRedeployOption(this.options(), this.lastSpawnPointId);
  }

  /**
   * (06-c) Quick redeploy (R / Space): a new soldier at the last-used spawn point's next slot,
   * from the death beat (cutting it short, no respawn screen) or from the respawn screen.
   * Returns false when it isn't possible right now.
   */
  async quickRedeploy(): Promise<boolean> {
    if (this.a.party && this.flow.kind !== 'respawn') return false;
    const option = this.quickRedeployOption();
    if (!option) return false;
    if (this.flow.kind === 'respawn') {
      await this.deploy(option);
      return true;
    }
    // Death beat: the attempt is already folded and saved; the scrubber is running.
    this.beatTimer?.();
    this.beatTimer = null;
    this.a.ui.showCaption(null);
    this.a.battle.stop();
    this.cancelResolve();
    this.go({ type: 'deploy', option });
    await this.prepare(option);
    return true;
  }

  /** Snapshot ≤ lead-in start, headless fast-forward, then the countdown on screen. */
  private async prepare(picked: SpawnOption, deployment?: PartyDeployment): Promise<void> {
    // (PHASE25, [D211]) The picked role's own arrival: a vehicle takes the next vehicle slot, a
    // soldier a seat; a role that can't arrive here deploys as a Rifleman.
    const option = deployment ? picked : this.arrivalFor(picked);
    this.lastSpawnPointId =
      option.kind === 'new'
        ? option.spawnPointId
        : (this.mission.soldiers.find((r) => r.id === option.soldierId)?.spawnPointId ??
          this.lastSpawnPointId);
    const rules = spawnRules(this.tuning);
    const start = leadInStart(option, rules);
    const ffTarget = deployment?.catchUpTo() ?? Math.max(0, start);
    const controlTick = option.kind === 'new' ? option.entryTick : option.resumeTick;
    const hold = deployment?.together
      ? Math.max(0, secondsToTicks(3) - (controlTick - ffTarget))
      : Math.max(0, -start - ffTarget);
    const snap = deployment ? null : this.snapshots.nearestValidSnapshot(ffTarget);
    const from: AttemptFrom = snap ? { kind: 'snapshot', snapshot: snap } : { kind: 'start' };
    const sp =
      option.kind === 'new'
        ? this.a.map.spawnPoints.find((p) => p.id === option.spawnPointId)
        : undefined;
    const affordable = option.kind === 'new' ? this.affordableRole(option.entryTick) : DEFAULT_ROLE;
    const role = !sp || canArriveAs(sp, affordable) ? affordable : this.freeRole;
    const live: LiveSpec =
      deployment?.live ??
      (option.kind === 'new'
        ? {
            mode: 'new',
            soldierId: nextSoldierId(this.mission.soldiers),
            spawnPointId: option.spawnPointId,
            entryTick: option.entryTick,
            ...(role !== DEFAULT_ROLE ? { roleId: role } : {}),
            ...(option.arrival ? { arrival: option.arrival } : {}),
          }
        : { mode: 'resume', soldierId: option.soldierId, controlFromTick: option.resumeTick });

    const ffTicks = ffTarget - (snap?.tick ?? 0);
    if (this.spinnerFor(ffTicks)) {
      this.a.ui.showBusy(true);
      await this.yieldFrame();
    }
    const ff0 = this.a.clock.nowMs?.();
    const local = this.a.localCompanions?.(this, live, deployment);
    if (local && deployment) {
      deployment.addCompanions?.(local.lives);
      const input = local.input;
      local.input = (world, id, view) => {
        const next = input(world, id, view);
        if (next) deployment.companionInput?.(id, world.state.tick, next);
        return next;
      };
      const end = local.end;
      local.end = (id, tick) => {
        end?.(id, tick);
        deployment.companionEnd?.(id, tick);
      };
      const replenish = local.replenish;
      if (replenish)
        local.replenish = (attempt) => {
          const plans = replenish(attempt);
          if (plans.length) deployment.addCompanions?.(plans);
          return plans;
        };
    }
    const attempt = startAttempt({
      map: this.a.map,
      tuning: this.tuning,
      soldiers: deployment?.history.soldiers ?? this.mission.soldiers,
      attempt: (deployment?.history.attemptCount ?? this.mission.attemptCount) + 1,
      from,
      live,
      localCompanions: local,
      ...(deployment
        ? { party: deployment.simulation }
        : { snapshots: this.snapshots, tape: this.tape }),
    });
    if (deployment) {
      let target = ffTarget;
      while (attempt.tick < target && !attempt.isOver()) {
        attempt.runHeadless(Math.min(target, attempt.tick + 120));
        if (attempt.tick < target && !attempt.isOver()) await this.yieldFrame();
        target = Math.max(target, deployment.catchUpTo() ?? target);
      }
    } else attempt.runHeadless(ffTarget);
    if (ff0 !== undefined && ffTicks >= 120) {
      const k = (this.a.clock.nowMs!() - ff0) / ffTicks;
      this.ffMsPerTick = this.ffMsPerTick === null ? k : this.ffMsPerTick * 0.5 + k * 0.5;
    }
    // (05-a) A forward spawn's capture may no longer happen. Probe the rest of the way to the
    // entry tick on a copy first: if the point won't be ours, run the real attempt there so the
    // shift is seen (and folded into the truth) before the countdown, not at its end ([D23]).
    if (
      !deployment &&
      !attempt.isOver() &&
      live.mode === 'new' &&
      this.isCaptureSpawn(live.spawnPointId)
    ) {
      if (this.probeShifts(attempt, live)) attempt.runHeadless(live.entryTick);
    }
    this.a.ui.showBusy(false);

    const run = new LiveRun(
      attempt,
      option,
      hold,
      this.cameraHome(attempt, option),
      {
        onControl: (r) => this.onControl(r),
        onTick: (r) => this.onTick(r),
        onOver: (r) => this.onOver(r),
      },
      deployment,
    );
    run.money = () => this.liveMoney(run);
    if (attempt.isOver()) {
      // The fast-forward itself ended it: the choice was invalidated ("History shifted", [D23]),
      // or an echo finished the mission before the countdown (shown on the frozen field).
      if (attempt.overReason() !== 'historyShifted') {
        this.run = run;
        this.a.battle.start(run);
      }
      this.endAttempt(attempt, option, deployment);
      return;
    }
    this.run = run;
    this.go({ type: 'prepared' });
    // Make sure a mission save exists, so an in-progress autosave can be loaded ([D6]).
    this.saveMission();
    this.a.battle.start(run);
    deployment?.prepared();
    this.emit({ type: 'runStarted', run });
  }

  /**
   * (06-c) Show the spinner for a fast-forward of `ticks`? Only if it's estimated to take longer
   * than the threshold (default 150 ms), from the measured cost of earlier fast-forwards. Without
   * a clock to measure with, the old tick-count rule.
   */
  private spinnerFor(ticks: number): boolean {
    if (!this.a.clock.nowMs) return ticks > SPINNER_TICKS;
    const threshold = this.a.options.spinnerThresholdMs?.() ?? DEFAULT_SPINNER_MS;
    return ticks * (this.ffMsPerTick ?? FF_MS_PER_TICK_GUESS) > threshold;
  }

  private isCaptureSpawn(spawnPointId: string): boolean {
    return this.a.map.spawnPoints.some((p) => p.id === spawnPointId && p.kind === 'capture');
  }

  /** Runs a throwaway copy of `attempt` to the live entry tick: does the deployment shift? */
  private probeShifts(attempt: Attempt, live: LiveSpec & { mode: 'new' }): boolean {
    const probe = startAttempt({
      map: this.a.map,
      tuning: this.tuning,
      soldiers: this.mission.soldiers,
      attempt: attempt.attemptNumber,
      from: { kind: 'snapshot', snapshot: attempt.takeSnapshot() },
      live,
      snapshots: new SnapshotStore(),
    });
    probe.runHeadless(live.entryTick);
    const shifted = probe.historyShifted !== null;
    probe.abandon();
    return shifted;
  }

  private cameraHome(attempt: Attempt, option: SpawnOption): Vec2 {
    const id = attempt.liveSoldierId!;
    const s = getSoldier(attempt.world, id);
    if (s?.alive) return { x: s.x, y: s.y };
    const pointId =
      option.kind === 'new'
        ? option.spawnPointId
        : this.mission.soldiers.find((r) => r.id === id)?.spawnPointId;
    const p = this.a.map.spawnPoints.find((sp) => sp.id === pointId) ?? this.a.map.spawnPoints[0];
    return p ? { ...p.position } : { x: this.a.map.width / 2, y: this.a.map.height / 2 };
  }

  // ---------- Live ----------

  private onControl(run: LiveRun): void {
    if (run !== this.run) return;
    // (PHASE19) The handoff: the sim takes over from the tape here. They should agree exactly;
    // if not, say where (a drifting re-simulation is what made replays disagree). HP isn't
    // compared: the glue sets it, and a bullet that lands differently is hidden state.
    const frame = this.tape.covers(run.tick) ? this.tape.viewAt(run.tick) : null;
    const drift = frame ? compareViews(frame, run.attempt.view(), 3, true) : null;
    if (drift) this.log(`Handoff at tick ${run.tick}: the sim differs from the tape: ${drift}`);
    resetForLife(this.policy, run.tick);
    this.go({ type: 'controlStarted' });
  }

  private onTick(run: LiveRun): void {
    if (run !== this.run || !run.attempt.inControl || run.ended) return;
    if (shouldSaveInProgress(this.policy, run.tick, 'tick')) this.saveInProgressNow('tick');
  }

  /** Autosave the life in progress now (interval, `visibilitychange`, `pagehide`). */
  saveInProgressNow(trigger: 'tick' | 'hidden' = 'hidden'): void {
    if (this.a.party) return;
    const run = this.run;
    if (!run || run.ended || !run.attempt.inControl) return;
    if (!shouldSaveInProgress(this.policy, run.tick, trigger)) return;
    const seg = run.attempt.liveSegmentSoFar();
    if (!seg) return;
    const companions = run.attempt.companionSegmentsSoFar().map(({ live, segment }) => ({
      soldierId: live.soldierId,
      ...(live.mode === 'new' ? { spawnPointId: live.spawnPointId, roleId: live.roleId } : {}),
      segmentSoFar: segment,
    }));
    const life: InProgressLife = {
      soldierId: run.liveId,
      mode: run.option.kind,
      attempt: run.attempt.attemptNumber,
      attemptFromTick: run.attempt.fromTick,
      segmentSoFar: seg,
      ...(companions.length ? { companions } : {}),
      ...(run.option.kind === 'new' ? { spawnPointId: run.option.spawnPointId } : {}),
      ...(run.attempt.live?.mode === 'new' && run.attempt.live.roleId
        ? { roleId: run.attempt.live.roleId }
        : {}),
      ...(run.attempt.live?.mode === 'new' && run.attempt.live.arrival
        ? { arrival: run.attempt.live.arrival }
        : {}),
    };
    markSaved(this.policy, run.tick);
    this.queue(async () => {
      const r = await this.saver.saveInProgress(life);
      if (!r.ok) this.log(`Autosave failed: ${r.message}`);
    });
  }

  private onOver(run: LiveRun): void {
    if (run !== this.run) return;
    this.endAttempt(run.attempt, run.option, run.deployment, run.steppedOut);
  }

  /**
   * (PHASE24, [D181]) Step out: stop playing the live soldier without dying. Their lane ends in
   * an O at this tick and they can be resumed later. Not in a shared (party) battle yet.
   */
  stepOut(): boolean {
    const run = this.run;
    if (!run || run.deployment) return false;
    return run.stepOut();
  }

  /** Dev tool: kill the live soldier. */
  devKill(): void {
    this.run?.requestKill();
  }

  // ---------- Attempt end ----------

  /** finish → addSegment → applyObservation → save → clear in-progress → (beat) → respawn. */
  private endAttempt(
    attempt: Attempt,
    option: SpawnOption,
    deployment?: PartyDeployment,
    steppedOut = false,
  ): void {
    if (deployment) {
      this.endPartyAttempt(attempt, deployment, steppedOut);
      return;
    }
    const over = attempt.overReason();
    const reason = steppedOut
      ? 'stepOut'
      : over === 'missionComplete' || over === 'historyShifted'
        ? over
        : 'death';
    const res = attempt.finish(steppedOut ? 'stepOut' : undefined);
    this.tape.splice(attempt.tapeFromTick, attempt.drainTape());
    this.keepTapeUntil = -1;
    const live = attempt.live!;
    this.mission.attemptCount = Math.max(this.mission.attemptCount, attempt.attemptNumber);
    if (res.liveSegment) {
      this.mission.soldiers = addSegment(
        this.mission.soldiers,
        {
          soldierId: live.soldierId,
          ...(option.kind === 'new' ? { spawnPointId: option.spawnPointId } : {}),
          ...(live.mode === 'new' && live.roleId ? { roleId: live.roleId } : {}),
          ...(live.mode === 'new' && live.arrival ? { arrival: live.arrival } : {}),
        },
        res.liveSegment,
      );
    }
    for (const { live: companion, segment } of res.companionSegments) {
      this.mission.soldiers = addSegment(this.mission.soldiers, companion, segment);
    }
    const changes = this.fold(res.observation);
    this.pendingChanges = changes;
    this.pendingCaptureChanges = this.lastCaptureChanges;
    this.reachedTick = res.observation.toTick;
    if (reason === 'missionComplete' && res.observation.missionComplete) {
      const mc = res.observation.missionComplete;
      this.mission.completed = {
        attempt: attempt.attemptNumber,
        tick: mc.tick,
        bySoldierId: mc.bySoldierId,
      };
    }
    delete this.mission.inProgress;
    this.saveMission();
    this.emit({
      type: 'attemptEnded',
      observation: res.observation,
      changes,
      captureChanges: this.lastCaptureChanges,
    });

    const ran = this.run;
    this.run = null;
    if (reason === 'historyShifted') {
      if (ran) this.a.battle.stop();
      this.go({ type: 'attemptEnded', reason });
      this.startResolve(res.endSnapshot);
      this.showRespawn();
      return;
    }
    this.go({ type: 'attemptEnded', reason });
    const complete = reason === 'missionComplete';
    // (PHASE24) Stepping out isn't a death: no KIA.
    this.a.ui.showCaption(complete ? 'complete' : reason === 'stepOut' ? null : 'kia');
    // The scrubber starts at once, during the beat ([D23]).
    if (!complete) this.startResolve(res.endSnapshot);
    const beat = complete
      ? this.tuning.deathBeatSeconds
      : (this.a.options.deathBeatSeconds?.() ?? this.tuning.deathBeatSeconds);
    this.beatTimer = this.a.clock.after(beat * 1000, () => {
      this.beatTimer = null;
      this.a.ui.showCaption(null);
      this.a.battle.stop();
      this.go({ type: 'beatDone' });
      if (complete) this.showComplete();
      else this.showRespawn();
    });
  }

  private partyHistory: { state: MissionState; frames?: TapeFrame[] } | undefined;

  /** Live attempts finish on their pinned history. Planning sees the host's latest revision. */
  applyPartyHistory(state: MissionState, frames?: TapeFrame[]): void {
    this.partyHistory = { state, frames };
    if (this.flow.kind === 'respawn' || state.completed) this.refreshPartyHistory();
  }

  private refreshPartyHistory(): void {
    const update = this.partyHistory;
    if (!update) return;
    this.partyHistory = undefined;
    const prior = this.mission.lanes;
    this.mission = update.state;
    if (update.frames) this.tape.splice(0, update.frames);
    const changes = prior.flatMap((lane) => {
      const after = this.mission.lanes.find((next) => next.soldierId === lane.soldierId)?.end;
      return after && after.kind !== lane.end.kind
        ? [{ soldierId: lane.soldierId, before: lane.end, after }]
        : [];
    });
    this.rescues += changes.filter(isRescue).length;
    if (this.mission.completed && update.frames && this.flow.kind !== 'complete') {
      this.teardown();
      this.flow = { kind: 'complete' };
      this.showComplete();
    } else {
      this.respawn?.update({
        soldiers: this.mission.soldiers,
        lanes: this.mission.lanes,
        captures: this.mission.captureTruth ?? [],
        attemptsPlayed: this.mission.attemptCount,
        changes,
        options: this.options(),
        economy: this.ledger(),
      });
    }
  }

  private endPartyAttempt(
    attempt: Attempt,
    deployment: PartyDeployment,
    steppedOut: boolean,
  ): void {
    const result = attempt.finish(steppedOut ? 'stepOut' : undefined);
    this.tape.splice(attempt.tapeFromTick, attempt.drainTape());
    this.reachedTick = result.observation.toTick;
    this.emit({
      type: 'attemptEnded',
      observation: result.observation,
      changes: [],
      captureChanges: [],
    });
    this.run = null;
    deployment.finish(attempt.tick, result.liveSegment, result.companionSegments);
    if (result.historyShifted) {
      this.a.battle.stop();
      this.go({ type: 'attemptEnded', reason: 'historyShifted' });
      this.refreshPartyHistory();
      if (this.flow.kind === 'respawn') this.showRespawn();
      return;
    }
    this.go({ type: 'attemptEnded', reason: steppedOut ? 'stepOut' : 'death' });
    if (!steppedOut && attempt.overReason() !== 'missionComplete') this.a.ui.showCaption('kia');
    this.beatTimer = this.a.clock.after(50, () => {
      this.beatTimer = null;
      this.a.ui.showCaption(null);
      this.a.battle.stop();
      this.go({ type: 'beatDone' });
      this.refreshPartyHistory();
      if (this.flow.kind === 'respawn') this.showRespawn();
    });
  }

  /**
   * (PHASE11) The HUD's money: the truth with what this attempt has seen so far folded in
   * (captures, losses), plus the live soldier's own purchase.
   */
  private liveMoney(run: LiveRun): { balance: number; rate: number } | null {
    if (!this.tuning.economy.enabled) return null;
    const a = run.attempt;
    const so = a.worldSoFar();
    const live = a.live;
    const tick = Math.max(0, a.tick);
    const pending = [live, ...a.localLives].flatMap((life) =>
      life?.mode === 'new' ? [{ tick: life.entryTick, roleId: life.roleId ?? DEFAULT_ROLE }] : [],
    );
    const l = buildLedger({
      map: this.a.map,
      tuning: this.tuning,
      soldiers: this.mission.soldiers,
      lanes: this.mission.lanes,
      captures: applyCaptureObservation(this.mission.captureTruth ?? [], so).captures,
      losses: applyLossObservation(this.mission.lossTruth, so),
      pending,
    });
    return { balance: balanceAt(l, tick), rate: rateAt(l, tick) };
  }

  /** Folds an observation into the truth; returns the lane changes. */
  private fold(obs: AttemptObservation): LaneChange[] {
    const { lanes, changes } = applyObservation(this.mission.lanes, this.mission.soldiers, obs);
    this.mission.lanes = lanes;
    const caps = applyCaptureObservation(this.mission.captureTruth ?? [], obs);
    if (caps.captures.length > 0 || this.mission.captureTruth !== undefined) {
      this.mission.captureTruth = caps.captures;
    }
    this.lastCaptureChanges = caps.changes;
    // (PHASE11) Enemy losses and lost points ([D53], [Q25]).
    const hasLosses = (obs.enemyLosses?.length ?? 0) + (obs.pointLosses?.length ?? 0) > 0;
    if (hasLosses || this.mission.lossTruth !== undefined) {
      this.mission.lossTruth = applyLossObservation(this.mission.lossTruth, obs);
    }
    this.rescues += changes.filter(isRescue).length;
    this.lastObservation = obs;
    return changes;
  }

  // ---------- Background resolve ([D23]) ----------

  /**
   * Starts the scrubber from a snapshot (null = from tick 0, after a reload). Paced by the
   * `game.resolveSpeed` setting, or flat out with `'max'`.
   */
  private startResolve(from: WorldSnapshot | null, speed: 'setting' | 'max' = 'setting'): void {
    this.cancelResolve();
    const target = this.mission.soldiers.reduce((m, r) => Math.max(m, recordedTo(r)), 0);
    const fromTick = from?.tick ?? 0;
    if (this.mission.soldiers.length === 0 || fromTick >= target) return;
    const pace = speed === 'max' ? null : this.a.options.resolvePace(target - fromTick);
    const attempt = this.mission.attemptCount;
    this.resolve = { attempt, fromTick, snaps: [] };
    this.resolvedUntil = fromTick;
    const job = this.a.resolver.start(
      {
        mapId: this.a.map.id,
        tuning: this.tuning,
        soldiers: this.mission.soldiers,
        attempt,
        from,
        pace,
      },
      {
        onProgress: (obs, snaps, frames) => {
          if (this.resolveJob !== job) return;
          this.appendResolved(frames);
          this.resolve!.snaps.push(...snaps);
          this.onResolved(obs, false);
        },
        onDone: (obs, snaps, frames) => {
          if (this.resolveJob !== job) return;
          this.appendResolved(frames);
          this.resolve!.snaps.push(...snaps);
          this.onResolved(obs, true);
          this.commitResolve(obs.toTick);
          this.resolveJob = null;
          this.resolvedUntil = null;
          this.saveMission();
        },
        onError: (msg) => {
          if (this.resolveJob !== job) return;
          this.log(`Resolve failed: ${msg}`);
          this.resolveJob = null;
          this.resolve = null;
          this.resolvedUntil = null;
          this.respawn?.update({ resolvedUntil: null });
          this.emit({ type: 'resolveFailed', message: msg });
        },
      },
    );
    this.resolveJob = job;
  }

  private onResolved(obs: AttemptObservation, done: boolean): void {
    const changes = this.fold(obs);
    this.resolvedUntil = done ? null : obs.toTick;
    if (this.respawn) {
      this.respawn.update({
        lanes: this.mission.lanes,
        changes,
        options: this.options(),
        resolvedUntil: this.resolvedUntil,
        objectiveComplete: this.objectiveComplete(),
        captures: this.mission.captureTruth ?? [],
        captureChanges: this.lastCaptureChanges,
        economy: this.ledger(),
      });
    } else {
      this.pendingChanges = [...this.pendingChanges, ...changes];
      this.pendingCaptureChanges = [...this.pendingCaptureChanges, ...this.lastCaptureChanges];
    }
    if (canQuickRedeploy(this.flow)) this.updateQuickHint();
    this.emit({ type: 'resolveProgress', observation: obs, done });
  }

  /** Stops the scrubber, keeping what it resolved and the snapshots it made so far. */
  private cancelResolve(): void {
    if (!this.resolveJob) return;
    this.resolveJob.cancel();
    this.resolveJob = null;
    if (this.resolvedUntil !== null) this.commitResolve(this.resolvedUntil);
    this.resolvedUntil = null;
    this.saveMission();
  }

  private commitResolve(toTick: Tick): void {
    const r = this.resolve;
    this.resolve = null;
    if (!r) return;
    for (const s of r.snaps) if (s.tick <= toTick) this.snapshots.stage(s);
    this.snapshots.commit({ attempt: r.attempt, fromTick: r.fromTick, toTick });
  }

  get resolving(): boolean {
    return this.resolveJob !== null;
  }

  // ---------- Reload recovery ([D6]) ----------

  /**
   * Re-simulates the interrupted attempt from tick 0 with the partial segment as that soldier's
   * tail, finishes it as 'suspended', then goes straight into that soldier's resume lead-in.
   * Returns false (and drops the in-progress life) if it can't be resumed.
   */
  private async recover(): Promise<boolean> {
    const life = this.mission.inProgress;
    if (!life) return false;
    delete this.mission.inProgress;
    this.a.ui.hideScreens();
    this.a.ui.showBusy(true);
    await this.yieldFrame();
    try {
      const seg = life.segmentSoFar;
      let soldiers = addSegment(
        this.mission.soldiers,
        {
          soldierId: life.soldierId,
          ...(life.mode === 'new'
            ? { spawnPointId: life.spawnPointId ?? this.nearestSpawn(seg.waypoints[0]) }
            : {}),
          ...(life.mode === 'new' && life.roleId ? { roleId: life.roleId } : {}),
          ...(life.mode === 'new' && life.arrival ? { arrival: life.arrival } : {}),
        },
        seg,
      );
      for (const { segmentSoFar, ...companion } of life.companions ?? []) {
        soldiers = addSegment(soldiers, companion, segmentSoFar);
      }
      const attempt = startAttempt({
        map: this.a.map,
        tuning: this.tuning,
        soldiers,
        attempt: life.attempt,
        from: { kind: 'start' },
        live: null,
        snapshots: this.snapshots,
      });
      attempt.runHeadless(seg.endTick);
      const res = attempt.finish('suspended');
      this.mission.soldiers = soldiers;
      this.mission.attemptCount = Math.max(this.mission.attemptCount, life.attempt);
      this.pendingChanges = this.fold(res.observation);
      this.pendingCaptureChanges = this.lastCaptureChanges;
      this.reachedTick = res.observation.toTick;
      this.saveMission();
      const option = this.options().find(
        (o) => o.kind === 'resume' && o.soldierId === life.soldierId,
      );
      this.a.ui.showBusy(false);
      if (!option) {
        this.log(`Reload: ${life.soldierId} can't be resumed`);
        return false;
      }
      this.go({ type: 'recover', option });
      await this.prepare(option);
      return true;
    } catch (e) {
      this.a.ui.showBusy(false);
      this.log(`Reload recovery failed: ${String(e)}`);
      this.saveMission();
      return false;
    }
  }

  private nearestSpawn(p: Vec2 | undefined): string {
    const pts = this.a.map.spawnPoints;
    if (!p) return pts[0]!.id;
    let best = pts[0]!;
    for (const sp of pts) {
      if (
        Math.hypot(sp.position.x - p.x, sp.position.y - p.y) <
        Math.hypot(best.position.x - p.x, best.position.y - p.y)
      ) {
        best = sp;
      }
    }
    return best.id;
  }

  // ---------- Screens ----------

  private objectiveComplete(): boolean {
    return !!this.mission.completed || this.mission.lanes.some((l) => l.end.kind === 'complete');
  }

  private showRespawn(): void {
    this.respawn?.destroy();
    const options = this.options();
    const notice = this.flow.kind === 'respawn' ? this.flow.notice : null;
    this.respawn = this.a.ui.showRespawn(
      {
        map: this.a.map,
        soldiers: this.mission.soldiers,
        lanes: this.mission.lanes,
        options,
        changes: this.pendingChanges,
        captures: this.mission.captureTruth ?? [],
        captureChanges: this.pendingCaptureChanges,
        attemptsPlayed: this.mission.attemptCount,
        reachedTick: this.reachedTick,
        objectiveComplete: this.objectiveComplete(),
        resolvedUntil: this.resolvedUntil,
        reveal: revealOptions(this.tuning), // (06-b) revealed map
        roleId: this.roleId, // (07-c) role picker
        ...(this.a.map.roles ? { roles: this.a.map.roles } : {}), // (PHASE14) [D120]
        // (PHASE12-c) Opens on the quick-redeploy choice: DEPLOY is one tap back in.
        preferred: quickRedeployOption(options, this.lastSpawnPointId),
        economy: this.ledger(), // (PHASE11) money
        tuning: this.tuning, // (POC) in-world respawn replays the battle
        tape: this.tape, // (PHASE19) the respawn view plays the tape
        onRole: (r) => {
          this.roleId = r;
        },
      },
      (o) => void this.deploy(o),
      notice,
    );
    this.pendingChanges = [];
    this.pendingCaptureChanges = [];
    this.emit({ type: 'respawnShown', options });
  }

  stats(): MissionStats {
    return {
      battleTicks: this.mission.completed?.tick ?? this.reachedTick ?? 0,
      soldiersUsed: this.mission.soldiers.length,
      rescues: this.rescues,
      attempts: this.mission.attemptCount,
    };
  }

  performanceFrames(): readonly TapeFrame[] {
    const run = this.run;
    if (!run || run.ended) return this.tape.all();
    const from = run.attempt.tapeFromTick;
    return [
      ...this.tape.all().filter((frame) => frame.tick < from),
      ...run.attempt.performanceFrames().filter((frame) => frame.tick >= from),
    ];
  }

  private showComplete(): void {
    this.a.ui.showComplete(this.stats(), () => void this.playAgain(), {
      mission: this.mission,
      tuning: this.tuning,
      map: this.a.map,
      rescues: this.rescues,
      tape: this.tape,
    });
  }

  /** Mission complete → "Play again": clears the save, back to the first respawn screen. */
  async playAgain(): Promise<void> {
    if (this.flow.kind !== 'complete') return;
    await this.newMission();
  }

  // ---------- Saving ----------

  private saveMission(): void {
    if (this.a.party) return;
    const state: MissionState = { ...this.mission };
    const stats = { rescues: this.rescues, reachedTick: this.reachedTick };
    this.queue(async () => {
      const r = await this.saver.save(state);
      if (!r.ok) this.log(`Save failed: ${r.message}`);
      await this.a.store.set(this.statsKey(), JSON.stringify(stats));
      await this.saveTape();
      this.emit({ type: 'saved' });
    });
  }

  private statsKey(): string {
    return `${this.saver.keys.prefix}stats`;
  }

  /** App-level extras next to the mission save: rescue count and last battle time reached. */
  // ---------- (PHASE19) the tape in the save ----------

  private tapeKey(): string {
    return `${this.saver.keys.prefix}tape`;
  }

  /** Saves the tape (deflated) when it changed since the last save. */
  private async saveTape(): Promise<void> {
    const sig = `${this.tape.rev}:${this.tape.length}:${this.tape.start}:${this.tape.end}`;
    if (sig === this.tapeSaved || this.tape.length === 0) return;
    this.tapeSaved = sig;
    const frames = this.tape.all();
    await this.a.store.set(this.tapeKey(), await packJson({ v: 1, frames }));
  }

  /** Loads the saved tape; false if there is none (or it can't be read). */
  private async loadTape(): Promise<boolean> {
    try {
      const raw = await this.a.store.get(this.tapeKey());
      if (!raw) return false;
      const t = await unpackJson<{ v: number; frames: TapeFrame[] }>(raw);
      if (t.v !== 1 || !Array.isArray(t.frames) || t.frames.length === 0) return false;
      this.tape = new Tape(t.frames);
      this.keepTapeUntil = this.tape.end ?? -1;
      this.tapeSaved = `${this.tape.rev}:${this.tape.length}:${this.tape.start}:${this.tape.end}`;
      return true;
    } catch (e) {
      this.log(`Tape unreadable (${String(e)})`);
      return false;
    }
  }

  /** A resolve pass's frames: what played stays (see `keepTapeUntil`), the rest extends it. */
  private appendResolved(frames: TapeFrame[]): void {
    const keep = this.keepTapeUntil;
    this.tape.append(keep < 0 ? frames : frames.filter((f) => f.tick > keep));
  }

  private async loadStats(): Promise<void> {
    try {
      const raw = await this.a.store.get(this.statsKey());
      const v = raw ? (JSON.parse(raw) as { rescues?: unknown; reachedTick?: unknown }) : null;
      if (typeof v?.rescues === 'number') this.rescues = v.rescues;
      if (typeof v?.reachedTick === 'number') this.reachedTick = v.reachedTick;
    } catch {
      // stats are cosmetic; a fresh count is fine
    }
  }

  private queue(job: () => Promise<void>): void {
    this.saveChain = this.saveChain.then(job).catch((e) => this.log(`Save error: ${String(e)}`));
  }

  /** Resolves once every queued save has been written. */
  flushSaves(): Promise<void> {
    return this.saveChain;
  }

  // ---------- Misc ----------

  /** Stops whatever is running (battle, resolve, beat) without saving a life in progress. */
  private teardown(): void {
    this.beatTimer?.();
    this.beatTimer = null;
    this.a.ui.showCaption(null);
    this.a.ui.showBusy(false);
    if (this.resolveJob) {
      this.resolveJob.cancel();
      this.resolveJob = null;
      this.resolve = null;
      this.resolvedUntil = null;
    }
    if (this.run) {
      this.run.attempt.abandon();
      this.run = null;
    }
    this.a.battle.stop();
    this.respawn?.destroy();
    this.respawn = null;
  }

  dispose(): void {
    this.teardown();
  }

  private go(e: FlowEvent): void {
    try {
      this.flow = transition(this.flow, e);
    } catch (err) {
      if (err instanceof FlowError) this.log(err.message);
      throw err;
    }
    this.updateQuickHint();
    this.emit({ type: 'flow', state: this.flow });
  }

  /** (06-c) Keeps the "R / Space: redeploy" hint in step with the flow and the options. */
  private updateQuickHint(): void {
    this.a.ui.showQuickRedeploy?.(this.quickRedeployOption());
  }

  private emit(e: GameEvent): void {
    this.a.onEvent?.(e);
  }

  private log(msg: string): void {
    this.a.log?.(msg);
  }

  private yieldFrame(): Promise<void> {
    return new Promise((resolve) => this.a.clock.after(16, resolve));
  }
}

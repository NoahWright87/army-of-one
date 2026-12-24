/**
 * One deployed life on screen: wraps the attempt runner with the deploy lead-in ([D5], [D25]),
 * including the frozen pre-battle hold for lead-ins that would start before tick 0. The battle
 * scene (or a headless host) calls `step(input)` once per fixed sim step with the input read
 * that tick; this decides whether the world advances and when control begins.
 *
 * Countdown: `hold + attempt.leadInTicksLeft()` ticks; it reaches 0 exactly when the next step
 * applies input, so the input held at that moment acts on that very tick.
 */
import type { ArrivalTicket, SoldierId, SpawnOption, RoleId } from '../contracts/mission';
import type { PendingEchoArrival } from '../sim/recording/echo-controller';
import type { RideView } from '../render/run-in';
import type { Attempt } from '../sim/attempt';
import { damageSoldier } from '../sim/combat/damage';
import { TICKS_PER_SECOND, type Tick } from '../sim/core/time';
import type { Vec2 } from '../sim/core/vec';
import type { SoldierInput } from '../sim/entities/soldier';
import type { PartyDeployment } from './multiplayer/battle';
import type { WorldView } from '../sim/view';

/** How long the countdown keeps reporting 0 ("GO") after control starts. */
const GO_TICKS = TICKS_PER_SECOND;

export interface LiveRunHooks {
  /** The countdown hit zero: the next step applies the player's input. */
  onControl(run: LiveRun): void;
  /** After every simulated tick (autosave). */
  onTick(run: LiveRun): void;
  /** The attempt is over (death, mission complete, history shifted). Called once. */
  onOver(run: LiveRun): void;
}

export class LiveRun {
  readonly liveId: SoldierId;
  private holdLeft: Tick;
  private over = false;
  private controlFired = false;
  private goTicks = 0;
  private killRequested = false;
  private stepped = false;
  private cached: WorldView | null = null;
  /** (PHASE11) The money at the current tick, for the HUD; null/absent = economy off. */
  money?: () => { balance: number; rate: number } | null;
  /** Optional controller for this live input stream. Null requests the normal Step out action. */
  drive?: (run: LiveRun) => SoldierInput | null;
  drivenInput: SoldierInput | null = null;
  drivenPointer: Vec2 | null = null;

  /** (PHASE13-d) Echoes still to spawn, for their run-ins ([D112]). */
  arrivals(): readonly PendingEchoArrival[] {
    return this.attempt.echoes.pendingArrivals();
  }

  /** (PHASE25) Every ride at the spawn points, the live soldier's too ([D211]). */
  rides(): RideView[] {
    const out: RideView[] = this.attempt.echoes.rides();
    const mine = this.liveArrival();
    const t = mine?.arrival;
    if (mine && t?.ride !== undefined) {
      const ride = {
        spawnPointId: mine.spawnPointId,
        ride: t.ride,
        rideTick: t.rideTick ?? mine.entryTick,
        ...(t.seat === undefined ? { vehicleRoleId: this.previewRoleId } : {}),
      };
      if (!out.some((r) => r.spawnPointId === ride.spawnPointId && r.ride === ride.ride))
        out.push(ride);
    }
    return out;
  }

  /** (PHASE25) The live soldier's arrival ticket, if they're a new soldier with one. */
  liveArrival(): { spawnPointId: string; entryTick: number; arrival: ArrivalTicket } | null {
    const live = this.attempt.live;
    if (live?.mode !== 'new' || !live.arrival) return null;
    return { spawnPointId: live.spawnPointId, entryTick: live.entryTick, arrival: live.arrival };
  }

  /** Selected sculpt for the pre-spawn run-in; no simulation behavior changes. */
  get previewRoleId(): RoleId {
    const live = this.attempt.live;
    if (live?.mode === 'new') return live.roleId ?? 'rifleman';
    return (
      this.attempt.world.state.soldiers.find((s) => s.id === this.liveId)?.roleId ?? 'rifleman'
    );
  }

  constructor(
    readonly attempt: Attempt,
    readonly option: SpawnOption,
    /** Frozen pre-battle hold before the world starts at tick 0 ([D25]). */
    readonly holdTicks: Tick,
    /** Where the camera sits until the soldier exists (its spawn point). */
    readonly cameraHome: Vec2,
    private readonly hooks: LiveRunHooks,
    readonly deployment?: PartyDeployment,
  ) {
    this.liveId = attempt.liveSoldierId!;
    this.holdLeft = holdTicks;
  }

  get ended(): boolean {
    return this.over;
  }

  /** In the frozen pre-battle hold: the world shows tick 0 and doesn't advance. */
  get holding(): boolean {
    return this.holdLeft > 0;
  }

  /** The next `step` applies its input to the live soldier. */
  get willHonorInput(): boolean {
    return !this.over && this.holdLeft === 0 && this.attempt.inControl;
  }

  /** Ticks left in the countdown (0 = GO, lingers ~1 s), or null when none is shown. */
  countdown(): number | null {
    if (this.over || this.deployment?.canStart() === false) return null;
    if (!this.willHonorInput) return this.holdLeft + this.attempt.leadInTicksLeft();
    return this.goTicks < GO_TICKS ? 0 : null;
  }

  /** (PHASE24) The player stepped out of this soldier ([D181]): it ended alive, on purpose. */
  get steppedOut(): boolean {
    return this.stepped;
  }

  /**
   * (PHASE24, [D181]) Stops playing this soldier now, alive: the run ends at the current tick
   * and its recording ends there (an O). Only while in control; returns whether it happened.
   */
  stepOut(): boolean {
    if (!this.willHonorInput || !this.attempt.liveSoldier()?.alive) return false;
    this.over = true;
    this.stepped = true;
    this.hooks.onOver(this);
    return true;
  }

  /** Dev tool (`K`): the live soldier dies before the next step. Ignored during the lead-in. */
  requestKill(): void {
    this.killRequested = true;
  }

  /** One fixed step. Returns true if the world advanced a tick. */
  step(input: SoldierInput): boolean {
    if (this.over || this.deployment?.canStart() === false) return false;
    // An incoming player waits on the active branch's clock during the lead-in.
    const frontier = this.deployment?.catchUpTo();
    if (!this.willHonorInput && frontier != null && this.tick >= frontier) return false;
    if (this.holdLeft > 0) {
      this.holdLeft--;
      this.checkControl();
      return false;
    }
    if (this.killRequested && this.attempt.inControl) {
      this.killRequested = false;
      const s = this.attempt.liveSoldier();
      if (s?.alive) damageSoldier(this.attempt.world, s, s.hp + 1000, undefined, 'dev');
    }
    if (this.willHonorInput && this.drive) {
      const next = this.drive(this);
      if (next === null && this.stepOut()) return false;
      if (next) input = this.drivenInput = next;
    }
    if (this.willHonorInput) this.deployment?.input(this.tick, input);
    const r = this.attempt.step(input);
    this.cached = null;
    if (this.controlFired) this.goTicks++;
    this.checkControl();
    this.hooks.onTick(this);
    if (r.over && !this.over) {
      this.over = true;
      this.hooks.onOver(this);
    }
    return true;
  }

  /** The world as drawn. During the hold a new soldier isn't on the field yet ([D25]). */
  view(): WorldView {
    if (this.cached) return this.cached;
    const v = this.attempt.view();
    if (this.holdLeft > 0 && this.option.kind === 'new') {
      v.soldiers = v.soldiers.filter(
        (s) =>
          s.id !== this.liveId &&
          !((this.deployment?.together || this.attempt.localLives.length > 0) && s.teammate),
      );
    }
    this.cached = v;
    return v;
  }

  get tick(): Tick {
    return this.attempt.tick;
  }

  private checkControl(): void {
    if (!this.controlFired && this.willHonorInput) {
      this.controlFired = true;
      this.hooks.onControl(this);
    }
  }
}

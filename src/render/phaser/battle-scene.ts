import Phaser from 'phaser';
import type { EmoteId } from '../../contracts/mission';
import { advance, catchUpCap, createFixedStepper, type FixedStepper } from '../../app/fixed-step';
import { hashState } from '../../sim/core/hash';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import { getView, step, type World } from '../../sim/sim';
import type { WorldView } from '../../sim/view';
import { isGroundEvent } from '../../sim/events';
import { entityCounts, ema } from '../../ui/hud/debug-model';
import { buildHudModel } from '../../ui/hud/hud-model';
import { capLookAhead, lookAheadOffset, lookView, phoneFitZoom } from '../camera-look-ahead';
import { CAMERA, classLook } from '../../content/camera';
import { gunStats, isGun } from '../../content/gun-stats';
import { baseRole, roleDef } from '../../content/roles';
import type { Cue } from '../event-cues';
import type { InputSource } from '../input/input-source';
import { lerpAngle, smoothFollow } from '../interp';
import type { BattleSession, SceneServices } from './services';
import { SoundBank } from './sound-bank';
import { LoadoutControls } from '../input/loadout-controls';
import { scopeCone, scopeDimQuads } from '../input/twin-aim';
import { SCOPE_LOOK, SCOPE_RADIUS } from '../../content/touch';
import { tapeMoments } from '../fog/fog-model';
import { WorldRenderer, type RenderFrame } from './world-renderer';
import { ArrivalSprites } from './arrival-sprites';
import { arrivalPose, spawnAt, ticketPose } from '../run-in';
import { arrivalSpot } from '../../sim/world/arrivals';
import type { SpawnPointDef } from '../../sim/world/map';
import type { Vec2 } from '../../sim/core/vec';
import type { Tape } from '../../sim/tape/tape';
import { TimeClock } from '../time-clock';
import { PauseModel } from '../pause-model';
import type { TimeControls } from '../time-controls';

/** Debug countdown length (PHASE04's lead-in is 5 s too, [D5]). */
const DEMO_COUNTDOWN_TICKS = 5 * TICKS_PER_SECOND;
const HASH_EVERY_FRAMES = 30;
/** (07-b) Time constant of the look-ahead easing under auto-aim. */
const LOOK_AIM_EASE_MS = 600;

/**
 * Runs one battle: fixed-step sim (60 Hz, [E6]) + interpolated rendering + HUD.
 * Start it with `scene.start('battle', { session })`; see BattleSession in services.ts.
 */
export class BattleScene extends Phaser.Scene {
  private session!: BattleSession;
  private world!: World;
  private liveId!: string;
  private stepper!: FixedStepper;
  /** Pause state: while it holds, the sim doesn't step and no battle time passes. */
  private readonly pauseModel = new PauseModel();
  private source!: InputSource;
  private prevView!: WorldView;
  private view!: WorldView;
  private worldRenderer!: WorldRenderer;
  private sounds!: SoundBank;
  private cam = { x: 0, y: 0 };
  /** (PHASE18) Zoom before any scope zoom, the zoom wanted now, and the eased zoom in use. */
  private baseZoom = 1;
  private zoomGoal = 1;
  private zoomNow = 0;
  /** The last look-ahead offset (held while the session asks, PHASE18). */
  private ahead = { x: 0, y: 0 };
  /** (06-a) Facing used for the look-ahead before the live soldier appears. */
  private homeFacing = -Math.PI / 2;
  private countdownTicks: number | null = null;
  private stepMs: number | null = null;
  private simFrameMs: number | null = null;
  private renderMs: number | null = null;
  private frame = 0;
  private hash = '';
  private pendingEmote: EmoteId | undefined;
  private lastInput: SoldierInput = IDLE_INPUT;
  /** (PHASE20) Stance and weapon buttons, and whether they're left to auto ([D160]). */
  private readonly loadout = new LoadoutControls(safeLocalStorage());
  /** (#79) The scope's dimming (everything but the cone it leaves clear). */
  private scopeBlur: Phaser.Filters.ParallelFilters | null = null;
  /** The blur dragged the frame rate down: dimming only, until the page reloads. */
  private scopeBlurTooSlow = false;
  private scopeSlowFrames = 0;
  private scopeMask: Phaser.GameObjects.Graphics | null = null;
  private scopeShape: Phaser.GameObjects.Graphics | null = null;
  /** (07-b) The aim the camera looks ahead along (eased under auto-aim). */
  private lookAim: number | null = null;
  private ghost!: Phaser.GameObjects.Graphics;
  /** (06-c) The first update after create: its delta covers scene creation, not play. */
  private firstFrame = true;
  /** (06-c) The view the HUD last showed (it only changes when the sim steps). */
  private hudView: WorldView | null = null;
  /** (PHASE11) Cached HUD money and the tick it was computed at. */
  private money: { balance: number; rate: number } | null = null;
  private moneyTick: number | null = null;
  private ghostDrawn = false;
  /** The live soldier's spawn during the countdown. */
  private arrivalSpawn: SpawnPointDef | null = null;
  private runTotal = 1;
  private runnerPos: Vec2 | null = null;
  private runners: ArrivalSprites | null = null;
  private frameMs: number | null = null;
  private frameMax = 0;
  private frameMaxWindow = 0;
  private frameMaxShown = 0;
  private updateMs: number | null = null;
  /**
   * (PHASE19) Respawn mode: the scene plays the battle tape on a smooth clock with a free camera
   * while the player picks a spawn. Null while a run is being played.
   */
  private rs: {
    tape: Tape;
    clock: TimeClock;
    pairTick: number;
    snapCamera: boolean;
    lastEvent: number;
    goal: { x: number; y: number; zoom: number };
    drag: { x: number; y: number } | null;
    pinch: number | null;
  } | null = null;

  /** (PHASE20) The stance is left to the game ([D160]). */
  get autoStance(): boolean {
    return this.loadout.autoStance;
  }

  constructor(private readonly services: SceneServices) {
    super('battle');
  }

  init(data: { session?: BattleSession }): void {
    this.session = data.session ?? this.services.createSession();
  }

  togglePause(): void {
    if (this.pauseModel.paused) this.requestResume();
    else this.requestPause();
  }

  create(): void {
    const { display } = this.services;
    this.world = this.session.world;
    const driver0 = this.session.driver;
    this.view = driver0 ? driver0.view() : getView(this.world);
    this.sounds = new SoundBank(this, display);
    this.worldRenderer = new WorldRenderer(this, this.world.map, this.view, display, this.sounds, {
      spriteRadius: this.world.tuning.soldier.spriteRadius,
      // ([D219]) Not in the HQ: nothing there to hide.
      ...(this.session.noPause ? {} : { fog: this.world.tuning }),
      ...(this.session.beacons ? { beacons: this.session.beacons } : {}),
    });
    if (this.session.seenBefore) this.worldRenderer.recallSights(this.session.seenBefore());
    this.worldRenderer.onCue = (c) => this.onCue(c);
    this.cameras.main.setBounds(0, 0, this.world.map.width, this.world.map.height);
    this.ghost = this.add.graphics().setDepth(1000);
    this.rs = null;
    this.zoomNow = 0;
    this.setupRespawnInput();
    this.bindSession(false);

    const startCountdown = () => {
      this.countdownTicks = DEMO_COUNTDOWN_TICKS;
    };
    this.services.commands.playCountdown = startCountdown;
    this.input.keyboard?.on('keydown-F4', startCountdown);
    // (PHASE20) Z: stance. Q: weapon ([D160]).
    this.services.hud.loadout.bind(this.loadout);
    const onStance = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressStance();
    };
    const onSwap = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressSwap();
    };
    this.input.keyboard?.on('keydown-Z', onStance);
    this.input.keyboard?.on('keydown-Q', onSwap);
    // (PHASE27) R: reload. G: frag grenade. T: Molotov.
    const onReload = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressReload();
    };
    const onFrag = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressGear('frag');
    };
    const onMolotov = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressGear('molotov');
    };
    this.input.keyboard?.on('keydown-R', onReload);
    this.input.keyboard?.on('keydown-G', onFrag);
    this.input.keyboard?.on('keydown-T', onMolotov);
    this.services.countdown.onCue = (cue) =>
      this.sounds.play(
        cue === 'go' ? 'sfx_resume_go' : 'sfx_countdown_tick',
        1,
        null,
        this.time.now,
      );

    // Pause: Esc / P / the on-screen button, and automatically when the player looks away
    // (tab hidden, phone locked, app switched, window loses focus).
    this.pauseModel.reset();
    const emoteUi = this.services.emoteUi;
    if (emoteUi) emoteUi.onSelect = (emote) => (this.pendingEmote = emote);
    const pauseUi = this.services.pauseUi;
    if (pauseUi) {
      pauseUi.onPause = () => this.requestPause();
      pauseUi.onResume = () => this.requestResume();
      pauseUi.onStepOut = this.services.commands.stepOut ? () => this.stepOut() : null;
    }
    // (PHASE24, [D181]) X: step out of the live soldier (also on the pause card).
    const onStepOutKey = (e: KeyboardEvent) => {
      if (!e.repeat) this.stepOut();
    };
    this.input.keyboard?.on('keydown-X', onStepOutKey);
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      this.togglePause();
      e.preventDefault?.();
    };
    this.input.keyboard?.on('keydown-ESC', onKey);
    this.input.keyboard?.on('keydown-P', onKey);
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && !this.session.backgroundPlay)
        this.requestPause();
    };
    const onAway = () => {
      if (!this.session.backgroundPlay) this.requestPause();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onAway);
    window.addEventListener('blur', onAway);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onAway);
      window.removeEventListener('blur', onAway);
      this.input.keyboard?.off('keydown-ESC', onKey);
      this.input.keyboard?.off('keydown-P', onKey);
      this.input.keyboard?.off('keydown-Z', onStance);
      this.input.keyboard?.off('keydown-Q', onSwap);
      this.input.keyboard?.off('keydown-R', onReload);
      this.input.keyboard?.off('keydown-G', onFrag);
      this.input.keyboard?.off('keydown-T', onMolotov);
      this.input.keyboard?.off('keydown-X', onStepOutKey);
      this.pauseModel.reset();
      if (pauseUi) {
        pauseUi.onPause = () => {};
        pauseUi.onResume = () => {};
        pauseUi.onStepOut = null;
        pauseUi.setAvailable(false);
        pauseUi.render('running', null);
      }
      if (emoteUi) {
        emoteUi.setAvailable(false);
        emoteUi.onSelect = () => {};
      }
      this.services.partyUi?.setAvailable(false);
      this.source.destroy();
      this.scopeShape = null;
      this.scopeBlur = null; // the scene's camera filters and objects go with it
      this.scopeMask = null;
      this.sounds.destroy();
      this.services.countdown.update(null);
      this.services.leadInHint?.set(false);
      if (this.services.commands.playCountdown === startCountdown) {
        delete this.services.commands.playCountdown;
      }
    });
  }

  /** Pauses the live battle (not in the respawn view or after the run ended). */
  get manuallyPaused(): boolean {
    return this.pauseModel.holding;
  }

  private requestPause(): void {
    if (
      this.session.sharedClock ||
      this.session.noPause ||
      this.rs ||
      this.session.driver?.ended ||
      this.pauseModel.holding
    )
      return;
    this.pauseModel.pause();
    this.services.emoteUi?.setAvailable(false);
    this.sound.pauseAll();
    this.input.setDefaultCursor('default');
    this.services.pauseUi?.render('paused', null);
  }

  /** (PHASE24, [D181]) Leaves the live soldier alive; unpauses straight away (no countdown). */
  private stepOut(): void {
    if (this.session.sharedClock || this.rs || this.session.driver?.ended) return;
    if (!this.services.commands.stepOut?.()) return;
    if (this.pauseModel.paused) {
      this.pauseModel.reset();
      this.sound.resumeAll();
      this.services.pauseUi?.render('running', null);
    }
  }

  private requestResume(): void {
    if (!this.pauseModel.paused) return;
    this.pauseModel.resume();
    this.sound.resumeAll();
    this.input.setDefaultCursor('none');
  }

  /**
   * Takes on `this.session`: its world, live soldier, input and driver. (PHASE19) `keepCamera`:
   * the scene was already showing this battle (respawn mode), so the camera glides on from where
   * it is instead of cutting to the new soldier.
   */
  private bindSession(keepCamera: boolean): void {
    this.world = this.session.world;
    this.liveId = this.session.liveId;
    this.stepper = createFixedStepper(TICKS_PER_SECOND);
    this.source = this.session.makeInput(this);
    const driver = this.session.driver;
    this.view = driver ? driver.view() : getView(this.world);
    const scars = this.session.groundHistory;
    this.worldRenderer.groundScars.startLive(
      scars?.events ?? this.view.events.filter(isGroundEvent),
      scars?.liveFrom ?? 0,
    );
    if (!keepCamera) this.prevView = this.view;
    this.source.observe?.(this.view);
    // (06-a) Until the first input arrives, "aim" is the soldier's facing (up on Breach).
    const facing = this.view.soldiers.find((s) => s.id === this.liveId)?.facing;
    this.lastInput = { ...IDLE_INPUT, aim: facing ?? -Math.PI / 2 };
    const map = this.world.map;
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    const home = live
      ? { x: live.x, y: live.y }
      : driver
        ? { ...driver.cameraHome }
        : { x: map.width / 2, y: map.height / 2 };
    // (06-a) Start already looking ahead (the spawn's facing; up on Breach, [D27]).
    this.homeFacing =
      map.spawnPoints.find((sp) => sp.position.x === home.x && sp.position.y === home.y)?.facing ??
      -Math.PI / 2;
    const camWas = this.cam;
    this.cam = this.lookAhead(home, live?.facing ?? this.homeFacing);
    if (keepCamera) this.cam = camWas;
    // Preview a new soldier's arrival during the countdown.
    this.arrivalSpawn = null;
    this.runnerPos = null;
    this.runners?.clear();
    this.runners = new ArrivalSprites(this, this.world.map, this.world.tuning, (sp) =>
      this.arrivalOpen(sp),
    );
    const left0 = driver?.countdown() ?? null;
    if (driver && !live && left0 !== null && left0 > 0) {
      const sp = spawnAt(map.spawnPoints, driver.cameraHome);
      if (sp) {
        this.arrivalSpawn = sp;
        this.runTotal = left0;
        const at = arrivalPose(sp, driver.previewRoleId, 0);
        this.runnerPos = at.transport?.pos ?? at.pos;
        if (!keepCamera) this.cam = this.lookAhead(this.runnerPos ?? home, this.homeFacing);
      }
    }
    this.firstFrame = true;
    this.pendingEmote = undefined;
    this.lookAim = null;
    this.hudView = null;
    this.money = null;
    this.moneyTick = null;
    this.ghostDrawn = false;
    this.input.setDefaultCursor('none');
    this.services.hud.setVisible(true);
    this.session.overlay?.create(this, this.liveId, this.services.display, this.session.world);
    this.services.pauseUi?.setAvailable(!this.session.sharedClock && !this.session.noPause);
    this.services.partyUi?.setAvailable(!!this.session.partyMenu);
  }

  override update(time: number): void {
    const u0 = performance.now();
    const { display, hud, countdown, debug } = this.services;
    // Raw (unsmoothed) frame time: Phaser clamps its smoothed delta when the page lacks focus,
    // which would slow battle time. The fixed stepper does its own capping. (06-c) The first
    // frame's delta is the scene's creation time: don't replay it as a burst of steps.
    const rawDelta = this.game.loop.rawDelta;
    let deltaMs = this.firstFrame ? 0 : rawDelta;
    if (!this.firstFrame) this.trackFrame(rawDelta);
    this.firstFrame = false;
    this.source.frame?.(!this.rs && !this.pauseModel.holding && !document.hidden);
    if (this.rs) {
      this.updateRespawn(time, deltaMs);
      return;
    }
    // The party's timer drives the attempt while a same-device teammate has focus.
    if ((this.session.sharedClock || this.session.backgroundPlay) && document.hidden) return;
    // Paused (or counting back in): no time passes, the last frame stays drawn.
    const wasHolding = this.pauseModel.holding;
    this.pauseModel.tick(deltaMs);
    if (this.pauseModel.holding || wasHolding) {
      deltaMs = 0;
      if (!this.pauseModel.holding) this.stepper.accumulatorMs = 0; // resumed: no burst
    }
    this.services.pauseUi?.render(this.pauseModel.state, this.pauseModel.countdownLabel);
    const speed =
      this.session.sharedClock || this.session.partyClock ? 1 : Number(display.timeScale) || 1;
    const { steps, alpha } = advance(
      this.stepper,
      deltaMs,
      speed,
      catchUpCap(display.maxCatchUpSteps, speed),
    );
    const driver = this.session.driver;
    let simThisFrame = 0;
    for (let i = 0; i < steps; i++) {
      if (driver?.ended) break;
      const live = this.view.soldiers.find((s) => s.id === this.liveId);
      // Read every tick, also during the lead-in (previewed; applied from GO on, [D5]).
      // (PHASE20) Stance and weapon buttons ride along with the move/aim/fire input ([D160]).
      // (#79) The touch scope button presses them too (go prone / swap to the rifle).
      const own = this.source.read(live ?? this.cam);
      const lo = this.loadout.read();
      const input = {
        ...own,
        ...lo,
        stance: !!lo.stance || !!own.stance,
        swap: !!lo.swap || !!own.swap,
      };
      const emote = this.pendingEmote;
      this.pendingEmote = undefined;
      const stepInput = emote ? { ...input, emote } : input;
      this.lastInput = input;
      const t0 = performance.now();
      if (driver) {
        if (!driver.step(stepInput)) continue; // frozen pre-battle hold: the world doesn't advance
        this.lastInput = driver.drivenInput ?? input;
        this.prevView = this.view;
        this.view = driver.view();
      } else {
        this.prevView = this.view;
        step(this.world, new Map([[this.liveId, stepInput]]));
        this.view = getView(this.world);
      }
      const dt = performance.now() - t0;
      simThisFrame += dt;
      this.stepMs = ema(this.stepMs, dt, 0.05);
      this.worldRenderer.onStep(this.prevView, this.view, this.liveId);
      this.session.overlay?.onStep?.(this.view);
      this.source.observe?.(this.view);
      if (this.countdownTicks !== null) this.countdownTicks--;
    }

    const cam = this.cameras.main;
    // (06-c) A lower render scale draws a smaller canvas the browser stretches: zoom by the same
    // factor so the framing stays the same.
    // (PHASE18) Phones zoom out so a rifleman sees his range toward his aim ([D158]).
    const rs = this.services.renderScale?.() ?? 1;
    this.baseZoom = display.cameraZoom * rs * phoneFitZoom(cam.width / rs, cam.height / rs);
    // Camera first (so the reticle's world position uses this frame's camera), then draw.
    // (06-a) During the frozen pre-battle hold there's no soldier yet: look ahead from home.
    this.updateRunners(driver, alpha);
    const target =
      this.worldRenderer.soldierRenderPos(this.liveId, alpha) ??
      this.runnerPos ??
      driver?.cameraHome ??
      null;
    const frame = this.session.cameraFrame?.();
    if (frame) {
      this.zoomGoal = Math.min(this.baseZoom, cam.width / frame.width, cam.height / frame.height);
      this.cam = smoothFollow(this.cam, frame, display.cameraSmoothing, deltaMs);
    } else if (target) {
      // During the countdown the pointer is still wherever Deploy was clicked, so look the way
      // the soldier faces (forward) instead of toward the reticle.
      const counting = (driver?.countdown() ?? 0) > 0;
      const facing =
        this.view.soldiers.find((s) => s.id === this.liveId)?.facing ?? this.homeFacing;
      // (07-b) Auto-aim jumps between targets: ease the look-ahead toward the aim instead of
      // snapping the view ([D43]). Mouse aim follows the hand, so it stays direct.
      const aim = counting ? facing : this.lastInput.aim;
      if (this.source.aimTarget || driver?.drivenInput) {
        const k = 1 - Math.exp(-deltaMs / LOOK_AIM_EASE_MS);
        this.lookAim = this.lookAim === null ? aim : lerpAngle(this.lookAim, aim, k);
      } else {
        this.lookAim = aim;
      }
      // Pan toward the cursor in proportion to how far out it is (none in a countdown).
      let goal = this.lookAhead(
        target,
        this.lookAim,
        counting ? undefined : this.lastInput.aimDistance,
      );
      // (#79) Dragging a throw: centre on the soldier and zoom out to show the throw's range.
      const hint = counting ? null : (this.source.cameraHint?.() ?? null);
      if (hint) {
        goal = { x: target.x, y: target.y };
        this.zoomGoal = Math.min(
          this.zoomGoal,
          cam.width / (2 * hint.fitRange),
          cam.height / (2 * hint.fitRange),
        );
      }
      this.cam = smoothFollow(this.cam, goal, display.cameraSmoothing, deltaMs);
    } else {
      this.zoomGoal = this.baseZoom;
    }
    // (PHASE18) Scope zoom eases in and out.
    const ease = 1 - Math.exp((-deltaMs / 1000) * CAMERA.zoomEase);
    this.zoomNow =
      this.zoomNow <= 0 ? this.zoomGoal : this.zoomNow + (this.zoomGoal - this.zoomNow) * ease;
    if (Math.abs(cam.zoom - this.zoomNow) > 1e-4) cam.setZoom(this.zoomNow);
    cam.centerOn(this.cam.x, this.cam.y);
    this.simFrameMs = ema(this.simFrameMs, simThisFrame, 0.05);
    const frozen = driver?.ended ?? false;
    const emoteUi = this.services.emoteUi;
    if (emoteUi) {
      emoteUi.setAvailable(
        !frozen &&
          !this.pauseModel.holding &&
          (driver?.willHonorInput ?? true) &&
          this.view.soldiers.some((s) => s.id === this.liveId && s.alive),
      );
    }
    const r0 = performance.now();
    const pilot = driver?.drivenInput;
    const pointer = pilot ? (driver?.drivenPointer ?? null) : this.source.pointerWorld();
    this.worldRenderer.render({
      alpha: frozen ? 1 : alpha,
      nowMs: time,
      liveId: this.liveId,
      pointer: frozen ? null : pointer,
      scarTick: this.view.tick,
      arriving: this.arrivingEye(driver),
    });
    this.drawScope(frozen ? null : pointer);
    this.session.overlay?.update(
      time,
      this.worldRenderer.soldierRenderPos(this.liveId, alpha),
      this.lastInput,
    );
    this.renderMs = ema(this.renderMs, performance.now() - r0, 0.05);

    // (06-c) The HUD only changes when the sim steps (the view object is replaced then).
    if (this.view !== this.hudView) {
      this.hudView = this.view;
      // (PHASE11) Money: refolded at most every quarter second of battle time.
      if (
        driver?.money &&
        (this.moneyTick === null || Math.abs(this.view.tick - this.moneyTick) >= 15)
      ) {
        this.moneyTick = this.view.tick;
        this.money = driver.money();
      }
      hud.update(buildHudModel(this.view, this.liveId, this.money));
      // (PHASE20) The stance and weapon icons follow the live soldier ([D160]).
      const liveView = this.view.soldiers.find((s) => s.id === this.liveId);
      hud.loadout.update(
        liveView?.loadout,
        liveView ? liveView.hp / Math.max(1, liveView.maxHp) : 1,
      );
    }
    if (driver) {
      const left = driver.countdown();
      if (this.countdownTicks !== null) countdown.update(this.countdownTicks);
      else countdown.update(left);
      const inLeadIn = left !== null && left > 0;
      this.services.leadInHint?.set(inLeadIn);
      this.drawGhost(inLeadIn && (this.services.leadInPreview?.() ?? true), alpha);
    } else {
      countdown.update(this.countdownTicks);
    }
    if (this.countdownTicks !== null && this.countdownTicks <= 0) this.countdownTicks = null;

    // (06-c) A few refreshes a second is plenty for a readout (each one lays out text).
    if (debug.visible && this.frame % 6 === 0) {
      if (this.frame % HASH_EVERY_FRAMES === 0) this.hash = hashState(this.world.state);
      debug.update({
        fps: this.game.loop.actualFps,
        tick: this.view.tick,
        counts: entityCounts(this.view),
        hash: this.hash,
        stepMs: this.stepMs ?? 0,
        simFrameMs: this.simFrameMs ?? 0,
        renderMs: this.renderMs ?? 0,
        sprites: this.worldRenderer.drawnObjectCount,
        culled: this.worldRenderer.culledSoldiers,
        soldierArt: this.worldRenderer.soldierArt.usage,
        frameMs: this.frameMs ?? 0,
        frameMaxMs: this.frameMaxShown,
        updateMs: this.updateMs ?? 0,
        renderScale: this.services.renderScale?.() ?? 1,
      });
    }
    this.frame++;
    // (05-b) Perf readout for browser checks (stress mode, Playwright). (06-c) A few times a
    // second, not every frame: it allocates.
    if (this.frame % 15 === 1) {
      this.services.perf = {
        fps: this.game.loop.actualFps,
        stepMs: this.stepMs ?? 0,
        simFrameMs: this.simFrameMs ?? 0,
        renderMs: this.renderMs ?? 0,
        sprites: this.worldRenderer.drawnObjectCount,
        culled: this.worldRenderer.culledSoldiers,
        counts: entityCounts(this.view),
        soldierArt: this.worldRenderer.soldierArt.usage,
        frameMs: this.frameMs ?? 0,
        updateMs: this.updateMs ?? 0,
      };
    }
    this.updateMs = ema(this.updateMs, performance.now() - u0, 0.05);
  }

  // ---------- (PHASE19) respawn mode ----------

  /**
   * Switches to respawn mode: the scene stops playing the run and plays `tape` from `start` at
   * `rate` (the slow motion after a death), up to `frontier()`. The camera becomes the player's
   * (drag, wheel, pinch; `focus` glides it). Returns the controls the respawn overlay drives.
   */
  enterRespawn(o: {
    tape: Tape;
    start: number;
    rate: number;
    frontier: () => number;
    snapCamera?: boolean;
  }): TimeControls {
    const tape = o.tape;
    // Here the tape is whole: deploying cuts it at the new soldier's start.
    // An empty one is a mission (re)started.
    if (tape.end === null) this.worldRenderer.forgetSights();
    this.worldRenderer.recallSights(tapeMoments(tape));
    this.rs = {
      tape,
      clock: new TimeClock({ min: () => tape.start ?? 0, frontier: o.frontier }, o.start, o.rate),
      pairTick: Number.NaN,
      snapCamera: o.snapCamera ?? false,
      lastEvent: o.start,
      goal: { x: this.cam.x, y: this.cam.y, zoom: this.zoomNow || this.baseZoom || 1 },
      drag: null,
      pinch: null,
    };
    this.services.hud.setVisible(false);
    this.services.hud.loadout.update(undefined);
    this.services.pauseUi?.setAvailable(false);
    this.services.emoteUi?.setAvailable(false);
    this.services.partyUi?.setAvailable(!!this.session.partyMenu);
    this.worldRenderer.speech.resetEmotes();
    this.services.countdown.update(null);
    this.services.leadInHint?.set(false);
    this.ghost.clear();
    this.ghostDrawn = false;
    this.runners?.clear();
    this.runners = new ArrivalSprites(this, this.world.map, this.world.tuning, (sp) =>
      this.arrivalOpen(sp),
    );
    this.input.setDefaultCursor('grab');
    // The free camera may look past the map's edge (edge spawns sit above the timeline).
    this.cameras.main.removeBounds();
    const rs = this.rs;
    const now = () => this.time.now;
    const shown = () => this.view;
    const baseZoom = () => this.baseZoom || 1;
    const camera = () => this.cameras.main;
    const toScreen = (x: number, y: number) => this.worldToScreen(x, y);
    return {
      get tick() {
        return rs.clock.tick;
      },
      get start() {
        return tape.start ?? 0;
      },
      get frontier() {
        return Math.max(tape.start ?? 0, o.frontier());
      },
      get traveling() {
        return rs.clock.traveling;
      },
      get destination() {
        return rs.clock.destination;
      },
      get rate() {
        return rs.clock.rate;
      },
      setRate: (r) => {
        rs.clock.rate = r;
      },
      travelTo: (t) => rs.clock.travelTo(t, now()),
      scrubTo: (t) => rs.clock.set(t),
      focus: (x, y, zoom) => {
        rs.goal = { x, y, zoom: zoom ?? Math.max(rs.goal.zoom, baseZoom()) };
      },
      worldToScreen: toScreen,
      get currentView() {
        return shown();
      },
      viewport: () => {
        const v = camera().worldView;
        return { x: v.x, y: v.y, width: v.width, height: v.height };
      },
    };
  }

  /** ([D219]) Is this enemy in sight of the player's side? Null: no fog of war right now. */
  enemyInSight(id: string): boolean | null {
    return this.worldRenderer?.enemyInSight(id) ?? null;
  }

  /** Where the player's soldier looks from before it's on the field. */
  private arrivingEye(driver: BattleSession['driver']): RenderFrame['arriving'] {
    const at = this.runnerPos ?? driver?.cameraHome;
    if (!at) return null;
    const roleId = driver?.previewRoleId;
    return { x: at.x, y: at.y, look: this.homeFacing, ...(roleId ? { roleId } : {}) };
  }

  /** True while the scene is in respawn mode. */
  get inRespawn(): boolean {
    return this.rs !== null;
  }

  /**
   * Plays a new run in this same scene, carrying on from what is on screen (no restart, no cut):
   * the camera glides from where it is to the new soldier.
   */
  adopt(session: BattleSession): void {
    this.source.destroy();
    // The last run's extras (basic training's sergeant, his words, the signs) go with it.
    this.session.overlay?.destroy?.();
    this.session = session;
    if (session.seenBefore) this.worldRenderer.recallSights(session.seenBefore());
    this.rs = null;
    this.cameras.main.setBounds(0, 0, session.world.map.width, session.world.map.height);
    this.bindSession(true);
  }

  private worldToScreen(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.scale.width;
    return {
      x: rect.left + ((x - cam.midPoint.x) * cam.zoom + this.scale.width / 2) * k,
      y: rect.top + ((y - cam.midPoint.y) * cam.zoom + this.scale.height / 2) * k,
    };
  }

  /** The camera's zoom limits in respawn mode: the whole map in view … close up. */
  private zoomLimits(): { min: number; max: number } {
    const cam = this.cameras.main;
    const map = this.world.map;
    const fit = Math.min(cam.width / map.width, cam.height / map.height);
    return { min: fit * 0.95, max: Math.max(fit, (this.baseZoom || 1) * 2.2) };
  }

  private setupRespawnInput(): void {
    this.input.addPointer(1);
    const both = () => {
      const a = this.input.pointer1;
      const b = this.input.pointer2;
      return a?.isDown && b?.isDown ? Math.hypot(a.x - b.x, a.y - b.y) : null;
    };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.rs) return;
      this.rs.drag = { x: p.x, y: p.y };
      this.rs.pinch = both();
      if (this.rs.pinch !== null) this.rs.drag = null;
      this.input.setDefaultCursor('grabbing');
    });
    this.input.on('pointerup', () => {
      if (!this.rs) return;
      this.rs.drag = null;
      this.rs.pinch = both();
      this.input.setDefaultCursor('grab');
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const rs = this.rs;
      if (!rs) return;
      const d = both();
      if (d !== null && rs.pinch !== null && rs.pinch > 0) {
        this.zoomBy(d / rs.pinch);
        rs.pinch = d;
        return;
      }
      if (!rs.drag || !p.isDown) return;
      const z = this.cameras.main.zoom || 1;
      const dx = (p.x - rs.drag.x) / z;
      const dy = (p.y - rs.drag.y) / z;
      // Dragging moves the camera with the finger (no easing behind it).
      rs.goal = { ...rs.goal, x: rs.goal.x - dx, y: rs.goal.y - dy };
      this.cam = { x: this.cam.x - dx, y: this.cam.y - dy };
      rs.drag = { x: p.x, y: p.y };
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      if (this.rs) this.zoomBy(dy > 0 ? 1 / 1.15 : 1.15);
    });
  }

  private zoomBy(k: number): void {
    const rs = this.rs;
    if (!rs) return;
    const { min, max } = this.zoomLimits();
    rs.goal = { ...rs.goal, zoom: Math.max(min, Math.min(max, rs.goal.zoom * k)) };
  }

  private updateRespawn(time: number, deltaMs: number): void {
    const rs = this.rs!;
    this.worldRenderer.groundScars.play(rs.tape.groundEvents);
    rs.clock.update(time, deltaMs);
    const t = rs.clock.tick;
    const f = Math.floor(t);
    if (f !== rs.pairTick) {
      // Effects and sounds play at normal-ish speeds going forward; a fast trip is silent.
      const quiet = rs.clock.speedNow() > 150 || !(f > rs.pairTick);
      if (quiet) this.worldRenderer.speech.resetEmotes();
      const a = rs.tape.viewAt(f, f) ?? this.view;
      const b = rs.tape.viewAt(f + 1, quiet ? f + 1 : Math.max(rs.lastEvent, f)) ?? a;
      rs.lastEvent = f + 1;
      this.worldRenderer.onStep(a, b, null, quiet);
      this.prevView = a;
      this.view = b;
      rs.pairTick = f;
    }
    // The free camera glides to its goal (dragging already moved it).
    const { min, max } = this.zoomLimits();
    rs.goal.zoom = Math.max(min, Math.min(max, rs.goal.zoom));
    const k = rs.snapCamera ? 1 : 1 - Math.exp(-deltaMs / 180);
    rs.snapCamera = false;
    this.cam = {
      x: this.cam.x + (rs.goal.x - this.cam.x) * k,
      y: this.cam.y + (rs.goal.y - this.cam.y) * k,
    };
    this.zoomNow =
      (this.zoomNow || rs.goal.zoom) + (rs.goal.zoom - (this.zoomNow || rs.goal.zoom)) * k;
    this.zoomGoal = this.zoomNow;
    const cam = this.cameras.main;
    cam.setZoom(this.zoomNow);
    cam.centerOn(this.cam.x, this.cam.y);
    this.worldRenderer.render({
      alpha: t - f,
      nowMs: time,
      liveId: null,
      pointer: null,
      scarTick: t,
      picking: true,
    });
    this.session.overlay?.respawnUpdate?.(time, cam.worldView);
  }

  /** (06-c) Frame interval readout: EMA plus the worst frame of the last ~second. */
  private trackFrame(ms: number): void {
    this.frameMs = ema(this.frameMs, ms, 0.05);
    this.frameMax = Math.max(this.frameMax, ms);
    this.frameMaxWindow += ms;
    if (this.frameMaxWindow >= 1000) {
      this.frameMaxShown = this.frameMax;
      this.frameMax = 0;
      this.frameMaxWindow = 0;
    }
  }

  /** (06-a) Camera goal for a soldier at `pos` aiming at `aim`: look-ahead, capped on screen. */
  /**
   * (#79) The sniper's scope: dim everything outside a cone from the soldier to a circle (fixed
   * world radius per scope, `SCOPE_RADIUS`) round the reticle. Farther out, a narrower cone.
   */
  private drawScope(pointer: { x: number; y: number } | null): void {
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    const radius = live?.roleId ? SCOPE_RADIUS[baseRole(live.roleId)] : undefined;
    const me = this.worldRenderer.soldierRenderPos(this.liveId, 1);
    // Touch scope mode, or (any controls) the Sniper's rifle up and settled.
    const rifleUp = live?.gun === 'sniper' && !!live.steady;
    const scoped = this.source.scopeOverride ?? (!!this.source.scope || rifleUp);
    const on = scoped && !!radius && !!pointer && !!me && !!live?.alive;
    // (#79) Blur too (a blurred copy of the picture, masked to outside the cone): WebGL only.
    const blur =
      on &&
      this.services.display.scopeBlur &&
      !this.scopeBlurTooSlow &&
      this.renderer.type === Phaser.WEBGL;
    // Too slow on this device: back to dimming alone for the rest of the session.
    if (blur && this.game.loop.actualFps < SCOPE_LOOK.blurMinFps) {
      this.scopeSlowFrames++;
      if (this.scopeSlowFrames > SCOPE_LOOK.blurSlowFrames) this.scopeBlurTooSlow = true;
    } else this.scopeSlowFrames = 0;
    if (this.scopeBlur) this.scopeBlur.active = blur;
    if (!on) {
      this.scopeShape?.setVisible(false);
      return;
    }
    if (!this.scopeShape) this.scopeShape = this.add.graphics().setDepth(9000);
    const main = this.cameras.main;
    const v = main.worldView;
    const pad = 50;
    const far = Math.hypot(v.width, v.height) + Math.hypot(v.centerX - me!.x, v.centerY - me!.y);
    const quads = scopeDimQuads(scopeCone(me!, pointer!, radius!, far + pad), 2 * (far + pad)).map(
      (q) => q.map((p) => new Phaser.Math.Vector2(p.x, p.y)),
    );
    const g = this.scopeShape.setVisible(true);
    g.clear();
    g.fillStyle(0x000000, blur ? SCOPE_LOOK.dimWithBlur : SCOPE_LOOK.dim);
    for (const q of quads) g.fillPoints(q, true);
    if (!blur) return;
    // One pass over the camera's picture: the top branch blurs it and keeps only what's outside
    // the cone (the mask), then lays it over the untouched picture. No second draw of the world.
    if (!this.scopeBlur) {
      this.scopeMask = this.make.graphics({}, false);
      const pf = main.filters.internal.addParallelFilters();
      pf.top.addBlur(
        SCOPE_LOOK.blurQuality,
        SCOPE_LOOK.blurStrength,
        SCOPE_LOOK.blurStrength,
        1,
        0xffffff,
        SCOPE_LOOK.blurSteps,
      );
      pf.top.addMask(this.scopeMask, false, main);
      this.scopeBlur = pf;
    }
    const m = this.scopeMask!;
    m.clear();
    m.fillStyle(0xffffff, 1);
    for (const q of quads) m.fillPoints(q, true);
  }

  private lookAhead(
    pos: { x: number; y: number },
    aim: number,
    aimDistance?: number,
  ): { x: number; y: number } {
    // (PHASE18) The HQ holds the view still while a sign is open (its buttons mustn't slide).
    if (this.session.holdLookAhead?.()) {
      return { x: pos.x + this.ahead.x, y: pos.y + this.ahead.y };
    }
    const { display } = this.services;
    const cam = this.cameras.main;
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    // (PHASE18) 'aim' (the default): look as far as this soldier can, zooming like a scope at
    // the far end ([D158]).
    if (display.cameraLookAhead === 'aim' && live) {
      const t = this.world.tuning as unknown as Record<string, { range?: number } | undefined>;
      const weapon = roleDef(live.roleId).weapon;
      const range =
        (isGun(live.gun)
          ? gunStats(this.world.tuning, live.gun, live.roleId).range
          : live.gun
            ? t[live.gun]?.range
            : undefined) ??
        (weapon === 'grenade' || weapon === 'molotov'
          ? this.world.tuning[weapon].maxRange
          : CAMERA.minReach);
      const move = this.lastInput.move;
      const v = lookView({
        range,
        // A Sniper's pistol has no scope: no zoom.
        look:
          live.gun === 'pistol'
            ? { ...classLook(live.roleId), maxZoom: 1 }
            : classLook(live.roleId),
        still: move.x === 0 && move.y === 0,
        // (PHASE20) Any settled stance looks further and zooms its scope ([D160]).
        braced: !!live.steady,
        setUp: !!live.steady,
        scope: (this.source.scopeOverride ?? true) && !!live.steady,
        ...(live.braceAim !== undefined ? { braceAim: live.braceAim } : {}),
        aim,
        ...(aimDistance !== undefined ? { aimDistance } : {}),
        viewW: cam.width,
        viewH: cam.height,
        baseZoom: this.baseZoom,
      });
      this.zoomGoal = v.zoom;
      this.ahead = v.offset;
      return { x: pos.x + v.offset.x, y: pos.y + v.offset.y };
    }
    this.zoomGoal = this.baseZoom;
    const zoom = this.baseZoom || 1;
    // (PHASE12-a) A Sniper with its rifle up looks further ahead ([D59]).
    const far = live?.gun === 'sniper' ? this.world.tuning.sniper.lookAheadMultiplier : 1;
    const ahead = capLookAhead(
      lookAheadOffset(
        display.cameraLookAhead,
        display.cameraLookAheadDistance * far,
        aim,
        aimDistance,
      ),
      cam.width / 2 / zoom,
      cam.height / 2 / zoom,
    );
    this.ahead = ahead;
    return { x: pos.x + ahead.x, y: pos.y + ahead.y };
  }

  /** Is this spawn's way in open (its supply gate open, its AA-guarded drop zone ours)? */
  private arrivalOpen(spawn: SpawnPointDef): boolean {
    const gate = spawn.transport?.gateId;
    if (gate && !this.view.gates.some((g) => g.id === gate && g.open)) return false;
    const capture = this.world.map.capturePoints?.find((cp) => cp.id === spawn.capturePointId);
    return !(
      capture?.antiAirTurrets &&
      !this.view.capturePoints.some((cp) => cp.id === capture.id && cp.stage === 'ours')
    );
  }

  /** Draw arrivals before the simulation activates the soldier. */
  private updateRunners(driver: BattleSession['driver'], alpha: number): void {
    const sprites = this.runners;
    if (!sprites) return;
    sprites.begin();
    const lead = this.world.tuning.spawn.leadInSeconds * TICKS_PER_SECOND;
    // During the countdown, arrivals run on the countdown's clock: in the frozen pre-battle hold
    // (a deploy at 0:00) the world stands at tick 0 but the boat still has to come in.
    const mine = driver?.liveArrival?.() ?? null;
    const left = driver?.countdown() ?? null;
    const tick =
      mine && left !== null && left > 0
        ? Math.min(this.view.tick + alpha, mine.entryTick - left)
        : this.view.tick + alpha;
    sprites.rides(driver?.rides?.() ?? [], tick, lead);
    // The live soldier, until it exists.
    this.runnerPos = null;
    const exists = this.worldRenderer.soldierRenderPos(this.liveId, alpha) !== null;
    const mineSp = mine && sprites.spawn(mine.spawnPointId);
    if (mine && mineSp && !exists && left !== null && left > 0) {
      const roleId = driver?.previewRoleId;
      const dest = arrivalSpot(mineSp, mine.arrival, roleId).pos;
      const at = ticketPose(mineSp, roleId, mine.arrival, tick, mine.entryTick, lead, dest);
      this.runnerPos = at.pos;
      sprites.place('live', 'live', mineSp, 0, roleId, undefined, undefined, 'live', at);
    } else if (this.arrivalSpawn && !exists && left !== null && left > 0) {
      const progress = 1 - left / this.runTotal;
      const at = arrivalPose(this.arrivalSpawn, driver?.previewRoleId, progress);
      this.runnerPos = at.visible ? at.pos : (at.transport?.pos ?? at.pos);
      sprites.place('live', 'live', this.arrivalSpawn, progress, driver?.previewRoleId);
    } else if (exists) {
      this.arrivalSpawn = null;
    }
    // Echoes about to spawn.
    sprites.pending(driver?.arrivals?.() ?? [], tick, lead);
    sprites.end();
  }

  /** Lead-in preview: a ghost arrow for the movement being held ([D5]). */
  private drawGhost(on: boolean, alpha: number): void {
    const g = this.ghost;
    const m = this.lastInput.move;
    const len = Math.hypot(m.x, m.y);
    if (!on || len < 0.1) {
      // (06-c) Clear once, not every frame.
      if (this.ghostDrawn) g.clear();
      this.ghostDrawn = false;
      return;
    }
    g.clear();
    this.ghostDrawn = true;
    const from =
      this.worldRenderer.soldierRenderPos(this.liveId, alpha) ?? this.runnerPos ?? this.cam;
    const dx = m.x / len;
    const dy = m.y / len;
    const x0 = from.x + dx * 26;
    const y0 = from.y + dy * 26;
    const x1 = from.x + dx * 70;
    const y1 = from.y + dy * 70;
    g.lineStyle(6, 0x35e0ff, 0.55);
    g.lineBetween(x0, y0, x1, y1);
    g.fillStyle(0x35e0ff, 0.55);
    g.fillTriangle(
      x1 + dx * 14,
      y1 + dy * 14,
      x1 - dy * 11,
      y1 + dx * 11,
      x1 + dy * 11,
      y1 - dx * 11,
    );
  }

  private onCue(c: Cue): void {
    const { display, hud } = this.services;
    if (c.type === 'shake' && display.screenShake) {
      this.cameras.main.shake(c.durationMs, c.intensity);
    } else if (c.type === 'liveDamaged' && display.incomingFire) {
      hud.flashDamage(Math.min(1, 0.4 + c.amount / 40));
    }
  }
}

/** `localStorage` if the browser lets us (private windows and blocked storage throw). */
function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

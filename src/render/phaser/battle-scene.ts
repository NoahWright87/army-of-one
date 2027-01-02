import Phaser from 'phaser';
import type { EmoteId } from '../../contracts/mission';
import { advance, catchUpCap, createFixedStepper, type FixedStepper } from '../../app/fixed-step';
import { hashState } from '../../sim/core/hash';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import { getView, step, type World } from '../../sim/sim';
import type { SoldierView, WorldView } from '../../sim/view';
import { isGroundEvent } from '../../sim/events';
import { entityCounts, ema } from '../../ui/hud/debug-model';
import { buildHudModel, hpFraction } from '../../ui/hud/hud-model';
import { nearestInReach } from '../../ui/hud/interact-hint';
import { str } from '../../content/strings';
import { identityVars } from '../../content/soldier-names';
import { identityOf } from '../worldtext/world-speech';
import { capLookAhead, lookAheadOffset, lookView, phoneFitZoom } from '../camera-look-ahead';
import { CAMERA, classLook, MORTAR_VIEW, MOUNTED_LOOK, MOUNTED_SCOPE } from '../../content/camera';
import { gunStats, isGun } from '../../content/gun-stats';
import { baseRole, roleDef } from '../../content/roles';
import type { Cue } from '../event-cues';
import type { InputSource } from '../input/input-source';
import { lerpAngle, smoothFollow } from '../interp';
import type { BattleSession, SceneServices } from './services';
import { SoundBank } from './sound-bank';
import { LoadoutControls } from '../input/loadout-controls';
import { heightShare, withHeight } from '../../sim/world/elevation';
import { scopeCone, scopeDimQuads } from '../input/twin-aim';
import { MOUNTED_SCOPE_RADIUS, SCOPE_LOOK, SCOPE_RADIUS } from '../../content/touch';
import { tapeMoments } from '../fog/fog-model';
import { ForecastLayer } from './forecast-layer';
import { WorldRenderer, type RenderFrame } from './world-renderer';
import { ArrivalSprites } from './arrival-sprites';
import { arrivalPose, spawnAt, ticketPose, type RideView } from '../run-in';
import { arrivalSpot } from '../../sim/world/arrivals';
import type { SpawnPointDef } from '../../sim/world/map';
import type { Vec2 } from '../../sim/core/vec';
import type { Tape } from '../../sim/tape/tape';
import { TimeClock } from '../time-clock';
import { PauseModel } from '../pause-model';
import type { TimeControls } from '../time-controls';

/** Debug countdown length. */
const DEMO_COUNTDOWN_TICKS = 5 * TICKS_PER_SECOND;
const HASH_EVERY_FRAMES = 30;
/** Time constant of the look-ahead easing under auto-aim. */
const LOOK_AIM_EASE_MS = 600;

/**
 * Runs one battle: fixed-step sim (60 Hz) + interpolated rendering + HUD.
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
  /** Zoom before any scope zoom, the zoom wanted now, and the eased zoom in use. */
  private baseZoom = 1;
  private zoomGoal = 1;
  private zoomNow = 0;
  /** How far past the map's edges the camera may look now (world units). */
  private edgePad = 0;
  /** The last look-ahead offset (held while the session asks). */
  private ahead = { x: 0, y: 0 };
  /** Facing used for the look-ahead before the live soldier appears. */
  private homeFacing = -Math.PI / 2;
  private countdownTicks: number | null = null;
  private stepMs: number | null = null;
  private simFrameMs: number | null = null;
  private renderMs: number | null = null;
  private frame = 0;
  private hash = '';
  private pendingEmote: EmoteId | undefined;
  private lastInput: SoldierInput = IDLE_INPUT;
  /** Stance and weapon buttons, and whether they're left to auto. */
  private readonly loadout = new LoadoutControls(
    () => this.services.auto?.() ?? { stance: false, weapon: false },
  );
  /** (#79) The scope's dimming (everything but the cone it leaves clear). */
  private scopeBlur: Phaser.Filters.ParallelFilters | null = null;
  /** The blur dragged the frame rate down: dimming only, until the page reloads. */
  private scopeBlurTooSlow = false;
  private scopeSlowFrames = 0;
  private scopeMask: Phaser.GameObjects.Graphics | null = null;
  private scopeShape: Phaser.GameObjects.Graphics | null = null;
  /** The aim the camera looks ahead along (eased under auto-aim). */
  private lookAim: number | null = null;
  private ghost!: Phaser.GameObjects.Graphics;
  private forecastLayer!: ForecastLayer;
  /** The first update after create: its delta covers scene creation, not play. */
  private firstFrame = true;
  /** The view the HUD last showed (it only changes when the sim steps). */
  private hudView: WorldView | null = null;
  /** Cached HUD money and the tick it was computed at. */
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
   * Respawn mode: the scene plays the battle tape on a smooth clock with a free camera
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
    rides: () => readonly RideView[];
  } | null = null;

  constructor(private readonly services: SceneServices) {
    super('battle');
  }

  init(data: { session?: BattleSession }): void {
    this.session = data.session ?? this.services.createSession();
  }

  create(): void {
    const { display } = this.services;
    this.world = this.session.world;
    const driver0 = this.session.driver;
    this.view = driver0 ? driver0.view() : getView(this.world);
    this.sounds = new SoundBank(this, display);
    this.worldRenderer = new WorldRenderer(this, this.world.map, this.view, display, this.sounds, {
      spriteRadius: this.world.tuning.soldier.spriteRadius,
      trooperKit: (id) => this.session.trooperKit?.(id),
      // Not in the HQ: nothing there to hide.
      ...(this.session.noPause ? {} : { fog: this.world.tuning }),
      ...(this.session.beacons ? { beacons: this.session.beacons } : {}),
    });
    if (this.session.seenBefore) this.worldRenderer.recallSights(this.session.seenBefore());
    this.worldRenderer.onCue = (c) => this.onCue(c);
    this.worldRenderer.speech.layer.takenCorner = () => {
      const c = this.services.takenCorner?.();
      const k = this.scale.width / window.innerWidth;
      return c ? { width: c.width * k, bottom: c.bottom * k } : null;
    };
    this.worldRenderer.speech.layer.hudBottom = () =>
      this.services.hud.countdownBottom() * (this.scale.width / window.innerWidth);
    this.cameras.main.setBounds(0, 0, this.world.map.width, this.world.map.height);
    this.ghost = this.add.graphics().setDepth(1000);
    this.forecastLayer = new ForecastLayer(this);
    this.rs = null;
    this.zoomNow = 0;
    this.setupRespawnInput();
    this.bindSession(false);

    const startCountdown = () => {
      this.countdownTicks = DEMO_COUNTDOWN_TICKS;
    };
    this.services.commands.playCountdown = startCountdown;
    this.input.keyboard?.on('keydown-F4', startCountdown);
    // Z: stance. 1 / 2: the main weapon, the other one.
    this.services.hud.loadout.bind(this.loadout);
    const onStance = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressStance();
    };
    const onSlot = (slot: 1 | 2) => (e: KeyboardEvent) => {
      if (e.repeat || this.pauseModel.holding) return;
      const lo = this.view.soldiers.find((s) => s.id === this.liveId)?.loadout;
      if (lo?.canSwap && lo.slot !== slot) this.loadout.pressSwap();
    };
    const onMain = onSlot(1);
    const onOther = onSlot(2);
    this.input.keyboard?.on('keydown-Z', onStance);
    this.input.keyboard?.on('keydown-ONE', onMain);
    this.input.keyboard?.on('keydown-TWO', onOther);
    // R: reload. (G and T throw: `KeyboardMouseInput`.)
    const onReload = (e: KeyboardEvent) => {
      if (!e.repeat && !this.pauseModel.holding) this.loadout.pressReload();
    };
    // Hold Q: say something.
    const onChat = (e: KeyboardEvent) => {
      const at = e.repeat ? null : this.liveOnScreen();
      if (at) this.services.chat?.openAround(at);
    };
    const onChatUp = () => this.services.chat?.releaseAround();
    this.input.keyboard?.on('keydown-R', onReload);
    this.input.keyboard?.on('keydown-Q', onChat);
    this.input.keyboard?.on('keyup-Q', onChatUp);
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
    const { chat, interactHint } = this.services;
    if (chat) chat.onSelect = (emote) => (this.pendingEmote = emote);
    if (interactHint) interactHint.onUse = () => this.loadout.pressInteract();
    const pauseUi = this.services.pauseUi;
    if (pauseUi) {
      pauseUi.onPause = () => this.requestPause();
      pauseUi.onResume = () => this.requestResume();
      pauseUi.onStepOut = this.services.commands.stepOut ? () => this.stepOut() : null;
    }
    // X: step out of the live soldier (also on the pause card).
    const onStepOutKey = (e: KeyboardEvent) => {
      if (!e.repeat) this.stepOut();
    };
    this.input.keyboard?.on('keydown-X', onStepOutKey);
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (this.cantPause) pauseUi?.toggleMenu();
      else if (this.pauseModel.paused) this.requestResume();
      else this.requestPause();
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
      this.input.keyboard?.off('keydown-ONE', onMain);
      this.input.keyboard?.off('keydown-TWO', onOther);
      this.input.keyboard?.off('keydown-R', onReload);
      this.input.keyboard?.off('keydown-Q', onChat);
      this.input.keyboard?.off('keyup-Q', onChatUp);
      this.input.keyboard?.off('keydown-X', onStepOutKey);
      this.pauseModel.reset();
      if (pauseUi) {
        pauseUi.onPause = () => {};
        pauseUi.onResume = () => {};
        pauseUi.onStepOut = null;
        pauseUi.setAvailable(false);
        pauseUi.render('running', null);
      }
      if (chat) {
        chat.setAvailable(false);
        chat.onSelect = () => {};
      }
      if (interactHint) {
        interactHint.update(null);
        interactHint.onUse = () => {};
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

  /** Time goes on whatever you do here (the HQ, co-op): the pause button is just a menu. */
  private get cantPause(): boolean {
    return !this.rs && !!(this.session.sharedClock || this.session.noPause);
  }

  private requestPause(): void {
    if (this.cantPause || this.rs || this.session.driver?.ended || this.pauseModel.holding) return;
    this.pauseModel.pause();
    this.source.cancelThrow?.();
    this.services.chat?.setAvailable(false);
    this.services.interactHint?.update(null);
    this.sound.pauseAll();
    this.input.setDefaultCursor('default');
    this.services.pauseUi?.render('paused', null);
  }

  /** Leaves the live soldier alive; unpauses straight away (no countdown). */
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
   * Takes on `this.session`: its world, live soldier, input and driver. `keepCamera`:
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
    // Until the first input arrives, "aim" is the soldier's facing (up on Breach).
    const facing = this.view.soldiers.find((s) => s.id === this.liveId)?.facing;
    this.lastInput = { ...IDLE_INPUT, aim: facing ?? -Math.PI / 2 };
    const map = this.world.map;
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    const home = live
      ? { x: live.x, y: live.y }
      : driver
        ? { ...driver.cameraHome }
        : { x: map.width / 2, y: map.height / 2 };
    // Start already looking ahead (the spawn's facing; up on Breach).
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
    this.services.pauseUi?.setAvailable(true, this.cantPause);
    this.services.partyUi?.setAvailable(!!this.session.partyMenu, true);
  }

  override update(time: number): void {
    const u0 = performance.now();
    const { display, hud, countdown, debug } = this.services;
    // Raw (unsmoothed) frame time: Phaser clamps its smoothed delta when the page lacks focus,
    // which would slow battle time. The fixed stepper does its own capping. The first
    // frame's delta is the scene's creation time: don't replay it as a burst of steps.
    const rawDelta = this.game.loop.rawDelta;
    let deltaMs = this.firstFrame ? 0 : rawDelta;
    if (!this.firstFrame) this.trackFrame(rawDelta);
    this.firstFrame = false;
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
      // Read every tick, also during the lead-in (previewed; applied from GO on).
      // Stance and weapon buttons ride along with the move/aim/fire input.
      // (#79) The touch scope button presses them too (go prone / swap to the rifle).
      const own = this.source.read(live ?? this.cam);
      const lo = this.loadout.read();
      const input = {
        ...own,
        ...lo,
        stance: !!lo.stance || !!own.stance,
        swap: !!lo.swap || !!own.swap,
        interact: lo.interact || own.interact,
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
    // A lower render scale draws a smaller canvas the browser stretches: zoom by the same
    // factor so the framing stays the same.
    // Phones zoom out so a rifleman sees his range toward his aim.
    const rs = this.services.renderScale?.() ?? 1;
    this.baseZoom = display.cameraZoom * rs * phoneFitZoom(cam.width / rs, cam.height / rs);
    // Camera first (so the reticle's world position uses this frame's camera), then draw.
    // During the frozen pre-battle hold there's no soldier yet: look ahead from home.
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
      // Auto-aim jumps between targets: ease the look-ahead toward the aim instead of
      // snapping the view. Mouse aim follows the hand, so it stays direct.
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
      const far = hint?.pan ?? hint?.centre;
      if (far) {
        this.zoomGoal =
          this.baseZoom *
          Math.max(
            MORTAR_VIEW.minZoom,
            Math.min(1, cam.height / 2 / (far.near * MORTAR_VIEW.near * this.baseZoom)),
          );
      }
      if (hint?.pan) {
        const { box, at } = hint.pan;
        const over = (size: number, view: number) => Math.max(0, (size - view / this.zoomGoal) / 2);
        goal = {
          x: box.x + box.w / 2 + at.x * over(box.w, cam.width),
          y: box.y + box.h / 2 + at.y * over(box.h, cam.height),
        };
      } else if (hint?.centre) {
        goal = hint.centre.on;
      } else if (hint?.fitRange) {
        goal = { x: target.x, y: target.y };
        this.zoomGoal = Math.min(
          this.zoomGoal,
          cam.width / (2 * hint.fitRange),
          cam.height / (2 * hint.fitRange),
        );
      }
      if (!far) goal = this.aboveBottomRow(goal, target);
      this.cam = smoothFollow(this.cam, goal, display.cameraSmoothing, deltaMs);
    } else {
      this.zoomGoal = this.baseZoom;
    }
    // Scope zoom eases in and out.
    const ease = 1 - Math.exp((-deltaMs / 1000) * CAMERA.zoomEase);
    this.zoomNow =
      this.zoomNow <= 0 ? this.zoomGoal : this.zoomNow + (this.zoomGoal - this.zoomNow) * ease;
    if (Math.abs(cam.zoom - this.zoomNow) > 1e-4) cam.setZoom(this.zoomNow);
    // At the map's bottom edge there's room below for the bottom row of buttons.
    // Aiming a throw, it looks past every edge, so all of the range is on screen; so does a view
    // centred on a mortar's reticle.
    const { width, height } = this.world.map;
    const hinted = target ? this.source.cameraHint?.() : null;
    const throwing = hinted?.centre
      ? Math.max(cam.width, cam.height) / 2 / this.zoomGoal
      : (hinted?.fitRange ?? 0);
    this.edgePad += (throwing - this.edgePad) * ease;
    const pad = this.edgePad;
    const below = Math.max(pad, this.bottomRow() / this.zoomNow);
    cam.setBounds(-pad, -pad, width + 2 * pad, height + pad + below);
    cam.centerOn(this.cam.x, this.cam.y);
    this.simFrameMs = ema(this.simFrameMs, simThisFrame, 0.05);
    const frozen = driver?.ended ?? false;
    const me = this.view.soldiers.find((s) => s.id === this.liveId && s.alive);
    const inControl =
      !!me && !frozen && !this.pauseModel.holding && (driver?.willHonorInput ?? true);
    this.services.chat?.setAvailable(inControl);
    if (this.services.chat?.around) {
      const at = this.liveOnScreen();
      if (at) this.services.chat.follow(at);
    }
    const free = inControl && !driver?.drivenInput;
    const gun = free ? me.gunInReach : undefined;
    const lever =
      free && !me.mountedGun
        ? nearestInReach(me, this.view.levers, this.world.tuning.interact.reach)
        : null;
    const away = (p: { x: number; y: number }) => Math.hypot(p.x - me!.x, p.y - me!.y);
    const near = gun && lever && away(lever) < away(gun) ? lever : (gun ?? lever);
    this.services.interactHint?.update(
      near && this.worldToScreen(near.x, near.y),
      near && near === gun ? str(gun.on ? 'prompt.manGun' : 'prompt.leaveGun') : undefined,
    );
    const r0 = performance.now();
    const pilot = driver?.drivenInput;
    const pointer = pilot ? (driver?.drivenPointer ?? null) : this.source.pointerWorld();
    this.worldRenderer.render({
      alpha: frozen ? 1 : alpha,
      nowMs: time,
      liveId: this.liveId,
      pointer: frozen ? null : pointer,
      scarTick: this.view.tick,
      throwing: frozen || pilot ? null : this.throwLook(),
      arriving: this.arrivingEye(driver),
    });
    this.drawForecast(frozen ? 1 : alpha);
    this.drawScope(frozen ? null : pointer);
    this.session.overlay?.update(
      time,
      this.worldRenderer.soldierRenderPos(this.liveId, alpha),
      this.lastInput,
    );
    this.renderMs = ema(this.renderMs, performance.now() - r0, 0.05);

    // The HUD only changes when the sim steps (the view object is replaced then).
    if (this.view !== this.hudView) {
      this.hudView = this.view;
      // Money: refolded at most every quarter second of battle time.
      if (
        driver?.money &&
        (this.moneyTick === null || Math.abs(this.view.tick - this.moneyTick) >= 15)
      ) {
        this.moneyTick = this.view.tick;
        this.money = driver.money();
      }
      hud.update(buildHudModel(this.view, this.liveId, this.money));
      // The stance and weapon icons follow the live soldier.
      const liveView = this.view.soldiers.find((s) => s.id === this.liveId);
      hud.loadout.update(
        liveView?.loadout,
        liveView && {
          name: identityVars(identityOf(liveView)).full!,
          hp: liveView.hp,
          hpFraction: hpFraction(liveView.hp, liveView.maxHp),
        },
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

    // A few refreshes a second is plenty for a readout (each one lays out text).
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
    // Perf readout for browser checks (stress mode, Playwright). A few times a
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

  // ---------- respawn mode ----------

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
    /** Gliders that came in and stayed. */
    rides?: () => readonly RideView[];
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
      rides: o.rides ?? (() => []),
    };
    this.services.hud.setVisible(false);
    this.services.hud.loadout.update(undefined);
    this.services.pauseUi?.setAvailable(false);
    this.services.chat?.setAvailable(false);
    this.services.interactHint?.update(null);
    this.services.partyUi?.setAvailable(!!this.session.partyMenu);
    this.worldRenderer.speech.resetEmotes();
    this.services.countdown.update(null);
    this.services.leadInHint?.set(false);
    this.ghost.clear();
    this.ghostDrawn = false;
    this.forecastLayer.clear();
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

  /** Is this enemy in sight of the player's side? Null: no fog of war right now. */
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
    // Not `cam.midPoint`: until the camera draws, that ignores the map's edges.
    const midX = (cam.useBounds ? cam.clampX(cam.scrollX) : cam.scrollX) + cam.width / 2;
    const midY = (cam.useBounds ? cam.clampY(cam.scrollY) : cam.scrollY) + cam.height / 2;
    return {
      x: rect.left + ((x - midX) * cam.zoom + this.scale.width / 2) * k,
      y: rect.top + ((y - midY) * cam.zoom + this.scale.height / 2) * k,
    };
  }

  /** Where the live soldier is on screen (px). */
  private liveOnScreen(): { x: number; y: number } | null {
    const at = this.worldRenderer.soldierRenderPos(this.liveId, 1);
    return at && this.worldToScreen(at.x, at.y);
  }

  /** The strip at the bottom of the view that the buttons take (canvas px). */
  private bottomRow(): number {
    const { height } = this.cameras.main;
    const rs = this.services.renderScale?.() ?? 1;
    return Math.min(CAMERA.bottomRowPx * rs, CAMERA.bottomRowShare * height);
  }

  /** Moves the camera's goal down if the soldier would sit under the bottom row. */
  private aboveBottomRow(goal: Vec2, me: Vec2): Vec2 {
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    // A scope may leave the shooter behind.
    if (live && this.gunScope(live)) return goal;
    if (live?.steady && !live.mountedGun && live.roleId && !classLook(live.roleId).keepInView)
      return goal;
    const below = (this.cameras.main.height / 2 - this.bottomRow()) / (this.zoomGoal || 1);
    return { x: goal.x, y: Math.max(goal.y, me.y - below) };
  }

  /** The throw being aimed, to draw. */
  private throwLook(): RenderFrame['throwing'] {
    const weapon = this.source.aimingThrow?.() ?? null;
    if (!weapon) return null;
    const { grenade, molotov } = this.world.tuning;
    return weapon === 'grenade'
      ? { range: grenade.maxRange, blast: grenade.blastRadius }
      : { range: molotov.maxRange, blast: molotov.globTo };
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
    this.runners?.begin();
    this.runners?.rides(rs.rides(), t, this.world.tuning.spawn.leadInSeconds * TICKS_PER_SECOND);
    this.runners?.end();
    this.session.overlay?.respawnUpdate?.(time, cam.worldView);
  }

  /** Frame interval readout: EMA plus the worst frame of the last ~second. */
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

  /** Camera goal for a soldier at `pos` aiming at `aim`: look-ahead, capped on screen. */
  /**
   * (#79) The sniper's scope: dim everything outside a cone from the soldier to a circle (fixed
   * world radius per scope, `SCOPE_RADIUS`) round the reticle. Farther out, a narrower cone.
   */
  private drawScope(pointer: { x: number; y: number } | null): void {
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    const radius = live?.mountedGun
      ? this.gunScope(live)
        ? MOUNTED_SCOPE_RADIUS
        : undefined
      : live?.roleId
        ? SCOPE_RADIUS[baseRole(live.roleId)]
        : undefined;
    const me = live?.mountedGun ?? this.worldRenderer.soldierRenderPos(this.liveId, 1);
    // Touch scope mode, or (any controls) the Sniper's rifle up and settled.
    const rifleUp = live?.gun === 'sniper' && !!live.steady;
    const on = (!!this.source.scope || rifleUp) && !!radius && !!pointer && !!me && !!live?.alive;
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

  /** Looking through a mounted 88's scope. */
  private gunScope(live: SoldierView): boolean {
    return live.mountedGun?.kind === 'at' && !!this.source.scope;
  }

  private lookAhead(
    pos: { x: number; y: number },
    aim: number,
    aimDistance?: number,
  ): { x: number; y: number } {
    // The HQ holds the view still while a sign is open (its buttons mustn't slide).
    if (this.session.holdLookAhead?.()) {
      return { x: pos.x + this.ahead.x, y: pos.y + this.ahead.y };
    }
    const { display } = this.services;
    const cam = this.cameras.main;
    const live = this.view.soldiers.find((s) => s.id === this.liveId);
    // 'aim' (the default): look as far as this soldier can, zooming like a scope at
    // the far end.
    if (display.cameraLookAhead === 'aim' && live) {
      const t = this.world.tuning as unknown as Record<string, { range?: number } | undefined>;
      const weapon = roleDef(live.roleId).weapon;
      const mounted = live.mountedGun;
      const range =
        mounted?.max ??
        (isGun(live.gun)
          ? gunStats(this.world.tuning, live.gun, live.roleId).range
          : live.gun
            ? t[live.gun]?.range
            : undefined) ??
        (weapon === 'grenade' || weapon === 'molotov'
          ? this.world.tuning[weapon].maxRange
          : CAMERA.minReach);
      const move = this.lastInput.move;
      const { elevation } = this.world.tuning;
      const up = heightShare(this.world.map, elevation, live);
      const v = lookView({
        range: mounted ? range : range * withHeight(up, elevation.range),
        // A Sniper's pistol has no scope: no zoom.
        look: mounted
          ? this.gunScope(live)
            ? MOUNTED_SCOPE
            : MOUNTED_LOOK
          : live.gun === 'pistol'
            ? { ...classLook(live.roleId), maxZoom: 1 }
            : classLook(live.roleId),
        still: move.x === 0 && move.y === 0,
        // Any settled stance looks further and zooms its scope.
        braced: !!live.steady,
        setUp: !!live.steady,
        scope: !!live.steady,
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
    // A Sniper with its rifle up looks further ahead.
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

  /** Where echoes go next, on the ground (a setting, off unless chosen). */
  private drawForecast(alpha: number): void {
    const forecast = this.session.forecast?.();
    const ticks = this.services.forecastTicks?.() ?? 0;
    if (!this.services.display.echoPaths || !forecast || ticks <= 0) {
      this.forecastLayer.clear();
      return;
    }
    this.forecastLayer.draw(forecast, this.view, this.liveId, ticks, (id) =>
      this.worldRenderer.soldierRenderPos(id, alpha),
    );
  }

  /** Lead-in preview: a ghost arrow for the movement being held. */
  private drawGhost(on: boolean, alpha: number): void {
    const g = this.ghost;
    const m = this.lastInput.move;
    const len = Math.hypot(m.x, m.y);
    if (!on || len < 0.1) {
      // Clear once, not every frame.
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

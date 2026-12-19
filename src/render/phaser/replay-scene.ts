/**
 * (07-a) After-action replay scene ([D42]): plays the whole mission with every life at once while
 * the results screen shows. A `ReplayPlayer` (src/app/replay) does the simulation; this scene steps
 * it at the chosen speed, draws it with the battle renderer, and lets the camera director frame
 * every alive soldier. Read-only with respect to the sim.
 */
import Phaser from 'phaser';
import { advance, createFixedStepper, type FixedStepper } from '../../app/fixed-step';
import type { ReplaySource } from '../../app/replay/tape-player';
import { TICKS_PER_SECOND, type Tick } from '../../sim/core/time';
import type { WorldView } from '../../sim/view';
import {
  DEFAULT_DIRECTOR,
  framePoints,
  framing,
  initialCamera,
  stepCamera,
  type CameraState,
  type DirectorConfig,
  type FocusMoment,
} from '../director';
import type { SceneServices } from './services';
import { SoundBank } from './sound-bank';
import { WorldRenderer } from './world-renderer';
import { ArrivalSprites } from './arrival-sprites';
import type { SoldierRecord } from '../../contracts/mission';
import { recordedArrivals } from '../recorded-arrivals';

/** How long a key moment (death, capture, the win) stays in the framing. */
const MOMENT_HOLD_TICKS = 90;
/** No shots or deaths for this long = a quiet stretch (fast-forwarded when enabled). */
const QUIET_TICKS = 120;
const QUIET_SPEEDUP = 3;

export interface ReplayControls {
  readonly tick: Tick;
  readonly endTick: Tick;
  readonly playing: boolean;
  readonly speed: number;
  readonly quiet: boolean;
  togglePlay(): void;
  setSpeed(x: number): void;
  seek(tick: Tick): void;
  skipToEnd(): void;
  restart(): void;
  setSkipQuiet(on: boolean): void;
  /** (POC in-world respawn) Play / pause outright. */
  setPlaying(on: boolean): void;
  /** (POC) Hand the camera over: ease to this world point (and zoom) and stay there. */
  focus(x: number, y: number, zoom?: number): void;
  /** (POC) Give the camera back to the director (frame every alive soldier). */
  follow(): void;
  /** (POC) A world point in CSS px of the page (for DOM markers over the battlefield). */
  worldToScreen(x: number, y: number): { x: number; y: number };
  /** (POC) The replayed world as of the current tick. */
  readonly currentView: WorldView;
}

export interface ReplaySessionData {
  player: ReplaySource;
  /** Objective positions (framed near the end). */
  objectives: { x: number; y: number }[];
  /** Called once the scene is up, with its controls. */
  onReady(controls: ReplayControls): void;
  /** Screen px the overlays cover on each side (the camera frames what's left). */
  insets?(): { top: number; right: number; bottom: number; left: number };
  /** (POC in-world respawn) Start paused at this tick instead of playing from 0. */
  startTick?: Tick;
  /** (POC) Drag pans and the wheel zooms (the camera stops following the action). */
  pannable?: boolean;
  /** (PHASE25) The run's soldiers: their boats, trucks and parachutes are drawn coming in. */
  soldiers?: readonly SoldierRecord[];
}

/** (POC) Zoom of a `focus()` without one: close enough to read the fight. */
const FOCUS_ZOOM = 1;

function scaleInsets(
  i: { top: number; right: number; bottom: number; left: number },
  scale: number,
) {
  return {
    top: i.top / scale,
    right: i.right / scale,
    bottom: i.bottom / scale,
    left: i.left / scale,
  };
}

export class ReplayScene extends Phaser.Scene implements ReplayControls {
  private data0!: ReplaySessionData;
  private player!: ReplaySource;
  private stepper!: FixedStepper;
  private prevView!: WorldView;
  private view!: WorldView;
  private worldRenderer!: WorldRenderer;
  private arrivals!: ArrivalSprites;
  private arrivalPlan!: ReturnType<typeof recordedArrivals>;
  /**
   * (PHASE25) Battle time before 0:00, while the world holds at the start and the first boats,
   * trucks and parachutes come in (they arrive during the lead-in, before the tape begins).
   * 0 once the tape plays.
   */
  private preroll = 0;
  private prerolling = false;
  private sounds!: SoundBank;
  private cam!: CameraState;
  private moments: FocusMoment[] = [];
  private lastAction = 0;
  private highlight!: Phaser.GameObjects.Graphics;
  private _playing = true;
  private _speed = 1;
  private skipQuiet = true;
  /** (POC) Set: the camera holds here (focus / panning) instead of following the director. */
  private manual: { x: number; y: number; zoom: number } | null = null;

  constructor(private readonly services: SceneServices) {
    super('replay');
  }

  init(data: ReplaySessionData): void {
    this.data0 = data;
  }

  create(): void {
    this.player = this.data0.player;
    this.stepper = createFixedStepper(TICKS_PER_SECOND);
    this.view = this.player.view();
    this.prevView = this.view;
    this.moments = [];
    this.lastAction = 0;
    this._playing = true;
    this._speed = 1;
    this.sounds = new SoundBank(this, this.services.display);
    this.worldRenderer = new WorldRenderer(
      this,
      this.player.world.map,
      this.view,
      this.services.display,
      this.sounds,
      { spriteRadius: this.player.world.tuning.soldier.spriteRadius },
    );
    this.highlight = this.add.graphics().setDepth(44);
    this.arrivals = new ArrivalSprites(this, this.player.world.map, this.player.world.tuning);
    this.arrivalPlan = recordedArrivals(this.data0.soldiers ?? []);
    this.startPreroll();
    this.worldRenderer.groundScars.play(this.player.groundEvents);
    this.input.setDefaultCursor('default');
    const f = framing(this.points(), this.config(), this.home());
    this.cam = initialCamera(f);
    this.manual = null;
    if (this.data0.startTick !== undefined) {
      this._playing = false;
      this.seek(this.data0.startTick);
    }
    if (this.data0.pannable) this.enablePanning();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.sounds.destroy());
    this.data0.onReady(this);
  }

  // ---------- controls ----------

  get tick(): Tick {
    return this.player.tick;
  }
  get endTick(): Tick {
    return this.player.input.endTick;
  }
  get playing(): boolean {
    return this._playing && !this.player.ended;
  }
  get speed(): number {
    return this._speed;
  }
  get quiet(): boolean {
    return this.skipQuiet && this.player.tick - this.lastAction > QUIET_TICKS;
  }
  togglePlay(): void {
    if (this.player.ended) this.restart();
    else this._playing = !this._playing;
  }
  setSpeed(x: number): void {
    this._speed = x;
  }
  setSkipQuiet(on: boolean): void {
    this.skipQuiet = on;
  }
  seek(tick: Tick): void {
    this.preroll = 0;
    this.worldRenderer.speech.resetEmotes();
    this.player.seek(tick);
    this.view = this.player.view();
    this.prevView = this.view;
    this.worldRenderer.onStep(this.view, this.view, null, true);
    this.moments = this.moments.filter((m) => m.tick <= tick);
    this.lastAction = this.player.tick;
    // A jump in time is a cut: the camera snaps to the new framing instead of gliding there.
    // (POC) A camera the player holds stays where it is.
    if (!this.manual) this.cam = initialCamera(framing(this.points(), this.config(), this.home()));
  }
  setPlaying(on: boolean): void {
    this._playing = on;
  }
  get currentView(): WorldView {
    return this.view;
  }
  focus(x: number, y: number, zoom?: number): void {
    const z = zoom ?? Math.max(this.manual?.zoom ?? this.cam.zoom, FOCUS_ZOOM);
    this.manual = this.clampToMap({ x, y, zoom: z });
  }
  follow(): void {
    this.manual = null;
  }
  worldToScreen(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.scale.width;
    return {
      x: rect.left + ((x - cam.midPoint.x) * cam.zoom + this.scale.width / 2) * k,
      y: rect.top + ((y - cam.midPoint.y) * cam.zoom + this.scale.height / 2) * k,
    };
  }

  private clampToMap(m: { x: number; y: number; zoom: number }) {
    const map = this.player.world.map;
    const zMin = Math.min(this.scale.width / map.width, this.scale.height / map.height);
    return {
      x: Math.max(0, Math.min(map.width, m.x)),
      y: Math.max(0, Math.min(map.height, m.y)),
      zoom: Math.max(zMin * 0.9, Math.min(2.5, m.zoom)),
    };
  }

  /** Drag to pan, wheel to zoom: the camera is the player's from then on. */
  private enablePanning(): void {
    let last: { x: number; y: number } | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      last = { x: p.x, y: p.y };
    });
    this.input.on('pointerup', () => (last = null));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!last || !p.isDown) return;
      const zoom = this.cameras.main.zoom;
      const from = this.manual ?? { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
      this.manual = this.clampToMap({
        x: from.x - (p.x - last.x) / zoom,
        y: from.y - (p.y - last.y) / zoom,
        zoom: from.zoom,
      });
      // Panning moves the camera at once, no easing behind the finger.
      this.cam = { ...this.cam, x: this.manual.x, y: this.manual.y, vx: 0, vy: 0 };
      last = { x: p.x, y: p.y };
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      const from = this.manual ?? { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
      this.manual = this.clampToMap({ ...from, zoom: from.zoom * (dy > 0 ? 0.9 : 1.1) });
    });
  }

  skipToEnd(): void {
    this.seek(this.endTick);
  }
  restart(): void {
    this.seek(0);
    this.startPreroll();
    this._playing = true;
  }

  /** Hold at 0:00 while the first arrivals come in; those still on their way aren't drawn yet. */
  private startPreroll(): void {
    this.preroll = this.prerollStart();
    if (this.preroll >= 0) return;
    const coming = new Set(
      this.arrivalPlan.pending.filter((a) => a.spawnTick <= 0).map((a) => a.id),
    );
    const held = { ...this.view, soldiers: this.view.soldiers.filter((x) => !coming.has(x.id)) };
    this.worldRenderer.onStep(held, held, null, true);
  }

  /** How far before 0:00 the first arrival starts coming in (≤ 0). */
  private prerollStart(): number {
    const lead = this.player.world.tuning.spawn.leadInSeconds * TICKS_PER_SECOND;
    let from = 0;
    for (const a of this.arrivalPlan.pending) {
      from = Math.min(from, (a.arrival?.rideTick ?? a.spawnTick) - lead);
    }
    return Math.max(from, -lead);
  }

  /** The battle time drawn now (fractional, negative during the pre-roll). */
  private drawTick(alpha: number): number {
    return this.preroll < 0 ? this.preroll : this.view.tick + alpha;
  }

  // ---------- frame ----------

  override update(time: number, delta: number): void {
    const speed = this._speed * (this.quiet ? QUIET_SPEEDUP : 1);
    if (this.preroll < 0 && this.playing) {
      this.preroll = Math.min(0, this.preroll + (delta / 1000) * TICKS_PER_SECOND * this._speed);
    }
    const holding = this.preroll < 0;
    if (!holding && this.prerolling) this.worldRenderer.onStep(this.view, this.view, null, true);
    this.prerolling = holding;
    const { steps, alpha } = advance(
      this.stepper,
      this.playing && !holding ? delta : 0,
      speed,
      Math.ceil(4 * speed),
    );
    for (let i = 0; i < steps; i++) {
      if (!this.player.step()) break;
      this.prevView = this.view;
      this.view = this.player.view();
      this.collectMoments(this.view);
      this.worldRenderer.onStep(this.prevView, this.view, null);
    }
    const cfg = this.config();
    const target = this.manual ?? framing(this.points(), cfg, this.home());
    // The camera eases in battle time, so it keeps up at 2×/4× and in fast-forwarded stretches.
    const camDt = Math.min(0.1, delta / 1000) * (this.playing ? speed : 1);
    this.cam = stepCamera(this.cam, target, camDt, cfg.omega);
    const cam = this.cameras.main;
    const scale = this.services.renderScale?.() ?? 1;
    cam.setZoom(this.cam.zoom * scale);
    cam.centerOn(this.cam.x, this.cam.y);
    this.worldRenderer.groundScars.play(this.player.groundEvents);
    this.worldRenderer.render({
      alpha: this.player.ended ? 1 : alpha,
      nowMs: time,
      liveId: null,
      pointer: null,
    });
    this.drawArrivals(this.drawTick(this.player.ended ? 1 : alpha));
    this.drawHighlight();
  }

  /** (PHASE25) Soldiers and vehicles on their way in, before the tape has them. */
  private drawArrivals(tick: number): void {
    const lead = this.player.world.tuning.spawn.leadInSeconds * TICKS_PER_SECOND;
    this.arrivals.begin();
    this.arrivals.rides(this.arrivalPlan.rides, tick, lead);
    this.arrivals.pending(this.arrivalPlan.pending, tick, lead);
    this.arrivals.end();
  }

  private config(): DirectorConfig {
    const map = this.player.world.map;
    const scale = this.services.renderScale?.() ?? 1;
    return {
      ...DEFAULT_DIRECTOR,
      viewW: this.scale.width / scale,
      viewH: this.scale.height / scale,
      mapW: map.width,
      mapH: map.height,
      ...(this.data0.insets ? { insets: scaleInsets(this.data0.insets(), scale) } : {}),
    };
  }

  private home(): { x: number; y: number } {
    const map = this.player.world.map;
    return { x: map.width / 2, y: map.height / 2 };
  }

  /** Alive, moving soldiers (O statics stand still: not framed), recent moments, the objective at the end. */
  private points(): { x: number; y: number }[] {
    const alive = this.view.soldiers.filter(
      (s) => s.alive && (s.role === 'echo' || s.role === 'interrupted' || s.role === 'live'),
    );
    const pts = framePoints(alive, this.moments, this.player.tick, MOMENT_HOLD_TICKS);
    // (PHASE25) Soldiers on their way in: frame where they'll land.
    const lead = this.player.world.tuning.spawn.leadInSeconds * TICKS_PER_SECOND;
    for (const a of this.arrivalPlan.pending) {
      const from = (a.arrival?.rideTick ?? a.spawnTick) - lead;
      const now = this.drawTick(0);
      if (now < from || now >= a.spawnTick) continue;
      const sp = this.player.world.map.spawnPoints.find((p) => p.id === a.spawnPointId);
      const at = a.position ?? sp?.position;
      if (at) pts.push({ x: at.x, y: at.y });
    }
    if (this.player.input.endTick - this.player.tick < 3 * TICKS_PER_SECOND) {
      pts.push(...this.data0.objectives);
    }
    return pts;
  }

  private collectMoments(v: WorldView): void {
    for (const e of v.events) {
      if (e.kind === 'shotFired' || e.kind === 'grenadeThrown') this.lastAction = v.tick;
      if (e.kind === 'soldierDied') {
        const s = v.soldiers.find((x) => x.id === e.id);
        if (s) this.moments.push({ x: s.x, y: s.y, tick: v.tick });
        this.lastAction = v.tick;
      } else if (e.kind === 'objectiveDestroyed') {
        const o = v.objectives.find((x) => x.id === e.id);
        if (o) this.moments.push({ x: o.x, y: o.y, tick: v.tick });
        this.lastAction = v.tick;
      } else if (e.kind === 'captureStageChanged') {
        const c = v.capturePoints.find((x) => x.id === e.id);
        if (c) this.moments.push({ x: c.x, y: c.y, tick: v.tick });
      }
    }
    if (this.moments.length > 64) this.moments.splice(0, this.moments.length - 64);
  }

  /** The soldier who landed the winning blow: a gold ring. */
  private drawHighlight(): void {
    const g = this.highlight;
    g.clear();
    const id = this.player.input.winnerId;
    const s = id ? this.view.soldiers.find((x) => x.id === id) : undefined;
    if (!s || !s.alive) return;
    g.lineStyle(3, 0xffd34d, 0.95);
    g.strokeCircle(s.x, s.y, 24);
  }
}

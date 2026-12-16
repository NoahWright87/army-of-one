/**
 * (PHASE17) The dev arena's battlefield ([D142]): draws an arena world, plays it (AI on both
 * sides) once GO is pressed, and reports taps on the field (to place cover) while setting up.
 * The DOM panel (`src/ui/arena/arena-panel.ts`) owns the setup and calls `loadFight` / `go`.
 */
import Phaser from 'phaser';
import { advance, createFixedStepper, type FixedStepper } from '../../app/fixed-step';
import {
  ARENA_H,
  ARENA_W,
  arenaMaxTicks,
  arenaState,
  arenaStep,
  createArenaWorld,
  retuneArenaWorld,
  type ArenaConfig,
  type ArenaState,
} from '../../gen/arena';
import { cellCentre, fieldOf, readAll } from '../../sim/ai/field';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { teamOf } from '../../sim/entities/soldier';
import { getView, type World } from '../../sim/sim';
import type { WorldView } from '../../sim/view';
import { DEPTH } from '../depth';
import type { HeatView } from '../../ui/arena/arena-panel';
import type { SceneServices } from './services';
import { SoundBank } from './sound-bank';
import { WorldRenderer } from './world-renderer';

export interface ArenaHooks {
  /** A tap on the field while setting up (world units). */
  onTap(x: number, y: number): void;
  /** On load, every step while fighting, and at the end. */
  onState(s: ArenaState): void;
  /** The scene started without a fight to show: load one. */
  onReady?(): void;
}

interface ArenaData {
  cfg: ArenaConfig;
  seed: number;
  /** Start fighting at once (auto-repeat). */
  go?: boolean;
}

/** Stripes per heat-map cell when danger and opportunity are drawn together. */
const HEAT_STRIPES = 8;

export class ArenaScene extends Phaser.Scene {
  hooks: ArenaHooks | null = null;
  private data0: ArenaData | null = null;
  private world: World | null = null;
  private view: WorldView | null = null;
  private worldRenderer: WorldRenderer | null = null;
  private stepper: FixedStepper = createFixedStepper(TICKS_PER_SECOND);
  private running = false;
  private speed = 1;
  /** (2026-12, [D202]) Debug: whose battlefield field is drawn, if anyone's. */
  private heat: HeatView | null = null;
  private heatGfx: Phaser.GameObjects.Graphics | null = null;

  constructor(private readonly services: SceneServices) {
    super('arena');
  }

  init(data: ArenaData | undefined): void {
    if (data?.cfg) this.data0 = data;
  }

  create(): void {
    const sounds = new SoundBank(this, this.services.display);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => sounds.destroy());
    this.running = false;
    this.stepper = createFixedStepper(TICKS_PER_SECOND);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.running) return;
      const at = this.cameras.main.getWorldPoint(p.x, p.y);
      const { w, h } = this.dims();
      if (at.x < 0 || at.y < 0 || at.x > w || at.y > h) return;
      this.hooks?.onTap(at.x, at.y);
    });
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.fit());
    this.fit();
    if (!this.data0) {
      this.hooks?.onReady?.();
      return;
    }
    this.world = createArenaWorld(this.data0.cfg, this.data0.seed);
    this.view = getView(this.world);
    this.worldRenderer = new WorldRenderer(
      this,
      this.world.map,
      this.view,
      this.services.display,
      sounds,
      {
        spriteRadius: this.world.tuning.soldier.spriteRadius,
        roofAlpha: 0.22, // see the fights inside buildings
        showHiddenMines: true,
      },
    );
    this.heatGfx = this.add.graphics().setDepth(DEPTH.overlays);
    this.fit();
    this.hooks?.onState(arenaState(this.world, this.maxTicks()));
    if (this.data0.go) this.running = true;
  }

  /** Shows a fresh fight for this setup (not running). */
  loadFight(cfg: ArenaConfig, seed: number, go = false): void {
    this.scene.restart({ cfg, seed, go });
  }

  /** (2026-12) The Tuning tab: the running fight's AI takes the setup's numbers, carrying on. */
  retune(cfg: ArenaConfig): void {
    if (this.data0) this.data0 = { ...this.data0, cfg };
    if (this.world) retuneArenaWorld(this.world, cfg);
  }

  go(): void {
    if (this.world && !arenaState(this.world, this.maxTicks()).winner) this.running = true;
  }

  private maxTicks(): number {
    return this.data0 ? arenaMaxTicks(this.data0.cfg) : arenaMaxTicks({});
  }

  /** The field's size (the large arena is bigger than the default). */
  private dims(): { w: number; h: number } {
    return this.world
      ? { w: this.world.map.width, h: this.world.map.height }
      : { w: ARENA_W, h: ARENA_H };
  }

  setSpeed(x: number): void {
    this.speed = x;
  }

  setHeat(view: HeatView | null): void {
    this.heat = view;
  }

  /** The chosen side's heat map as it stands: danger red, opportunity blue, picked spots ringed. */
  private drawHeat(): void {
    const g = this.heatGfx;
    if (!g || !this.world) return;
    g.clear();
    if (!this.heat) return;
    const team = this.heat.side === 'left' ? 'player' : 'enemy';
    const mode = this.heat.mode;
    const f = fieldOf(this.world, team);
    if (!f) return;
    readAll(f);
    const half = f.cell / 2;
    for (let i = 0; i < f.walk.length; i++) {
      if (f.walk[i] !== 1) continue;
      const c = cellCentre(f, i);
      const d = f.danger[i]! / f.peak;
      const o = f.opp[1][i]! / f.peak;
      // Both: red and blue stripes across the cell, each as strong as its own value. One value:
      // the whole cell. Edge: what a soldier weighs when picking a spot to fight from (blue: it
      // would hit more than be hit; red: the reverse).
      if (mode === 'both') {
        const n = HEAT_STRIPES;
        const w = f.cell / n;
        for (let k = 0; k < n; k++) {
          const v = Math.min(1, k % 2 === 0 ? d : o);
          if (v < 0.02) continue;
          g.fillStyle(k % 2 === 0 ? 0xff2020 : 0x2040ff, 0.75 * Math.sqrt(v));
          g.fillRect(c.x - half + k * w, c.y - half, w, f.cell);
        }
        continue;
      }
      const edge = o - d;
      const v = Math.min(1, mode === 'danger' ? d : mode === 'opportunity' ? o : Math.abs(edge));
      if (v < 0.02) continue;
      const red = mode === 'danger' || (mode === 'edge' && edge < 0);
      g.fillStyle(red ? 0xff2020 : 0x2040ff, 0.65 * Math.sqrt(v));
      g.fillRect(c.x - half, c.y - half, f.cell, f.cell);
    }
    for (const s of this.world.state.soldiers) {
      const sp = s.ai?.spot;
      if (!s.alive || !sp || teamOf(s) !== team) continue;
      const col = sp.mode === 'safe' ? 0x40ffff : 0xffffff;
      g.lineStyle(2, col, 0.9);
      g.strokeCircle(sp.x, sp.y, half * 0.8);
      g.lineStyle(1, col, 0.5);
      g.lineBetween(s.x, s.y, sp.x, sp.y);
    }
  }

  private fit(): void {
    const cam = this.cameras.main;
    // The panel covers the right side on wide screens, the bottom on narrow ones.
    const wide = this.scale.width >= 720;
    const w = wide ? this.scale.width - 320 : this.scale.width;
    const h = wide ? this.scale.height : this.scale.height * 0.55;
    const { w: W, h: H } = this.dims();
    cam.setZoom(Math.min(w / W, h / H) * 0.96);
    // Centre the arena in the uncovered part.
    const z = cam.zoom;
    cam.centerOn(W / 2 + (this.scale.width - w) / 2 / z, H / 2 + (this.scale.height - h) / 2 / z);
  }

  override update(time: number, delta: number): void {
    if (!this.world || !this.worldRenderer || !this.view) return;
    const { steps, alpha } = advance(
      this.stepper,
      this.running ? delta : 0,
      this.speed,
      Math.ceil(4 * this.speed),
    );
    for (let i = 0; i < steps && this.running; i++) {
      arenaStep(this.world);
      const prev = this.view;
      this.view = getView(this.world);
      this.worldRenderer.onStep(prev, this.view, null);
      const st = arenaState(this.world, this.maxTicks());
      this.hooks?.onState(st);
      if (st.winner) this.running = false;
    }
    this.drawHeat();
    this.worldRenderer.render({
      alpha: this.running ? alpha : 1,
      nowMs: time,
      liveId: null,
      pointer: null,
    });
  }
}

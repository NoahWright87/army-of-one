/**
 * Draws the fog of war ([D219]) over the battlefield: a small picture of the screen's darkness,
 * stretched over it. Fully dark where nobody has ever looked; dark where we once did; dim where an
 * ally sees, or you do out of the corner of your eye; clear in front of you.
 */
import type Phaser from 'phaser';
import { FOG_LOOK, ROOF_LOOK } from '../../content/fog';
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../../sim/core/vec';
import type { WorldView } from '../../sim/view';
import { rectContains, type MapDef } from '../../sim/world/map';
import type { Eye, SightFan } from '../../sim/world/vision';
import { DEPTH } from '../depth';
import { FogModel, type FogLevel } from './fog-model';

const KEY = 'aoo-fog';
const ROOFS = 'aoo-roofs';

/** Ground lit through the fog: a disc `width` across, or a strip from `from` to `to`. */
export interface Beacon {
  from: Vec2;
  to?: Vec2;
  width: number;
}

export interface FogFrame {
  view: WorldView;
  eye: Eye | null;
  liveId: string | null;
  nowMs: number;
  /** Picking a spawn: the ground round the starting spawns is lit. */
  picking?: boolean;
  /** False: the fog lifts (the setting turned off). */
  on: boolean;
  /** Where the player is (or the camera, without one): that building has no roof. */
  viewer: Vec2;
  /** What the camera shows. */
  window: { x0: number; y0: number; x1: number; y1: number };
}

export class FogLayer {
  readonly model: FogModel;
  /** 0: lifted … 1: in full force. */
  strength = 0;
  private started = false;
  private lastMs = 0;
  private readonly alphas = new Map<string, number>();
  private readonly texture: Phaser.Textures.CanvasTexture | null;
  private readonly image: Phaser.GameObjects.Image | null = null;
  /** Everything ever seen, map-wide; and this frame's dim areas (drawn once, so they don't add up). */
  private readonly memory: CanvasRenderingContext2D;
  private readonly dim: CanvasRenderingContext2D;
  /** Round each starting spawn: what a soldier there would notice close by. */
  private readonly spawnLights: readonly Beacon[];
  private readonly roofTexture: Phaser.Textures.CanvasTexture | null;
  private readonly roofImage: Phaser.GameObjects.Image | null = null;
  private readonly roofDark: number[] = [];

  constructor(
    scene: Phaser.Scene,
    private readonly map: MapDef,
    tuning: Tuning,
    private readonly beacons: readonly Beacon[] = [],
  ) {
    this.model = new FogModel(map, tuning);
    this.spawnLights = map.spawnPoints
      .filter((s) => s.kind === 'initial')
      .map((s) => ({ from: s.position, width: 2 * tuning.vision.nearRadius }));
    const cell = FOG_LOOK.memoryCell;
    this.memory = canvas(Math.ceil(map.width / cell), Math.ceil(map.height / cell));
    this.dim = canvas(1, 1);
    if (scene.textures.exists(KEY)) scene.textures.remove(KEY);
    this.texture = scene.textures.createCanvas(KEY, 1, 1);
    if (this.texture) {
      this.image = scene.add.image(0, 0, KEY).setOrigin(0).setDepth(DEPTH.fog).setVisible(false);
    }
    if (scene.textures.exists(ROOFS)) scene.textures.remove(ROOFS);
    this.roofTexture = map.roofs?.length ? scene.textures.createCanvas(ROOFS, 1, 1) : null;
    if (this.roofTexture) {
      this.roofImage = scene.add.image(0, 0, ROOFS).setOrigin(0).setDepth(DEPTH.roofs);
    }
  }

  /** Remembers what our soldiers saw in earlier lives (a battle picked up again). */
  recall(views: Iterable<WorldView>): void {
    const once = new Set<string>();
    for (const v of views) this.remember(this.model.recall(v, once));
  }

  /** The mission starts over: everything is dark again. */
  forget(): void {
    this.model.forget();
    this.alphas.clear();
    const { canvas: c } = this.memory;
    this.memory.setTransform(1, 0, 0, 1, 0, 0);
    this.memory.clearRect(0, 0, c.width, c.height);
  }

  /** How visible an enemy is: 1 in sight … 0 hidden, easing between the two. */
  enemyAlpha(id: string): number {
    return 1 - this.strength * (1 - (this.alphas.get(id) ?? 0));
  }

  render(f: FogFrame): void {
    const dt = this.started ? Math.max(0, Math.min(0.1, (f.nowMs - this.lastMs) / 1000)) : Infinity;
    this.started = true;
    this.lastMs = f.nowMs;
    this.strength = ease(this.strength, f.on ? 1 : 0, dt / FOG_LOOK.liftSeconds);
    // Without the fog, roofs still open where we see in.
    if (f.on || this.roofTexture) {
      this.model.update(f.view, f.eye, f.liveId);
      this.remember(this.model.fresh);
      this.easeEnemies(f.view, dt);
    }
    const showing = this.strength > 0.001;
    this.image?.setVisible(showing).setAlpha(this.strength);
    this.renderRoofs(f, dt);
    if (showing && f.on) this.paint(f);
  }

  private easeEnemies(view: WorldView, dt: number): void {
    for (const s of view.soldiers) {
      if (s.role !== 'enemy') continue;
      const seen = this.model.seen.has(s.id);
      const seconds = seen ? FOG_LOOK.appearSeconds : FOG_LOOK.vanishSeconds;
      this.alphas.set(s.id, ease(this.alphas.get(s.id) ?? 0, seen ? 1 : 0, dt / seconds));
    }
  }

  /**
   * ([D253]) Roofs, darkened like the ground round them, cut open where one of us sees in: through
   * a door, or as far as a window lets. The building you're in has none.
   */
  private renderRoofs(f: FogFrame, dt: number): void {
    const { roofTexture: texture, roofImage: image } = this;
    const { x0, y0, x1, y1 } = f.window;
    const shown = (this.map.roofs ?? []).flatMap((roof, i) => {
      const dark = (this.roofDark[i] = ease(
        this.roofDark[i] ?? 1,
        // What's left of a roof is what we can't see past: never brighter than the fog's edge.
        Math.max(FOG_LOOK.dim, DARK[this.model.roofs[i]!]),
        dt / FOG_LOOK.vanishSeconds,
      ));
      const { x, y, w, h } = roof;
      const near = x < x1 && x + w > x0 && y < y1 && y + h > y0;
      return near && !rectContains(roof, f.viewer) ? [{ x, y, w, h, dark }] : [];
    });
    image?.setVisible(shown.length > 0);
    if (!texture || !image || !shown.length) return;
    // Whole texels of the world, so the seams don't shimmer as the camera moves.
    const cell = Math.max(x1 - x0, y1 - y0) / FOG_LOOK.roofTexels;
    const left = Math.floor(x0 / cell) * cell;
    const top = Math.floor(y0 / cell) * cell;
    const cols = Math.ceil((x1 - x0) / cell) + 1;
    const rows = Math.ceil((y1 - y0) / cell) + 1;
    if (texture.width !== cols || texture.height !== rows) {
      texture.setSize(cols, rows);
      image.setTexture(ROOFS);
    }
    const g = texture.context;
    g.globalCompositeOperation = 'source-over';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cols, rows);
    g.setTransform(1 / cell, 0, 0, 1 / cell, -left / cell, -top / cell);
    for (const { x, y, w, h, dark } of shown) {
      g.fillStyle = ROOF_LOOK.color;
      g.fillRect(x, y, w, h);
      g.fillStyle = ROOF_LOOK.seam;
      const first = Math.max(1, Math.floor((x0 - x) / ROOF_LOOK.seams));
      for (let s = first * ROOF_LOOK.seams; s < w && x + s < x1; s += ROOF_LOOK.seams) {
        g.fillRect(x + s - 1, y, 2, h);
      }
      g.strokeStyle = ROOF_LOOK.edge;
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      g.globalAlpha = dark * this.strength;
      g.fillStyle = FOG_LOOK.color;
      g.fillRect(x - 2, y - 2, w + 4, h + 4);
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#fff';
    const { live, seen } = this.model;
    for (const fan of live ? [...this.model.allyFans(), live] : this.model.allyFans()) {
      const r = Math.max(...fan.near, fan.edgeRange);
      const { x, y } = fan.eye;
      if (x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1) fillSight(g, fan);
    }
    for (const s of f.view.soldiers) {
      if (seen.has(s.id)) fillDisc(g, s.x, s.y, FOG_LOOK.bodyRadius);
    }
    g.globalCompositeOperation = 'source-over';
    texture.refresh();
    image.setPosition(left, top).setDisplaySize(cols * cell, rows * cell);
  }

  private remember(fans: readonly SightFan[]): void {
    const g = this.memory;
    const k = 1 / FOG_LOOK.memoryCell;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#fff';
    for (const fan of fans) fillSight(g, fan);
  }

  private paint(f: FogFrame): void {
    const { texture, image, dim } = this;
    if (!texture || !image) return;
    const { x0, y0, x1, y1 } = f.window;
    const w = x1 - x0;
    const h = y1 - y0;
    const k = FOG_LOOK.texels / Math.max(w, h);
    const cols = Math.max(1, Math.round(w * k));
    const rows = Math.max(1, Math.round(h * k));
    if (texture.width !== cols || texture.height !== rows) {
      texture.setSize(cols, rows);
      image.setTexture(KEY); // take the new size
    }
    if (dim.canvas.width !== cols || dim.canvas.height !== rows) {
      dim.canvas.width = cols;
      dim.canvas.height = rows;
    }
    const kx = cols / w;
    const ky = rows / h;

    // What any of us sees at all.
    dim.setTransform(1, 0, 0, 1, 0, 0);
    dim.clearRect(0, 0, cols, rows);
    dim.setTransform(kx, 0, 0, ky, -x0 * kx, -y0 * ky);
    dim.fillStyle = '#fff';
    const { live, seen } = this.model;
    for (const fan of this.model.allyFans()) {
      const r = fan.edgeRange;
      const { x, y } = fan.eye;
      if (x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1) fillSight(dim, fan);
    }
    if (live) fillSight(dim, live);
    for (const b of f.picking ? [...this.beacons, ...this.spawnLights] : this.beacons) {
      dim.lineCap = 'round';
      dim.strokeStyle = '#fff';
      dim.lineWidth = b.width;
      dim.beginPath();
      dim.moveTo(b.from.x, b.from.y);
      // A hair's length: a line of none draws nothing in some browsers.
      dim.lineTo(b.to?.x ?? b.from.x + 0.01, b.to?.y ?? b.from.y);
      dim.stroke();
    }
    const bodies = f.view.soldiers.filter((s) => seen.has(s.id));
    for (const s of bodies) fillDisc(dim, s.x, s.y, FOG_LOOK.bodyRadius);

    // Darkness, then the light cut out of it.
    const g = texture.context;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'copy';
    g.globalAlpha = FOG_LOOK.unseen;
    g.fillStyle = FOG_LOOK.color;
    g.fillRect(0, 0, cols, rows);
    g.globalCompositeOperation = 'destination-out';
    g.setTransform(kx, 0, 0, ky, -x0 * kx, -y0 * ky);
    g.globalAlpha = 1 - FOG_LOOK.remembered / FOG_LOOK.unseen;
    g.drawImage(this.memory.canvas, 0, 0, this.memoryW, this.memoryH);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1 - FOG_LOOK.dim / FOG_LOOK.remembered;
    g.drawImage(dim.canvas, 0, 0);
    if (live) {
      g.setTransform(kx, 0, 0, ky, -x0 * kx, -y0 * ky);
      g.globalAlpha = 1;
      g.fillStyle = '#fff';
      fillCone(g, live);
      fillDisc(g, live.eye.x, live.eye.y, FOG_LOOK.selfRadius);
      for (const s of bodies) {
        if (seen.get(s.id) === 'clear') fillDisc(g, s.x, s.y, FOG_LOOK.bodyRadius);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    texture.refresh();
    image.setPosition(x0, y0).setDisplaySize(w, h);
  }

  private get memoryW(): number {
    return this.memory.canvas.width * FOG_LOOK.memoryCell;
  }
  private get memoryH(): number {
    return this.memory.canvas.height * FOG_LOOK.memoryCell;
  }
}

const DARK: Record<FogLevel, number> = {
  clear: 0,
  dim: FOG_LOOK.dim,
  remembered: FOG_LOOK.remembered,
  unseen: FOG_LOOK.unseen,
};

/** Moves `v` toward `to` by `share` of the full way. */
function ease(v: number, to: number, share: number): number {
  return v < to ? Math.min(to, v + share) : Math.max(to, v - share);
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c.getContext('2d')!;
}

function fillDisc(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** All a soldier sees: its whole cone, and the ring close round it. */
function fillSight(g: CanvasRenderingContext2D, fan: SightFan): void {
  const { x, y } = fan.eye;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 0; i < fan.edge.length; i++) {
    const a = fan.start + i * fan.step;
    g.lineTo(x + Math.cos(a) * fan.edge[i]!, y + Math.sin(a) * fan.edge[i]!);
  }
  g.closePath();
  g.fill();
  g.beginPath();
  for (let i = 0; i < fan.near.length; i++) {
    const a = (i * 2 * Math.PI) / fan.near.length;
    g.lineTo(x + Math.cos(a) * fan.near[i]!, y + Math.sin(a) * fan.near[i]!);
  }
  g.closePath();
  g.fill();
}

/** Its clear cone. */
function fillCone(g: CanvasRenderingContext2D, fan: SightFan): void {
  const { x, y } = fan.eye;
  const mid = (fan.clear.length - 1) / 2;
  const rays = fan.clearHalf / fan.step;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = Math.ceil(mid - rays - 1e-6); i <= mid + rays + 1e-6; i++) {
    const a = fan.start + i * fan.step;
    const d = fan.clear[i]!;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

/**
 * Draws the fog of war ([D219]) over the battlefield: a small picture of the screen's darkness,
 * stretched over it. Fully dark where nobody has ever looked; dark where we once did; dim where an
 * ally sees, or you do out of the corner of your eye; clear in front of you. Light fades out
 * slowly ([D242], fog-grid.ts), and noises in the dark make rings ([D243], sound-ripples.ts).
 */
import Phaser from 'phaser';
import { FOG_LOOK, ROOF_LOOK } from '../../content/fog';
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../../sim/core/vec';
import type { WorldView } from '../../sim/view';
import { roofAt } from '../../sim/world/atmosphere';
import { rectContains, type MapDef } from '../../sim/world/map';
import { sightStretches, type Eye, type SightFan } from '../../sim/world/vision';
import { DEPTH } from '../depth';
import { JUMP_TICKS } from '../distant-sounds';
import { FogGrid, placeGrid } from './fog-grid';
import { FogModel, type FogLevel } from './fog-model';
import { RippleLayer } from './ripple-layer';
import { SoundRipples } from './sound-ripples';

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
  /** Where the player is (or the camera, without one): under a roof, all roofs are off. */
  viewer: Vec2;
  /** Rings round noises in the dark. */
  sounds: boolean;
  /** What the camera shows, and `WINDOW_MARGIN` round it. */
  window: { x0: number; y0: number; x1: number; y1: number };
}

export const WINDOW_MARGIN = 60;

export class FogLayer {
  readonly model: FogModel;
  /** 0: lifted … 1: in full force. */
  strength = 0;
  private started = false;
  private lastMs = 0;
  private lookedMs = -Infinity;
  private rippleTick = 0;
  private readonly grid = new FogGrid();
  private readonly ripples: SoundRipples;
  private readonly rippleLayer: RippleLayer;
  private pixels: ImageData | null = null;
  private window: FogFrame['window'] = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly alphas = new Map<string, number>();
  private readonly texture: Phaser.Textures.CanvasTexture | null;
  private readonly image: Phaser.GameObjects.Image | null = null;
  /** Everything ever seen, map-wide; this look's dim areas (drawn once, so they don't add up); */
  private readonly memory: CanvasRenderingContext2D;
  private readonly dim: CanvasRenderingContext2D;
  /** …and how dark it all should be. */
  private readonly goal: CanvasRenderingContext2D;
  /** Round each starting spawn: what a soldier there would notice close by. */
  private readonly spawnLights: readonly Beacon[];
  private readonly roofTexture: Phaser.Textures.CanvasTexture | null;
  private readonly roofImage: Phaser.GameObjects.Image | null = null;
  private readonly roofDark: number[] = [];
  /** 1: roofs on … 0: off, we're indoors. */
  private roofsOn = 1;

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
    this.goal = canvas(1, 1);
    this.ripples = new SoundRipples(tuning);
    this.rippleLayer = new RippleLayer(scene);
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
    this.grid.reset();
    this.ripples.clear();
    this.lookedMs = -Infinity;
    this.alphas.clear();
    const { canvas: c } = this.memory;
    this.memory.setTransform(1, 0, 0, 1, 0, 0);
    this.memory.clearRect(0, 0, c.width, c.height);
  }

  /** How visible an enemy is: 1 in sight … 0 hidden, easing between the two. */
  enemyAlpha(id: string): number {
    return 1 - this.strength * (1 - (this.alphas.get(id) ?? 0));
  }

  /** Once per sim step: noises our soldier `liveId` hears and can't see the cause of. */
  hear(prev: WorldView, cur: WorldView, liveId: string, hearing: number): void {
    if (this.strength < 0.5) return;
    const at = cur.soldiers.find((s) => s.id === liveId);
    if (!at?.alive) return;
    const w = this.window;
    this.ripples.hear(prev, cur, {
      at,
      liveId,
      hearing,
      inSight: (p) => this.model.inSight(p),
      onScreen: (p) => p.x > w.x0 && p.x < w.x1 && p.y > w.y0 && p.y < w.y1,
    });
  }

  render(f: FogFrame): void {
    const dt = this.started ? Math.max(0, Math.min(0.1, (f.nowMs - this.lastMs) / 1000)) : Infinity;
    this.started = true;
    this.lastMs = f.nowMs;
    this.strength = ease(this.strength, f.on ? 1 : 0, dt / FOG_LOOK.liftSeconds);
    // Who sees what doesn't need a new look every frame: the picture is pinned to the world, so
    // it only has to be there in time when the camera moves off it.
    this.window = f.window;
    const { x0, y0, x1, y1 } = f.window;
    const m = WINDOW_MARGIN - 10;
    // Without the fog, roofs still open where we see in.
    const look =
      (f.on || !!this.roofTexture) &&
      (!(f.nowMs >= this.lookedMs && f.nowMs - this.lookedMs < FOG_LOOK.everyMs) ||
        (f.on && !this.grid.covers({ x0: x0 + m, y0: y0 + m, x1: x1 - m, y1: y1 - m })));
    if (look) {
      this.model.update(f.view, f.eye, f.liveId);
      this.remember(this.model.fresh);
      for (const l of f.view.flares ?? []) {
        if (l.light > 0.3) fillDisc(this.memory, l.x, l.y, l.radius);
      }
    }
    if (f.on) this.easeEnemies(f.view, dt);
    const showing = this.strength > 0.001;
    this.image?.setVisible(showing).setAlpha(this.strength);
    if (look) {
      const since = Math.max(0, Math.min(0.1, (f.nowMs - this.lookedMs) / 1000)) || 0;
      if (f.on) this.paint(f, since);
      this.paintRoofs(f, since);
      this.lookedMs = f.nowMs;
    }
    const indoors = !!f.eye && !!roofAt(this.map, f.eye);
    this.roofsOn = ease(this.roofsOn, indoors ? 0 : 1, dt / ROOF_LOOK.liftSeconds);
    this.roofImage?.setAlpha(this.roofsOn);
    // In battle time, like the sounds the waves bring ([D245]).
    const ticks = f.view.tick - this.rippleTick;
    this.rippleTick = f.view.tick;
    if (!f.sounds || !f.on || f.picking || ticks < 0 || ticks > JUMP_TICKS) this.ripples.clear();
    else this.ripples.advance(ticks / 60);
    this.rippleLayer.draw(this.ripples.rings, this.grid, f.window, this.strength);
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
   * a door, or as far as a window lets. While you're indoors there are none at all: connected
   * rooms have a roof each. Without a soldier, only the one under the camera is off.
   */
  private paintRoofs(f: FogFrame, dt: number): void {
    const { roofTexture: texture, roofImage: image } = this;
    const { x0, y0, x1, y1 } = f.window;
    const shown = (this.map.roofs ?? []).flatMap((roof, i) => {
      const dark = (this.roofDark[i] = ease(
        this.roofDark[i] ?? 1,
        // What's left of a roof is what we can't see past: never brighter than the fog's edge.
        Math.max(FOG_LOOK.dim, DARK[this.model.roofs[i]!]),
        dt / FOG_LOOK.darkenSeconds,
      ));
      const { x, y, w, h } = roof;
      const near = x < x1 && x + w > x0 && y < y1 && y + h > y0;
      const open = !f.eye && rectContains(roof, f.viewer);
      return near && !open ? [{ x, y, w, h, dark }] : [];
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

  private paint(f: FogFrame, dt: number): void {
    const { texture, image, dim, grid } = this;
    if (!texture || !image) return;
    grid.moveTo(placeGrid(f.window, FOG_LOOK.texels));
    const { cell, cx, cy, cols, rows } = grid.place;
    const x0 = cx * cell;
    const y0 = cy * cell;
    const x1 = x0 + cols * cell;
    const y1 = y0 + rows * cell;
    if (texture.width !== cols || texture.height !== rows) {
      texture.setSize(cols, rows);
      image.setTexture(KEY); // take the new size
    }
    for (const { canvas: c } of [dim, this.goal]) {
      if (c.width === cols && c.height === rows) continue;
      c.width = cols;
      c.height = rows;
    }
    const kx = 1 / cell;
    const ky = kx;

    // What any of us sees at all.
    dim.setTransform(1, 0, 0, 1, 0, 0);
    dim.clearRect(0, 0, cols, rows);
    dim.setTransform(kx, 0, 0, ky, -x0 * kx, -y0 * ky);
    dim.fillStyle = '#fff';
    const { live, seen } = this.model;
    const fans = this.model.allyFans().filter(({ edgeRange: r, eye: { x, y } }) => {
      return x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1;
    });
    if (live) fans.push(live);
    // Known ground that only smoke hides: half lit, whoever's smoke it is.
    const smoked = fans.filter((fan) => fan.unsmoked);
    if (smoked.length > 0) {
      for (const fan of smoked) fillFan(dim, fan, fan.unsmoked!);
      dim.globalCompositeOperation = 'destination-in';
      dim.globalAlpha =
        (FOG_LOOK.remembered - FOG_LOOK.veiled) / (FOG_LOOK.remembered - FOG_LOOK.dim);
      dim.drawImage(this.memory.canvas, 0, 0, this.memoryW, this.memoryH);
      dim.globalAlpha = 1;
      dim.globalCompositeOperation = 'source-over';
    }
    for (const fan of fans) fillSight(dim, fan);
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
    // ([D294]) An alarm flare lights the ground under it.
    for (const l of f.view.flares ?? []) fillDisc(dim, l.x, l.y, l.radius * Math.sqrt(l.light));
    const bodies = f.view.soldiers.filter((s) => seen.has(s.id));
    for (const s of bodies) fillDisc(dim, s.x, s.y, FOG_LOOK.bodyRadius);

    // Darkness, then the light cut out of it.
    const g = this.goal;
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

    // Toward that, slowly.
    grid.fade(
      g.getImageData(0, 0, cols, rows).data,
      FOG_LOOK.blur,
      (dt / FOG_LOOK.darkenSeconds) * FOG_LOOK.remembered,
      dt / FOG_LOOK.lightSeconds,
    );
    if (this.pixels?.width !== cols || this.pixels.height !== rows) {
      this.pixels = new ImageData(cols, rows);
      const c = Phaser.Display.Color.HexStringToColor(FOG_LOOK.color);
      new Uint32Array(this.pixels.data.buffer).fill((c.blue << 16) | (c.green << 8) | c.red);
    }
    const { data } = this.pixels;
    const { dark } = grid;
    for (let i = 0; i < dark.length; i++) data[4 * i + 3] = dark[i]! * 255 + 0.5;
    texture.context.putImageData(this.pixels, 0, 0);
    texture.refresh();
    image.setPosition(x0, y0).setDisplaySize(cols * cell, rows * cell);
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
  // Read back at every look: kept off the GPU.
  return c.getContext('2d', { willReadFrequently: true })!;
}

function fillDisc(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** All a soldier sees: its whole cone, and the ring close round it. */
function fillSight(g: CanvasRenderingContext2D, fan: SightFan): void {
  const { x, y } = fan.eye;
  fillFan(g, fan, fan.edge);
  g.beginPath();
  for (let i = 0; i < fan.near.length; i++) {
    const a = (i * 2 * Math.PI) / fan.near.length;
    g.lineTo(x + Math.cos(a) * fan.near[i]!, y + Math.sin(a) * fan.near[i]!);
  }
  g.closePath();
  g.fill();
}

/** The cone, as far as `reach` along each ray. */
function fillFan(g: CanvasRenderingContext2D, fan: SightFan, reach: Float32Array): void {
  if (fan.hidden) return fillStretches(g, fan, reach, 0, reach.length - 1);
  const { x, y } = fan.eye;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 0; i < reach.length; i++) {
    const a = fan.start + i * fan.step;
    g.lineTo(x + Math.cos(a) * reach[i]!, y + Math.sin(a) * reach[i]!);
  }
  g.closePath();
  g.fill();
}

/** The same over hilly land ([D311]): ray by ray, without what hills hide. */
function fillStretches(
  g: CanvasRenderingContext2D,
  fan: SightFan,
  reach: Float32Array,
  first: number,
  last: number,
): void {
  const { x, y } = fan.eye;
  const half = fan.step * 0.6; // a little over: no gaps between them
  g.beginPath();
  for (let i = first; i <= last; i++) {
    const a = fan.start + i * fan.step;
    const [c0, s0, c1, s1] = [
      Math.cos(a - half),
      Math.sin(a - half),
      Math.cos(a + half),
      Math.sin(a + half),
    ];
    const parts = sightStretches(fan, i, reach[i]!);
    for (let k = 0; k < parts.length; k += 2) {
      const [near, far] = [parts[k]!, parts[k + 1]!];
      g.moveTo(x + c0 * near, y + s0 * near);
      g.lineTo(x + c0 * far, y + s0 * far);
      g.lineTo(x + c1 * far, y + s1 * far);
      g.lineTo(x + c1 * near, y + s1 * near);
      g.closePath();
    }
  }
  g.fill();
}

/** Its clear cone. */
function fillCone(g: CanvasRenderingContext2D, fan: SightFan): void {
  const { x, y } = fan.eye;
  const mid = (fan.clear.length - 1) / 2;
  const rays = fan.clearHalf / fan.step;
  if (fan.hidden) {
    const first = Math.ceil(mid - rays - 1e-6);
    return fillStretches(g, fan, fan.clear, first, Math.floor(mid + rays + 1e-6));
  }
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

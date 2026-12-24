/**
 * (PHASE26) Draws the fire: flickering flames per burning cell (bigger with more heat), the light
 * they throw through fog and rain, burnt-out bush, soldiers on fire and flamethrower jets.
 * Placeholder look: soft blobs drawn in code. Reads the view only.
 */
import Phaser from 'phaser';
import { hash01 } from '../../sim/core/hash';
import type { SimEvent } from '../../sim/events';
import type { WorldView } from '../../sim/view';
import { fireScape } from '../../sim/world/fire-view';
import { DEPTH } from '../depth';

const FLAME = 'aoo-flame';
const EMBER = 'aoo-embers';
const GLOW = 'aoo-fire-glow';
/** The flame at a nozzle keeps showing this many ticks after its last burst. */
const JET_TICKS = 9;
const { ADD, NORMAL } = Phaser.BlendModes;

type Img = Phaser.GameObjects.Image;

interface Jet {
  tick: number;
  x: number;
  y: number;
  angle: number;
}

export class FireLayer {
  private readonly pool: Img[] = [];
  private used = 0;
  private readonly ash: Phaser.GameObjects.Graphics;
  private burntDrawn: readonly number[] | null = null;
  private readonly jets = new Map<string, Jet>();

  constructor(private readonly scene: Phaser.Scene) {
    this.ash = scene.add.graphics().setDepth(DEPTH.walls - 0.5);
    blob(scene, FLAME, 64, [
      [0, 'rgba(255,244,190,1)'],
      [0.25, 'rgba(255,190,70,0.95)'],
      [0.6, 'rgba(240,90,20,0.6)'],
      [1, 'rgba(160,30,0,0)'],
    ]);
    blob(scene, EMBER, 64, [
      [0, 'rgba(255,150,40,0.95)'],
      [0.45, 'rgba(225,75,15,0.8)'],
      [0.75, 'rgba(120,30,8,0.45)'],
      [1, 'rgba(40,12,5,0)'],
    ]);
    blob(scene, GLOW, 128, [
      [0, 'rgba(255,170,80,0.7)'],
      [0.5, 'rgba(255,120,40,0.25)'],
      [1, 'rgba(255,90,20,0)'],
    ]);
  }

  record(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.kind !== 'flameSprayed') continue;
      const { tick, fromX: x, fromY: y, angle } = e;
      this.jets.set(e.by, { tick, x, y, angle });
    }
  }

  render(
    view: WorldView,
    nowMs: number,
    soldierAt: (id: string) => { x: number; y: number } | null,
    /** Where the hose ends on screen, if the art knows. */
    muzzleAt: (id: string) => { x: number; y: number; angle: number } | undefined = () => undefined,
  ) {
    this.used = 0;
    const cam = this.scene.cameras.main.worldView;
    const inView = (x: number, y: number, m: number) =>
      x > cam.x - m && y > cam.y - m && x < cam.right + m && y < cam.bottom + m;
    const { fire } = view;
    this.drawAsh(fire);
    if (fire) {
      const { cell, cols, heat, max } = fire;
      for (let k = 0; k < heat.length; k += 2) {
        const i = heat[k]!;
        const x = ((i % cols) + 0.5) * cell;
        const y = (Math.floor(i / cols) + 0.5) * cell;
        if (inView(x, y, cell * 2)) this.flames(i, x, y, cell, heat[k + 1]! / max, nowMs);
      }
      for (const l of fireScape(fire)!.lights) {
        if (!inView(l.x, l.y, l.radius)) continue;
        const flicker = 0.92 + 0.08 * Math.sin(nowMs / 90 + l.x);
        this.put(GLOW, l.x, l.y, l.radius * 2 * flicker, DEPTH.overlays - 1.5).setAlpha(
          0.12 + 0.28 * l.strength,
        );
      }
    }
    for (const s of view.soldiers) {
      if (!s.burning || !s.alive) continue;
      const p = soldierAt(s.id);
      if (p && inView(p.x, p.y, 60)) this.licks(s.id, p.x, p.y, 16, 0.35 + 0.65 * s.burning, nowMs);
    }
    const hoses = [...this.jets].flatMap(([by, j]) => {
      const tip = muzzleAt(by);
      return tip ? [{ j, reach: Math.hypot(tip.x - j.x, tip.y - j.y) }] : [];
    });
    for (const g of view.fireGlobs ?? []) {
      // Fuel still inside the hose isn't seen yet.
      const inside =
        !g.splash && hoses.some(({ j, reach }) => Math.hypot(g.x - j.x, g.y - j.y) < reach);
      if (!inside && inView(g.x, g.y, 60)) this.glob(g, nowMs);
    }
    for (const [by, j] of this.jets) {
      const age = view.tick - j.tick;
      if (age < 0 || age > JET_TICKS) this.jets.delete(by);
      else if (inView(j.x, j.y, 120)) this.nozzle(by, j, nowMs, muzzleAt(by));
    }
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.setVisible(false);
  }

  private put(key: string, x: number, y: number, size: number, depth: number, blend = ADD): Img {
    let im = this.pool[this.used];
    if (!im) {
      im = this.scene.add.image(0, 0, key);
      this.pool.push(im);
    }
    this.used++;
    return im
      .setVisible(true)
      .setTexture(key)
      .setBlendMode(blend)
      .setPosition(x, y)
      .setDisplaySize(size, size)
      .setDepth(depth);
  }

  /** One cell: a glowing bed (off its grid, so it doesn't look tiled) and tongues above it. */
  private flames(i: number, x: number, y: number, cell: number, share: number, now: number): void {
    const seed = hash01(`bed${i}`);
    const bx = x + (seed - 0.5) * cell * 0.7;
    const by = y + (hash01(`bed${i}:y`) - 0.5) * cell * 0.7;
    const breathe = 0.9 + 0.1 * Math.sin(now / (150 + 90 * seed) + seed * 9);
    this.put(
      EMBER,
      bx,
      by,
      cell * (1.2 + 1.1 * share) * breathe,
      DEPTH.decals + 0.5,
      NORMAL,
    ).setAlpha(0.45 + 0.45 * share);
    this.licks(String(i), x, y, cell * 0.55, share, now);
  }

  private licks(id: string, x: number, y: number, r: number, share: number, now: number): void {
    const n = share > 0.55 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const seed = hash01(`${id}:${k}`);
      const t = (now / (420 + 260 * seed) + seed * 7) % 1;
      const px = x + (hash01(`${id}:x${k}`) - 0.5) * r * 2.4 + Math.sin(now / 120 + seed * 9) * 2;
      const py = y + (hash01(`${id}:y${k}`) - 0.5) * r * 2 - t * r * (0.9 + share);
      const size = r * (0.8 + 1.3 * share) * (1 - 0.55 * t);
      this.put(FLAME, px, py, size, DEPTH.effects - 2, NORMAL)
        .setScale(size / 64, (size * 1.5) / 64)
        .setAlpha((1 - t) * (0.45 + 0.45 * share));
    }
  }

  /** Fuel in the air: a stream swells as it goes; a Molotov's splash arcs up and over. */
  private glob(g: NonNullable<WorldView['fireGlobs']>[number], now: number): void {
    const flicker = 0.85 + 0.3 * hash01(`${g.id}:${Math.floor(now / 50)}`);
    if (g.splash) {
      const hop = 34 * Math.sin(Math.PI * Math.min(1, g.flown));
      this.put(EMBER, g.x, g.y - hop, 30 * flicker, DEPTH.effects - 1.6, NORMAL).setAlpha(0.9);
      this.put(FLAME, g.x, g.y - hop, 20 * flicker, DEPTH.effects - 1.5, NORMAL).setAlpha(1);
      return;
    }
    const size = (12 + 22 * g.flown) * flicker;
    this.put(EMBER, g.x, g.y, size * 1.5, DEPTH.effects - 1.6, NORMAL).setAlpha(0.8);
    this.put(FLAME, g.x, g.y, size, DEPTH.effects - 1.5, NORMAL).setAlpha(1);
  }

  /** The lit end of the hose. */
  private nozzle(
    by: string,
    j: Jet,
    now: number,
    tip?: { x: number; y: number; angle: number },
  ): void {
    const { x: x0, y: y0, angle } = tip ?? j;
    for (let k = 0; k < 4; k++) {
      const t = (k / 4 + now / 160) % 1;
      const d = (tip ? 2 : 16) + 34 * t;
      const side = (hash01(`${by}:${k}`) - 0.5) * 6;
      const x = x0 + Math.cos(angle) * d - Math.sin(angle) * side;
      const y = y0 + Math.sin(angle) * d + Math.cos(angle) * side;
      this.put(FLAME, x, y, 9 + 9 * t, DEPTH.effects - 1.5, NORMAL).setAlpha(0.9 - 0.4 * t);
    }
  }

  /** Burnt-away bush: charred ground over the leaves. */
  private drawAsh(fire: WorldView['fire']): void {
    const burnt = fire?.burnt ?? null;
    if (burnt === this.burntDrawn) return;
    this.burntDrawn = burnt;
    const g = this.ash;
    g.clear();
    if (!fire) return;
    const { cell, cols } = fire;
    for (const i of fire.burnt) {
      const x = (i % cols) * cell;
      const y = Math.floor(i / cols) * cell;
      g.fillStyle(0x2b2520, 1).fillRoundedRect(x - 2, y - 2, cell + 4, cell + 4, 7);
    }
    for (const i of fire.burnt) {
      const x = (i % cols) * cell;
      const y = Math.floor(i / cols) * cell;
      for (let k = 0; k < 4; k++) {
        const a = hash01(`ash${i}:${k}`);
        const b = hash01(`ash${i}:b${k}`);
        g.fillStyle(k % 2 ? 0x4a423b : 0x17130f, 0.8).fillCircle(
          x + a * cell,
          y + b * cell,
          2 + 4 * hash01(`ash${i}:r${k}`),
        );
      }
    }
  }
}

function blob(
  scene: Phaser.Scene,
  key: string,
  size: number,
  stops: readonly (readonly [number, string])[],
): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, size, size);
  if (!texture) return;
  const ctx = texture.context;
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  texture.refresh();
}

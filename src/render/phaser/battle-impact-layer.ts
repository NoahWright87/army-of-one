import type Phaser from 'phaser';
import { hash01 } from '../../sim/core/hash';
import type { ImpactEvent } from '../../sim/events';
import { rayRect } from '../../sim/world/collision';
import type { MapDef } from '../../sim/world/map';
import { DEPTH } from '../depth';

const STAIN_TICKS = 720;
const CASING_TICKS = 95;
const SPRAY_TICKS = 22;
type Wound = NonNullable<Extract<ImpactEvent, { kind: 'damaged' }>['wound']>;

/** Presentation only. History is indexed by battle tick so seeking restores marks and casings. */
export class BattleImpactLayer {
  private events: ImpactEvent[] = [];
  private readonly stainCenters = new WeakMap<Wound, readonly { x: number; y: number }[]>();
  private readonly ground: Phaser.GameObjects.Graphics;
  private readonly spray: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly map: MapDef,
  ) {
    this.ground = scene.add.graphics().setDepth(DEPTH.walls + 0.1);
    this.spray = scene.add.graphics().setDepth(DEPTH.effects);
  }

  add(event: ImpactEvent): void {
    this.events.push(event);
  }

  reset(): void {
    this.events = [];
  }

  private after(tick: number): number {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.events[mid]!.tick <= tick) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  render(tick: number, view: Phaser.Geom.Rectangle, live: boolean): void {
    this.ground.clear();
    this.spray.clear();
    const first = this.after(tick - STAIN_TICKS);
    const end = this.after(tick);
    let wounds = 0;
    let casings = 0;
    for (let i = end - 1; i >= first && (wounds < 80 || casings < 64); i--) {
      const event = this.events[i]!;
      const age = tick - event.tick;
      if (event.kind === 'damaged') {
        const wound = event.wound;
        if (!wound || wounds >= 80 || !this.visible(wound.x, wound.y, view)) continue;
        this.drawWound(wound, age, `${event.target}:${event.by}:${event.tick}:${event.amount}`);
        wounds++;
      } else if (
        casings < 64 &&
        age < CASING_TICKS &&
        this.visible(event.fromX, event.fromY, view)
      ) {
        this.drawCasing(event, age);
        casings++;
      }
    }
    if (live && first > 256) this.events = this.events.slice(first);
  }

  private visible(x: number, y: number, view: Phaser.Geom.Rectangle): boolean {
    return (
      x >= view.x - 110 && x <= view.right + 110 && y >= view.y - 110 && y <= view.bottom + 110
    );
  }

  private centers(wound: Wound, size: number): readonly { x: number; y: number }[] {
    const cached = this.stainCenters.get(wound);
    if (cached) return cached;
    const { x, y, angle } = wound;
    const centers = [-1, 1].map((side) => {
      const dir = { x: Math.cos(angle) * side, y: Math.sin(angle) * side };
      let distance = size * (side > 0 ? 1.65 : 0.62);
      for (const wall of this.map.walls) {
        const hit = rayRect(wound, dir, wall);
        if (hit !== null && hit < distance) distance = hit;
      }
      return { x: x + dir.x * distance, y: y + dir.y * distance };
    });
    this.stainCenters.set(wound, centers);
    return centers;
  }

  private drawWound(wound: Wound, age: number, seed: string): void {
    const { x, y, angle, force, blast } = wound;
    const size = Math.min(44, 6 + 1.7 * Math.sqrt(force));
    const fade = Math.min(1, (STAIN_TICKS - age) / 160);
    const centers = this.centers(wound, size);
    for (const side of [-1, 1]) {
      const { x: cx, y: cy } = centers[side > 0 ? 1 : 0]!;
      const radius = size * (side > 0 ? 0.73 : 0.32);
      for (let i = 0; i < (side > 0 ? 10 : 5); i++) {
        const bearing = hash01(`${seed}:${side}:${i}:a`) * Math.PI * 2;
        const spread = i === 0 ? 0 : radius * hash01(`${seed}:${side}:${i}:d`);
        const drop = radius * (i === 0 ? 0.48 : 0.12 + hash01(`${seed}:${side}:${i}:r`) * 0.28);
        this.ground
          .fillStyle(i % 3 ? 0x740b15 : 0x9b1523, fade * 0.8)
          .fillCircle(cx + Math.cos(bearing) * spread, cy + Math.sin(bearing) * spread, drop);
      }
    }
    if (age >= SPRAY_TICKS) return;
    const t = age / SPRAY_TICKS;
    for (let i = 0; i < (blast ? 20 : 13); i++) {
      const bearing = angle + (hash01(`${seed}:${i}:spray`) - 0.5) * (blast ? 6.28 : 1.45);
      // Most of the travel happens in the opening ticks, then drag leaves a drifting mist.
      const travel = 1 - Math.exp(-(blast ? 0.34 : 0.57) * age);
      const reach = size * (0.15 + 3.5 * travel) * (0.35 + 0.65 * hash01(`${seed}:${i}:speed`));
      const radius = size * (0.075 + hash01(`${seed}:${i}:drop`) * 0.16);
      this.spray
        .fillStyle(i % 2 ? 0xc01a2d : 0x870916, (1 - t) * 0.95)
        .fillCircle(
          x + Math.cos(bearing) * reach,
          y + Math.sin(bearing) * reach - Math.sin(Math.PI * t) * 8,
          radius,
        );
    }
  }

  private drawCasing(event: Exclude<ImpactEvent, { kind: 'damaged' }>, age: number): void {
    const seed = `${event.by}:${event.tick}`;
    const side = event.angle + Math.PI / 2;
    const flight = Math.min(1, age / 16);
    const distance = 8 + flight * (12 + hash01(seed) * 22);
    const height = Math.sin(flight * Math.PI) * 12;
    const x = event.fromX + Math.cos(side) * distance;
    const y = event.fromY + Math.sin(side) * distance - height;
    const angle = side + flight * (2 + hash01(seed + ':spin') * 5);
    const length = event.kind === 'rocketLaunched' ? 9 : 4;
    const alpha = Math.min(1, (CASING_TICKS - age) / 28);
    const dx = (Math.cos(angle) * length) / 2;
    const dy = (Math.sin(angle) * length) / 2;
    this.ground.lineStyle(3.5, 0x5f4521, alpha).lineBetween(x - dx, y - dy, x + dx, y + dy);
    this.ground.lineStyle(1.7, 0xf2c46b, alpha).lineBetween(x - dx, y - dy, x + dx, y + dy);
  }
}

/**
 * A limp body, for recording ways to fall. Points joined by sticks (Verlet), dropped on flat
 * ground: crude, but from straight above and at this size it only has to land believably. Only
 * the bake runs it; the game plays the pictures. Same input, same fall.
 */
import { Vector3 } from 'three';

/** Every joint it has. The `F` and `U` points mark a block's front and its up, for its turn. */
export const RAGDOLL_POINTS = [
  ...['pelvis', 'pelvisF', 'pelvisU', 'hipL', 'hipR'],
  ...['chest', 'chestF', 'chestU', 'shoulderL', 'shoulderR', 'neck'],
  ...['head', 'headF', 'headU'],
  ...['elbowL', 'elbowR', 'wristL', 'wristR'],
  ...['kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR'],
] as const;
export type RagdollPoint = string;
export type RagdollPose = Record<RagdollPoint, Vector3>;

export interface Shove {
  point: RagdollPoint;
  /** Meters per second. */
  speed: readonly [ahead: number, up: number, right: number];
}

const STEP = 1 / 240;
const ROUNDS = 12;
const GRAVITY = -9.8;
/** Nothing moves faster, in meters per second: sticks that disagree can't fling him about. */
const FASTEST = 5;
/** How thick each joint is where it touches the ground. */
const THICK: Record<string, number> = { pelvis: 0.12, chest: 0.12, head: 0.11, hip: 0.1 };
const thickness = (id: string): number =>
  THICK[id.replace(/[LRFU]$/, '')] ?? (/[FU]$/.test(id) ? 0.02 : 0.055);

interface Stick {
  a: string;
  b: string;
  min: number;
  max: number;
}

export class Ragdoll {
  private readonly now: RagdollPose = {};
  private readonly before: RagdollPose = {};
  private readonly sticks: Stick[] = [];
  /** Leg lengths standing: held for a moment, so he topples rather than folds. */
  private readonly legs: { a: string; b: string; length: number }[] = [];
  private seconds = 0;
  /** How close to the ground each joint gets. */
  private readonly floor: Record<string, number> = {};

  /** `stiff`: how long the legs hold him up. */
  constructor(
    start: RagdollPose,
    shoves: readonly Shove[],
    private readonly stiff: number,
  ) {
    for (const id of RAGDOLL_POINTS) {
      this.now[id] = start[id]!.clone();
      this.before[id] = start[id]!.clone();
      this.floor[id] = Math.min(thickness(id), start[id]!.y);
    }
    for (const { point, speed } of shoves)
      this.before[point]!.addScaledVector(new Vector3(...speed), -STEP);

    const block = (...ids: string[]): void =>
      ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => this.stick(a, b)));
    block('pelvis', 'pelvisF', 'pelvisU', 'hipL', 'hipR');
    block('chest', 'chestF', 'chestU', 'shoulderL', 'shoulderR', 'neck');
    block('head', 'headF', 'headU');
    this.stick('pelvis', 'chest', 0.94, 1.02);
    this.stick('pelvis', 'neck', 0.88, 1.03);
    this.stick('neck', 'head');
    // The spine bends and twists a little; the neck more.
    this.stick('chestF', 'pelvisF', 0.6, 1.15);
    for (const side of ['L', 'R']) this.stick(`shoulder${side}`, `hip${side}`, 0.82, 1.1);
    this.stick('shoulderL', 'hipR', 0.86, 1.1);
    this.stick('shoulderR', 'hipL', 0.86, 1.1);
    this.stick('headU', 'chest', 0.86, 1.02);
    this.stick('headF', 'chestF', 0.6, 1.35);
    for (const s of ['L', 'R']) {
      this.stick(`shoulder${s}`, `elbow${s}`);
      this.stick(`elbow${s}`, `wrist${s}`);
      this.stick(`hip${s}`, `knee${s}`);
      this.stick(`knee${s}`, `ankle${s}`);
      this.stick(`ankle${s}`, `toe${s}`);
      this.reach(`shoulder${s}`, `elbow${s}`, `wrist${s}`, 0.5);
      this.reach(`hip${s}`, `knee${s}`, `ankle${s}`, 0.45);
      this.stick(`knee${s}`, `toe${s}`, 0.85, 1.12);
      this.legs.push({ a: `hip${s}`, b: `ankle${s}`, length: this.length(`hip${s}`, `ankle${s}`) });
      // Nothing passes through the trunk.
      this.limit(`wrist${s}`, 'chest', 0.24);
      this.limit(`wrist${s}`, 'pelvis', 0.22);
      this.limit(`elbow${s}`, 'chest', 0.24);
    }
    this.limit('kneeL', 'kneeR', 0.17, 0.75);
    this.limit('ankleL', 'ankleR', 0.16, 0.95);
  }

  private length(a: string, b: string): number {
    return this.now[a]!.distanceTo(this.now[b]!);
  }
  private stick(a: string, b: string, min = 1, max = 1): void {
    const d = this.length(a, b);
    this.limit(a, b, d * min, d * max);
  }
  /** Never tighter than where he starts: putting that right at once would be a kick. */
  private limit(a: string, b: string, min: number, max = Infinity): void {
    const d = this.length(a, b);
    this.sticks.push({ a, b, min: Math.min(min, d), max: Math.max(max, d) });
  }
  /** A limb folds this far, and no further than straight. */
  private reach(a: string, mid: string, b: string, fold: number): void {
    const straight = this.length(a, mid) + this.length(mid, b);
    this.limit(a, b, straight * fold, straight * 0.995);
  }

  /** Let `seconds` pass. */
  run(seconds: number): RagdollPose {
    for (const end = this.seconds + seconds; this.seconds < end - 1e-9; this.seconds += STEP)
      this.step();
    return this.now;
  }

  private step(): void {
    // Once he is down the ground takes the rest out of him.
    const down = Math.max(this.now.pelvis!.y, this.now.chest!.y) < 0.35;
    const keep = down ? 0.965 : 0.998;
    for (const id of RAGDOLL_POINTS) {
      const [p, q] = [this.now[id]!, this.before[id]!];
      const low = p.y < this.floor[id]! + 0.01;
      const move = p
        .clone()
        .sub(q)
        .multiplyScalar(keep)
        .clampLength(0, FASTEST * STEP);
      if (low) move.set(move.x * 0.93, move.y * 0.5, move.z * 0.93); // the ground holds on to him
      q.copy(p);
      p.add(move);
      p.y += GRAVITY * STEP * STEP;
    }
    const hold = Math.max(0, 1 - this.seconds / this.stiff);
    for (const s of ['L', 'R']) {
      this.bend(`hip${s}`, `knee${s}`, `ankle${s}`, 'pelvis', 1);
      this.bend(`shoulder${s}`, `elbow${s}`, `wrist${s}`, 'chest', -1);
    }
    for (let round = 0; round < ROUNDS; round++) {
      for (const { a, b, min, max } of this.sticks) this.pull(a, b, min, max, 1);
      if (hold > 0)
        for (const { a, b, length } of this.legs)
          this.pull(a, b, length, length * 1.05, hold * 0.6);
      for (const id of RAGDOLL_POINTS) {
        const p = this.now[id]!;
        p.y = Math.max(p.y, this.floor[id]!);
      }
    }
  }

  private pull(a: string, b: string, min: number, max: number, share: number): void {
    const [p, q] = [this.now[a]!, this.now[b]!];
    const d = p.distanceTo(q);
    const want = Math.min(max, Math.max(min, d));
    if (want === d || d < 1e-6) return;
    const shift = q
      .clone()
      .sub(p)
      .multiplyScalar(((d - want) / d / 2) * share);
    p.add(shift);
    q.sub(shift);
  }

  /** Knees point ahead of him and elbows behind: push back a joint that bends the wrong way. */
  private bend(a: string, mid: string, b: string, block: string, way: 1 | -1): void {
    const front = this.now[`${block}F`]!.clone().sub(this.now[block]!).normalize();
    const joint = this.now[mid]!;
    const off = joint.clone().sub(this.now[a]!.clone().add(this.now[b]!).multiplyScalar(0.5));
    const wrong = -off.dot(front) * way;
    if (wrong <= 0) return;
    joint.addScaledVector(front, wrong * 0.1 * way);
    this.now[a]!.addScaledVector(front, -wrong * 0.05 * way);
    this.now[b]!.addScaledVector(front, -wrong * 0.05 * way);
  }
}

/**
 * Which recorded fall a dead soldier shows, or which pieces are left of him and where they land.
 * Pure, and worked out from the view alone: the same death looks the same in every replay, and
 * plays backwards when time does.
 */
import { UNITS_PER_METER } from '../../content/units';
import {
  FALLS_BY_WAY,
  FALL_SECONDS,
  HELMET_PIECE,
  type FallId,
  type FallWay,
  type PieceId,
} from '../../content/soldier-deaths';
import { hash01 } from '../../sim/core/hash';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { wrapAngle } from '../../sim/core/vec';
import type { SoldierView } from '../../sim/view';
import { blastPartPose } from '../casualty-pose';

type Dead = Pick<SoldierView, 'id' | 'facing' | 'deathDirection' | 'deathTick'>;

const luck = (s: Pick<Dead, 'id' | 'deathTick'>, what: string): number =>
  hash01(`${s.id}:${s.deathTick ?? 0}:${what}`);
const pickOne = <T>(from: readonly T[], at: number): T =>
  from[Math.min(from.length - 1, Math.floor(at * from.length))]!;

/** `flip`: mirrored, so a fall to his right becomes one to his left. */
export function fallOf(s: Dead): { fall: FallId; flip: boolean } {
  const push = wrapAngle((s.deathDirection ?? s.facing) - s.facing);
  const way: FallWay =
    Math.abs(push) < Math.PI / 3 ? 'ahead' : Math.abs(push) > (Math.PI * 2) / 3 ? 'back' : 'side';
  return {
    fall: pickOne(FALLS_BY_WAY[way], luck(s, 'fall')),
    // Angles grow to his right.
    flip: way === 'side' ? push < 0 : luck(s, 'flip') < 0.5,
  };
}

/** How far through his fall he is, 0 to 1. */
export function fallProgress(s: Dead, tick: number): number {
  if (s.deathTick === undefined) return 1;
  return Math.min(1, Math.max(0, (tick - s.deathTick) / TICKS_PER_SECOND / FALL_SECONDS));
}

/** Blown apart: a chest or hips always, and any number of the rest. */
const CORE: readonly PieceId[] = ['chest', 'hips'];
const REST: readonly (readonly PieceId[])[] = [
  ['head'],
  [HELMET_PIECE],
  ['upperArm_l'],
  ['upperArm_r'],
  ['foreArm_l'],
  ['foreArm_r'],
  // A leg goes whole or in two.
  ['leg_l'],
  ['thigh_l', 'shin_l'],
  ['leg_r'],
  ['thigh_r', 'shin_r'],
];
const FEWEST = 3; // TUNE

/** What is left of him. Mangled (2): the trunk and a few limbs. Blown to bits (3): 5 pieces or more. */
export function piecesOf(s: SoldierView): PieceId[] {
  const mixed = REST.map((group, i) => ({ group, i, at: luck(s, `piece${i}`) }))
    .sort((a, b) => a.at - b.at)
    // Not both a whole leg and its halves.
    .filter(
      ({ i }, n, all) => i < 6 || !all.slice(0, n).some((o) => o.i === (i % 2 ? i - 1 : i + 1)),
    );
  if (s.blastRemains?.severity !== 3) {
    const limbs = mixed.filter(({ i }) => i > 0);
    return [
      'trunk',
      ...limbs.slice(0, 1 + Math.floor(luck(s, 'count') * 3)).flatMap((m) => m.group),
    ];
  }
  const count = FEWEST + Math.floor(luck(s, 'count') * (mixed.length - FEWEST + 1));
  return [...CORE, ...mixed.slice(0, count).flatMap((m) => m.group)];
}

export interface Drop {
  x: number;
  y: number;
  /** World units off the ground. */
  height: number;
  /** Radius, world units. */
  size: number;
}

/** What a flying piece bleeds: drops in the air, and what is on the ground so far. */
export interface Bleeding {
  falling: Drop[];
  /** Spatter from where he stood to under the piece. Pieces fly straight, so it is one strip. */
  strip: { length: number; turn: number; width: number; look: number };
  /** Radius of the pool where it came to rest; 0 while it flies. */
  pool: number;
}

export function bleed(
  s: SoldierView,
  from: { x: number; y: number },
  piece: { x: number; y: number; height: number },
  tick: number,
  part: number,
  count: number,
): Bleeding {
  const start = s.blastRemains!.tick;
  const salt = `${s.id}:${start}:${part}`;
  const falling: Drop[] = [];
  const age = tick - start;
  // One every other tick, thrown a little to the side. Only the last few can still be in the air.
  const last = Math.min(DROPS, Math.floor(age / DROP_EVERY));
  for (let n = Math.max(1, last - DROPS_IN_AIR); n <= last && age < BLEED_TICKS; n++) {
    const left = start + n * DROP_EVERY;
    const at = blastPartPose(s, from.x, from.y, left, part, count);
    const down = Math.sqrt(at.height) * DROP_FALL_TICKS;
    const fallen = down > 0 ? (tick - left) / down : 1;
    if (fallen >= 1) continue;
    falling.push({
      x: at.x + (hash01(`${salt}${n}`) - 0.5) * 20 * fallen,
      y: at.y + (hash01(`${salt}${n}y`) - 0.5) * 20 * fallen,
      height: at.height * (1 - fallen * fallen),
      size: 1.4 + hash01(`${salt}${n}s`) * 2.4,
    });
  }
  const [dx, dy] = [piece.x - from.x, piece.y - from.y];
  const luck = hash01(`${salt}pool`);
  return {
    falling,
    strip: {
      length: Math.hypot(dx, dy),
      turn: Math.atan2(dy, dx),
      width: 14 + luck * 12,
      look: Math.floor(luck * 97),
    },
    pool: piece.height < 1 && age > 6 ? Math.min(1, age / 80) * (6 + luck * 8) : 0,
  };
}
const DROPS = 26; // TUNE
const DROP_EVERY = 2;
const DROPS_IN_AIR = 9;
const BLEED_TICKS = 90;
const DROP_FALL_TICKS = 1.6; // TUNE

/** His gun, after it left his hands. */
export function droppedGun(s: SoldierView, tick: number): { x: number; y: number; turn: number } {
  const from = s.blastRemains?.tick === s.deathTick ? (s.blastRemains?.force ?? 0) : 0;
  const direction = (s.deathDirection ?? s.facing) + (luck(s, 'gun') - 0.5) * (from ? 3 : 2.4);
  const far = (0.45 + luck(s, 'gunFar') * 0.5 + Math.min(2, from / 150)) * UNITS_PER_METER;
  const t = Math.min(1, fallProgress(s, tick) * 1.9);
  const slid = t * (2 - t);
  const held = 0.3 * UNITS_PER_METER;
  return {
    x: s.x + Math.cos(s.facing) * held + Math.cos(direction) * far * slid,
    y: s.y + Math.sin(s.facing) * held + Math.sin(direction) * far * slid,
    turn: s.facing + (luck(s, 'gunTurn') - 0.5) * 9 * slid,
  };
}

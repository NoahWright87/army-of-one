/**
 * What a blast does to a body: a doll with a joint at every limb. The worse the blast, the more
 * joints snap and the more of what came off is only blood. Whatever still hangs together flies as
 * one and flops at its joints. Pure, and worked out from the view alone, so every replay shows the
 * same and time can run backwards.
 */
import { UNITS_PER_METER } from '../../content/units';
import { HELMET_PIECE, type PieceId } from '../../content/soldier-deaths';
import { SPRITE_PX_PER_METER } from '../../content/soldier-poses';
import { hash01 } from '../../sim/core/hash';
import type { SoldierView } from '../../sim/view';

/** Where each piece's joints are in its picture: px right of and below its middle. */
export type PieceJoints = Partial<Record<PieceId, Record<string, readonly [number, number]>>>;

interface Link {
  piece: PieceId;
  to: PieceId;
  joint: string;
  /** Snaps sooner (above 0) or later than the rest. */
  weak: number;
  /** Radians: how it may come to lie, either way of hanging straight, and how wildly it flops. */
  rest: number;
  flop: number;
  /** Meters: how wide the wound is. */
  wound: number;
}
const side = (s: 'l' | 'r'): Link[] => [
  // prettier-ignore
  { piece: `upperArm_${s}`, to: 'chest', joint: `upperarm_${s}`, weak: 0, rest: 1.25, flop: 1.1, wound: 0.05 },
  // prettier-ignore
  { piece: `foreArm_${s}`, to: `upperArm_${s}`, joint: `lowerarm_${s}`, weak: -0.1, rest: 1, flop: 1.2, wound: 0.042 },
  // prettier-ignore
  { piece: `thigh_${s}`, to: 'hips', joint: `thigh_${s}`, weak: 0, rest: 0.5, flop: 0.8, wound: 0.07 },
  // prettier-ignore
  { piece: `shin_${s}`, to: `thigh_${s}`, joint: `calf_${s}`, weak: -0.05, rest: 0.8, flop: 1.1, wound: 0.055 },
];
/** Parents before children. TUNE all of them. */
const LINKS: readonly Link[] = [
  { piece: 'hips', to: 'chest', joint: 'spine_02', weak: -0.4, rest: 0.3, flop: 0.35, wound: 0.09 },
  { piece: 'head', to: 'chest', joint: 'neck_01', weak: -0.15, rest: 0.5, flop: 0.4, wound: 0.05 },
  { piece: HELMET_PIECE, to: 'head', joint: 'Head', weak: 0.3, rest: 0, flop: 0, wound: 0 },
  ...side('l'),
  ...side('r'),
];
/** Bottom to top. */
const STACK: readonly PieceId[] = [
  ...['shin_l', 'shin_r', 'thigh_l', 'thigh_r', 'foreArm_l', 'foreArm_r'],
  ...['upperArm_l', 'upperArm_r', 'hips', 'chest', 'head', HELMET_PIECE],
];

/** What came off in one lump. The first piece is the one it hangs from. */
export interface Lump {
  pieces: PieceId[];
  /** Nothing left of it but blood. */
  gone: boolean;
}

type Blown = Pick<SoldierView, 'id' | 'blastRemains'>;
const luck = (s: Blown, what: string): number => hash01(`${s.id}:${s.blastRemains!.tick}:${what}`);
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** How bad it was, 0 to 1. Older recordings only say which of three. */
export const havocOf = ({ blastRemains: b }: Blown): number =>
  b?.havoc ?? { 1: 0.08, 2: 0.45, 3: 0.85 }[b?.severity ?? 2];

const lumps = new Map<string, Lump[]>();
export function lumpsOf(s: Blown): Lump[] {
  const havoc = havocOf(s);
  const key = `${s.id}:${s.blastRemains!.tick}:${havoc}`;
  let made = lumps.get(key);
  if (made) return made;
  const chance = (l: Link): number => (havoc < WHOLE ? 0 : clamp(havoc * 1.1 - 0.1 + l.weak));
  const snapped = LINKS.filter((l) => luck(s, `snap${l.piece}`) < chance(l));
  // Bad enough to lose something: at the least an arm or a leg.
  if (havoc >= LOSES_A_LIMB && !snapped.some((l) => l.wound > 0)) {
    const limbs = LINKS.filter((l) => l.to === 'chest' || l.to === 'hips').filter(
      (l) => l.rest > 0.4,
    );
    snapped.push(limbs[Math.floor(luck(s, 'limb') * limbs.length)]!);
  }
  const home = new Map<PieceId, Lump>([['chest', { pieces: ['chest'], gone: false }]]);
  for (const l of LINKS) {
    const lump = snapped.includes(l) ? { pieces: [], gone: false } : home.get(l.to)!;
    lump.pieces.push(l.piece);
    home.set(l.piece, lump);
  }
  made = [...new Set(home.values())];
  for (const lump of made) {
    const main = lump.pieces[0] === 'chest';
    const odds = main ? (havoc - 0.75) * 1.2 : 0.12 + havoc * havoc * 0.5;
    if (lump.pieces[0] !== HELMET_PIECE)
      lump.gone = havoc >= WHOLE && luck(s, `gone${lump.pieces[0]}`) < odds;
  }
  if (lumps.size > 500) lumps.clear();
  lumps.set(key, made);
  return made;
}
/** Below this he is only thrown. */
const WHOLE = 0.15; // TUNE
const LOSES_A_LIMB = 0.3; // TUNE

export interface Flight {
  x: number;
  y: number;
  /** World units off the ground. */
  height: number;
  turn: number;
  /** 0 to 1: landed. */
  t: number;
}

/** Where a lump is. Far and fast on purpose: from up here small movements don't read. */
export function flight(s: Blown, from: { x: number; y: number }, lump: Lump, tick: number): Flight {
  const blast = s.blastRemains!;
  const id = lump.pieces[0]!;
  const main = id === 'chest';
  const havoc = havocOf(s);
  const force = Math.min(400, blast.force ?? 130);
  const [spread, speed, spin] = [luck(s, `${id}dir`), luck(s, `${id}far`), luck(s, `${id}spin`)];
  const wide = main ? 0.8 : 2.2 + havoc * 3.6;
  const direction = blast.direction + (spread - 0.5) * wide;
  const throwFar = 70 + force * 0.5;
  const far = Math.min(480, throwFar * (main ? 0.8 + speed * 0.5 : 0.8 + speed * 1.7)); // TUNE
  const ticks = 14 + Math.sqrt(far) * 1.25; // TUNE
  const t = clamp((tick - blast.tick) / ticks);
  const gone = far * (1 - (1 - t) ** 2.2);
  const whirl = (spin - 0.5) * 2;
  const turns = whirl * (main ? 5 : 16) + Math.sign(whirl) * 1.5;
  const top = Math.min(150, 25 + force * 0.35) * (main ? 0.75 : 0.7 + spread * 0.7);
  return {
    x: from.x + Math.cos(direction) * gone,
    y: from.y + Math.sin(direction) * gone,
    height: 4 * t * (1 - t) * top,
    turn: direction + turns * (1 - (1 - t) ** 1.6),
    t,
  };
}

export interface PlacedPiece {
  piece: PieceId;
  x: number;
  y: number;
  turn: number;
  size: number;
  /** Order within the lump. */
  layer: number;
}
export interface Wound {
  x: number;
  y: number;
  turn: number;
  /** Times the baked stump. */
  size: number;
  layer: number;
}

/** Every piece of a lump, hung from its first one, and the raw ends where something tore. */
export function place(
  s: Blown,
  lump: Lump,
  at: Flight,
  tick: number,
  joints: PieceJoints,
): { pieces: PlacedPiece[]; wounds: Wound[] } {
  const size = 1 + at.height / 260; // nearer the camera on the way up
  const unit = (UNITS_PER_METER / SPRITE_PX_PER_METER) * size;
  const spot = new Map<PieceId, { x: number; y: number; turn: number }>();
  spot.set(lump.pieces[0]!, { x: at.x, y: at.y - at.height, turn: at.turn });
  const jointAt = (piece: PieceId, joint: string): { x: number; y: number } => {
    const p = spot.get(piece)!;
    const [jx, jy] = joints[piece]?.[joint] ?? [0, 0];
    const [cos, sin] = [Math.cos(p.turn) * unit, Math.sin(p.turn) * unit];
    return { x: p.x + jx * cos - jy * sin, y: p.y + jx * sin + jy * cos };
  };
  const wounds: Wound[] = [];
  const tear = (piece: PieceId, { joint, wound }: Link): void => {
    if (!wound) return;
    const [end, middle] = [jointAt(piece, joint), spot.get(piece)!];
    const turn = Math.atan2(end.y - middle.y, end.x - middle.x);
    wounds.push({ ...end, turn, size: (wound / STUMP) * size, layer: STACK.indexOf(piece) - 0.5 });
  };
  const age = tick - s.blastRemains!.tick;
  for (const link of LINKS) {
    const [on, parent] = [lump.pieces.includes(link.piece), lump.pieces.includes(link.to)];
    if (on && parent) {
      const a = luck(s, `${link.piece}rest`) - 0.5;
      const b = luck(s, `${link.piece}flop`);
      // Limbs hang the other way from the head; a baked limb points from its root to its end.
      const limb = link.piece !== 'hips' && link.to !== 'head' && link.piece !== 'head';
      const hang = limb && (link.to === 'chest' || link.to === 'hips') ? Math.PI : 0;
      const wild = Math.sin(age * (0.3 + b * 0.18) + b * 9) * link.flop * (1 - at.t) ** 0.7;
      const turn = spot.get(link.to)!.turn + hang + a * 2 * link.rest + wild;
      const hold = jointAt(link.to, link.joint);
      const [jx, jy] = joints[link.piece]?.[link.joint] ?? [0, 0];
      const [cos, sin] = [Math.cos(turn) * unit, Math.sin(turn) * unit];
      spot.set(link.piece, {
        x: hold.x - (jx * cos - jy * sin),
        y: hold.y - (jx * sin + jy * cos),
        turn,
      });
    } else if (on) tear(link.piece, link);
  }
  // The other end of every tear, once everything has its place.
  for (const link of LINKS)
    if (lump.pieces.includes(link.to) && !lump.pieces.includes(link.piece)) tear(link.to, link);
  const pieces = [...spot].map(([piece, p]) => ({
    piece,
    ...p,
    size,
    layer: STACK.indexOf(piece),
  }));
  return { pieces: pieces.sort((a, b) => a.layer - b.layer), wounds };
}
/** Radius of the baked stump, in meters. */
export const STUMP = 0.07;

export interface Drop {
  x: number;
  y: number;
  height: number;
  /** Radius, world units. */
  size: number;
}
export interface Gore {
  /** Drops in the air. */
  falling: Drop[];
  /** Spatter from where he stood to under the lump, which flies straight. */
  strip: { length: number; turn: number; width: number; look: number };
  /** On the ground. */
  pools: { x: number; y: number; radius: number; look: number }[];
}

/** What a lump bleeds. One that is `gone` is all blood. */
export function bleed(
  s: Blown,
  from: { x: number; y: number },
  lump: Lump,
  at: Flight,
  tick: number,
): Gore {
  const start = s.blastRemains!.tick;
  const id = lump.pieces[0]!;
  const heavy = lump.gone ? 2 : 1;
  const falling: Drop[] = [];
  const age = tick - start;
  const last = Math.min(DROPS, Math.floor(age / DROP_EVERY));
  for (let n = Math.max(1, last - DROPS_IN_AIR); n <= last && at.t < 1; n++) {
    const left = start + n * DROP_EVERY;
    const p = flight(s, from, lump, left);
    const down = Math.sqrt(p.height) * DROP_FALL_TICKS;
    const fallen = down > 0 ? (tick - left) / down : 1;
    if (fallen >= 1) continue;
    falling.push({
      x: p.x + (luck(s, `${id}${n}`) - 0.5) * 26 * fallen,
      y: p.y + (luck(s, `${id}${n}y`) - 0.5) * 26 * fallen,
      height: p.height * (1 - fallen * fallen),
      size: (1.6 + luck(s, `${id}${n}s`) * 2.6) * (lump.gone ? 1.6 : 1),
    });
  }
  const [dx, dy] = [at.x - from.x, at.y - from.y];
  const wet = luck(s, `${id}pool`);
  const look = Math.floor(wet * 97);
  const pools: Gore['pools'] = [];
  if (lump.gone)
    // Big splats along the way, each there once the blood has got that far.
    for (const [n, part] of [0.35, 0.7, 1].entries()) {
      if (at.t < 1 - (1 - part) ** (1 / 2.2) - 1e-9) continue;
      const end = flight(s, from, lump, Infinity);
      pools.push({
        x: from.x + (end.x - from.x) * part,
        y: from.y + (end.y - from.y) * part,
        radius: 9 + luck(s, `${id}splat${n}`) * 15, // TUNE
        look: look + n,
      });
    }
  else if (at.t >= 1) {
    const radius = Math.min(1, (age - 20) / 80) * (6 + wet * 9);
    if (radius > 0) pools.push({ x: at.x, y: at.y, radius, look });
  }
  return {
    falling,
    strip: {
      length: Math.hypot(dx, dy),
      turn: Math.atan2(dy, dx),
      width: (16 + wet * 14) * heavy,
      look,
    },
    pools,
  };
}
const DROPS = 26; // TUNE
const DROP_EVERY = 2;
const DROPS_IN_AIR = 9;
const DROP_FALL_TICKS = 1.6; // TUNE

/** The mess where he stood: radius in world units, 0 if he left whole. */
export const messRadius = (s: Blown): number => {
  const havoc = havocOf(s);
  return havoc < LOSES_A_LIMB ? 0 : 8 + havoc * 26; // TUNE
};

/**
 * (PHASE25, [D210]–[D214]) Where reinforcements arrive at a spawn point: its arrival settings,
 * resolved with defaults, and the spot each arrival takes. Pure and deterministic: spots follow a
 * planned order across the drop circle or lane, so arrivals close in time never share one and
 * replays always match.
 */
import { ARRIVAL } from '../../content/tuning';
import { meters } from '../../content/units';
import type { ArrivalTicket, RoleId } from '../../contracts/mission';
import { roleDef } from '../../content/roles';
import type { Vec2 } from '../core/vec';
import type { ArrivalKind, SpawnPointDef } from './map';

export interface ResolvedArrival {
  kind: ArrivalKind;
  /** From the far end to the drop-off (the last point), in world units. */
  path: Vec2[];
  /** Drop circle radius or lane width, world units. */
  width: number;
  /** Seconds; undefined = the mission's spawn interval. */
  intervalSeconds?: number;
  vehicleGapSeconds: number;
  disembarkSeconds: number;
  /** Seats per ride (0: nobody rides here). */
  seats: number;
}

const SEATS: Record<ArrivalKind, number> = {
  parachute: 0,
  run: 0,
  road: ARRIVAL.truckSeats,
  beach: ARRIVAL.boatSeats,
  glider: ARRIVAL.gliderSeats,
};

/** A spawn point's arrival settings with every default filled in. */
export function arrivalOf(sp: SpawnPointDef): ResolvedArrival {
  const a = sp.arrival;
  const kind: ArrivalKind =
    a?.kind ?? (sp.transport ? (sp.transport.kind === 'boat' ? 'beach' : 'road') : 'parachute');
  const legacy = !a && !!sp.transport;
  const path =
    a?.path && a.path.length > 0
      ? a.path.map((p) => ({ ...p }))
      : legacy
        ? sp.transport!.path.map((p) => ({ ...p }))
        : defaultPath(sp);
  if (!legacy && !a?.path?.length && (kind === 'road' || kind === 'beach' || kind === 'glider')) {
    // No line drawn: trucks and boats stop just short of the spawn point; the soldiers step
    // out ahead. (A drawn line ends where they stop.)
    const last = path[path.length - 1]!;
    const d = Math.hypot(sp.position.x - last.x, sp.position.y - last.y);
    const back = Math.min(d, meters(ARRIVAL.dropBackM));
    if (d > 1e-6)
      path.push({
        x: sp.position.x - ((sp.position.x - last.x) / d) * back,
        y: sp.position.y - ((sp.position.y - last.y) / d) * back,
      });
  }
  const width =
    a?.width ??
    // Hand-built maps without arrival settings keep their exact spawn spot.
    (!a ? 0 : kind === 'parachute' ? meters(ARRIVAL.parachuteRadiusM) : meters(ARRIVAL.laneWidthM));
  return {
    kind,
    path,
    width,
    ...(a?.intervalSeconds !== undefined ? { intervalSeconds: a.intervalSeconds } : {}),
    vehicleGapSeconds: a?.vehicleGapSeconds ?? ARRIVAL.vehicleGapSeconds,
    disembarkSeconds: a?.disembarkSeconds ?? ARRIVAL.disembarkSeconds,
    seats: SEATS[kind],
  };
}

/** Straight in from behind the spawn's facing. */
function defaultPath(sp: SpawnPointDef): Vec2[] {
  const len = meters(ARRIVAL.pathLengthM);
  return [
    {
      x: sp.position.x - Math.cos(sp.facing) * len,
      y: sp.position.y - Math.sin(sp.facing) * len,
    },
  ];
}

/** [D212] Can this role arrive here at all? */
export function canArriveAs(sp: SpawnPointDef, roleId: RoleId | undefined): boolean {
  const vehicle = roleDef(roleId).vehicle;
  if (!vehicle) return true;
  if (sp.arrival?.onFoot) return false;
  const kind = arrivalOf(sp).kind;
  if (kind === 'parachute' || kind === 'glider') return false;
  if (kind === 'beach' && vehicle === 'tank') return false;
  return true;
}

/** [D211] Does this role come on a shared ride (a truck or boat with seats)? */
export function ridesAs(sp: SpawnPointDef, roleId: RoleId | undefined): 'seat' | 'own' | 'none' {
  const kind = arrivalOf(sp).kind;
  const vehicle = !!roleDef(roleId).vehicle;
  if (kind === 'road') return vehicle ? 'own' : 'seat';
  if (kind === 'beach') return vehicle ? 'own' : 'seat';
  if (kind === 'glider') return 'seat';
  return 'none';
}

/**
 * [D214] The k-th spot (0-based) of `n`, in an order that jumps back and forth: steps of about
 * 0.618 × n, coprime with n, so every spot is used once per round (n = 10: 0, 7, 4, 1, 8, …).
 */
export function spreadIndex(k: number, n: number): number {
  if (n <= 1) return 0;
  const target = n * 0.618;
  let step = 1;
  for (let d = 0; d < n; d++) {
    const lo = Math.round(target) - d;
    const hi = Math.round(target) + d;
    if (hi < n && gcd(hi, n) === 1) {
      step = hi;
      break;
    }
    if (lo > 0 && gcd(lo, n) === 1) {
      step = lo;
      break;
    }
  }
  return ((((k % n) + n) % n) * step) % n;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** The direction arrivals head in (unit vector) at the drop-off, and the lane's sideways axis. */
function axes(sp: SpawnPointDef, a: ResolvedArrival): { fwd: Vec2; side: Vec2 } {
  const from = a.path[a.path.length - 1]!;
  let dx = sp.position.x - from.x;
  let dy = sp.position.y - from.y;
  let len = Math.hypot(dx, dy);
  if (len < 1e-6 && a.path.length > 1) {
    const prev = a.path[a.path.length - 2]!;
    dx = from.x - prev.x;
    dy = from.y - prev.y;
    len = Math.hypot(dx, dy);
  }
  const fwd =
    len < 1e-6 ? { x: Math.cos(sp.facing), y: Math.sin(sp.facing) } : { x: dx / len, y: dy / len };
  return { fwd, side: { x: -fwd.y, y: fwd.x } };
}

/** How many side-by-side places a lane of `width` has at `spacing`. */
function places(width: number, spacing: number): number {
  return Math.max(1, Math.floor(width / spacing) + 1);
}

/** Sideways offset of place `i` of `n` at `spacing`, centred. */
function placeOffset(i: number, n: number, spacing: number): number {
  return (i - (n - 1) / 2) * spacing;
}

/** [D214] The sideways offset of ride `ride`'s lane (trucks on a road, boats along a beach). */
export function rideOffset(sp: SpawnPointDef, ride: number, roleId?: RoleId): number {
  const a = arrivalOf(sp);
  const spacing = meters(
    a.kind === 'beach'
      ? ARRIVAL.boatSpacingM
      : roleDef(roleId).vehicle
        ? ARRIVAL.vehicleSpacingM
        : ARRIVAL.truckSpacingM,
  );
  const n = places(a.width, spacing);
  return placeOffset(spreadIndex(ride, n), n, spacing);
}

/** A ride's route: the entry line shifted sideways into its lane, ending at its drop-off. */
export function ridePath(sp: SpawnPointDef, ride: number, roleId?: RoleId): Vec2[] {
  const a = arrivalOf(sp);
  const { side } = axes(sp, a);
  const off = rideOffset(sp, ride, roleId);
  return a.path.map((p) => ({ x: p.x + side.x * off, y: p.y + side.y * off }));
}

/**
 * [D213] Where an arrival ends up and which way it faces: a spot in the drop circle, a place
 * across the run-in lane, or (off a ride) a place by their ride's drop-off in seat order. The sim
 * moves it to the spawn point itself if this isn't walkable.
 */
export function arrivalSpot(
  sp: SpawnPointDef,
  ticket: ArrivalTicket | undefined,
  roleId?: RoleId,
): { pos: Vec2; facing: number } {
  if (!ticket) return { pos: { ...sp.position }, facing: sp.facing };
  const a = arrivalOf(sp);
  const { fwd, side } = axes(sp, a);
  const facing = Math.atan2(fwd.y, fwd.x);
  const at = (along: number, across: number) => ({
    pos: {
      x: sp.position.x + fwd.x * along + side.x * across,
      y: sp.position.y + fwd.y * along + side.y * across,
    },
    facing,
  });
  const soldier = meters(ARRIVAL.soldierSpacingM);
  if (a.kind === 'parachute') {
    // A sunflower of spots filling the circle, taken in the spread order.
    const n = Math.max(1, Math.floor((a.width * a.width) / (soldier * soldier)));
    const p = spreadIndex(ticket.spot, n);
    const r = a.width * Math.sqrt((p + 0.5) / n);
    const ang = p * 2.399963;
    return {
      pos: { x: sp.position.x + Math.cos(ang) * r, y: sp.position.y + Math.sin(ang) * r },
      facing: sp.facing,
    };
  }
  const vehicle = !!roleDef(roleId).vehicle;
  if (a.kind === 'run') {
    const spacing = vehicle ? meters(ARRIVAL.vehicleSpacingM) : soldier;
    const n = places(a.width, spacing);
    return at(0, placeOffset(spreadIndex(ticket.spot, n), n, spacing));
  }
  // Off a ride: vehicles roll off at their lane's drop-off; soldiers step out two by two. With
  // a drawn line the ride stops at its end, so they step out just ahead of that, not at the
  // spawn point (a boat on the shore, say, short of an entrance further inland).
  const lane = rideOffset(sp, ticket.ride ?? 0, roleId);
  const drawn = !!sp.arrival?.path?.length;
  const end = a.path[a.path.length - 1]!;
  const ahead = meters(ARRIVAL.stepOutM);
  const from = (along: number, across: number) =>
    drawn
      ? {
          pos: {
            x: end.x + fwd.x * (ahead + along) + side.x * across,
            y: end.y + fwd.y * (ahead + along) + side.y * across,
          },
          facing,
        }
      : at(along, across);
  if (vehicle) return from(0, lane);
  // ([D271]) A glider has more seats than room by its door: they line up in short ranks, again and
  // again on the same ground (whoever was there has long moved on).
  const seat = (ticket.seat ?? 0) % (a.kind === 'glider' ? ARRIVAL.gliderRank : Infinity);
  return from(Math.floor(seat / 2) * soldier, lane + ((seat % 2) - 0.5) * soldier);
}

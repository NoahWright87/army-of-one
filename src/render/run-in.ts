import type { Vec2 } from '../sim/core/vec';
import type { SpawnPointDef } from '../sim/world/map';

import { roleDef } from '../content/roles';
import { ARRIVAL, ENTRANCE } from '../content/tuning';
import { TICKS_PER_SECOND } from '../sim/core/time';
import { arrivalOf, arrivalSpot, ridePath } from '../sim/world/arrivals';
import type { ArrivalTicket, RoleId } from '../contracts/mission';

export interface ArrivalPose {
  pos: Vec2;
  facing: number;
  height: number;
  parachute?: { altitude: number; collapse: number };
  visible: boolean;
  /** Still on the truck or boat: moving, but not walking. */
  aboard?: true;
  transport?: { kind: 'truck' | 'boat'; pos: Vec2; facing: number; alpha: number };
}

/** Cosmetic only. Every arrival ends at the exact position and facing used by the sim. */
export function arrivalPose(
  sp: SpawnPointDef,
  role: RoleId | undefined,
  progress: number,
  passenger = 0,
  destination = sp.position,
): ArrivalPose {
  const f = Math.min(1, Math.max(0, progress));
  const vehicle = roleDef(role).vehicle;
  const ground = { pos: destination, facing: sp.facing, height: 0, visible: true };
  if (sp.transport) {
    const { kind, path } = sp.transport;
    const drop = path[path.length - 1]!;
    if (vehicle) {
      if (kind === 'boat') return { ...ground, visible: false };
      const arrival = alongPath([...path, sp.position], f);
      return { ...ground, ...arrival, facing: f === 1 ? sp.facing : arrival.facing };
    }
    const boat = kind === 'boat';
    const length = boat ? ENTRANCE.boatLength : ENTRANCE.truckLength;
    const unload = boat ? ENTRANCE.boatUnloadFraction : ENTRANCE.truckUnloadFraction;
    const approach = alongPath(path, f / unload);
    const step = Math.max(0, (f - unload) / (1 - unload));
    const ramp = {
      x: drop.x + Math.cos(approach.facing) * length * 0.45,
      y: drop.y + Math.sin(approach.facing) * length * 0.45,
    };
    const facing = approach.facing + (boat ? 0 : Math.PI);
    const row = Math.floor(passenger / 2);
    const along = (row - 0.5) * ENTRANCE.passengerSpacing * (boat ? -1 : 1) - (boat ? 0 : 36);
    const across = ((passenger % 2) - 0.5) * ENTRANCE.passengerSpacing;
    const seat = {
      x: approach.pos.x + Math.cos(facing) * along - Math.sin(facing) * across,
      y: approach.pos.y + Math.sin(facing) * along + Math.cos(facing) * across,
    };
    // Clear the ramp before the carrier rolls back out. Rear seats dismount first.
    const delay = row * 0.16;
    const leaving = Math.max(0, (step - delay) / (1 - delay));
    const retreat = Math.max(0, (step - 0.58) / 0.42);
    const departure = alongPath(path, 1 - retreat * 0.8);
    const exit = {
      x: ramp.x - Math.sin(approach.facing) * across * 0.4,
      y: ramp.y + Math.cos(approach.facing) * across * 0.4,
    };
    const jump = Math.max(0, (leaving - 0.3) / 0.7);
    return {
      ...ground,
      pos: alongPath([seat, exit, destination], leaving).pos,
      ...(leaving === 0 ? { aboard: true as const } : {}),
      height: leaving === 1 ? 0 : Math.sin(jump * Math.PI) * ENTRANCE.truckJumpHeight,
      transport: {
        kind,
        pos: f < unload ? approach.pos : departure.pos,
        facing,
        alpha: Math.min(1, (1 - step) * 4),
      },
    };
  }
  if (vehicle) return { ...ground, visible: false };
  const touchdown = ENTRANCE.parachuteTouchdownFraction;
  const collapse = Math.max(0, (f - touchdown) / (1 - touchdown));
  return {
    ...ground,
    visible: collapse >= 0.5,
    parachute: {
      altitude: Math.max(0, 1 - f / touchdown),
      collapse,
    },
  };
}

/** The point `f` (0…1) of the way along `path`, and the way it's heading there. */
export function alongPath(path: readonly Vec2[], f: number): { pos: Vec2; facing: number } {
  const t = Math.min(1, Math.max(0, f));
  let total = 0;
  for (let i = 1; i < path.length; i++) total += dist(path[i - 1]!, path[i]!);
  let want = total * t;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const d = dist(a, b);
    if (want <= d || i === path.length - 1) {
      const k = d > 0 ? Math.min(1, want / d) : 1;
      return {
        pos: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k },
        facing: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    want -= d;
  }
  const p = path[path.length - 1] ?? { x: 0, y: 0 };
  return { pos: { ...p }, facing: 0 };
}

/** The spawn point at `pos` (a live run's camera home), if any. */
export function spawnAt(spawns: readonly SpawnPointDef[], pos: Vec2): SpawnPointDef | undefined {
  return spawns.find(
    (s) => Math.abs(s.position.x - pos.x) < 1 && Math.abs(s.position.y - pos.y) < 1,
  );
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// ---------- (PHASE25) Rides and arrivals by tick ([D211]–[D213]) ----------

/** A truck or boat in a spawn point's arrivals: numbered per point, at the drop-off at `rideTick`. */
export interface RideView {
  spawnPointId: string;
  ride: number;
  rideTick: number;
  /** A vehicle with a ride of its own (driving in, or alone on a boat). */
  vehicleRoleId?: RoleId;
}

/** How long a soldier takes to hop off, a vehicle to roll off a boat (ticks). */
const HOP_TICKS = 24;
const ROLL_TICKS = 48;

export type CarrierKind = 'truck' | 'boat' | 'glider';

function carrierKind(sp: SpawnPointDef): CarrierKind | null {
  const kind = arrivalOf(sp).kind;
  if (kind === 'glider') return 'glider';
  return kind === 'road' ? 'truck' : kind === 'beach' ? 'boat' : null;
}

/** Does this ride show a carrier (a truck or boat), rather than a vehicle driving itself? */
function hasCarrier(sp: SpawnPointDef, ride: RideView): boolean {
  const kind = carrierKind(sp);
  if (!kind) return false;
  return kind !== 'truck' || !ride.vehicleRoleId;
}

/**
 * Where a ride's truck or boat is at `tick`: driving in along its lane over the lead-in, waiting
 * at the drop-off until its last seat's turn has passed, then backing out and fading. Null when
 * it isn't on screen (or the ride is a vehicle driving itself). ([D257]) A glider slides to a stop
 * and stays there for good.
 */
export function ridePose(
  sp: SpawnPointDef,
  ride: RideView,
  tick: number,
  leadTicks: number,
): {
  kind: CarrierKind;
  pos: Vec2;
  facing: number;
  alpha: number;
  heading: number;
  /** ([D257]) Still in the air: 1 where it comes into view, 0 on the ground. */
  altitude?: number;
} | null {
  const kind = carrierKind(sp);
  if (!kind || !hasCarrier(sp, ride)) return null;
  const a = arrivalOf(sp);
  const path = ridePath(sp, ride.ride, ride.vehicleRoleId);
  const waitTicks = ride.vehicleRoleId
    ? ROLL_TICKS
    : Math.max(HOP_TICKS, a.seats * a.disembarkSeconds * TICKS_PER_SECOND);
  const departTicks = ARRIVAL.departSeconds * TICKS_PER_SECOND;
  const start = ride.rideTick - leadTicks;
  const leave = ride.rideTick + waitTicks;
  if (tick < start || (kind !== 'glider' && tick > leave + departTicks)) return null;
  let f = 1;
  let alpha = 1;
  if (tick < ride.rideTick) {
    const k = (tick - start) / leadTicks;
    f = 1 - (1 - k) * (1 - k); // ease out: slows into the drop-off
  } else if (tick > leave && kind !== 'glider') {
    const g = (tick - leave) / departTicks;
    f = 1 - g * 0.8;
    alpha = Math.max(0, 1 - g);
  }
  const at = path.length > 1 ? alongPath(path, f) : { pos: path[0]!, facing: sp.facing };
  const heading = path.length > 1 ? alongPath(path, 1).facing : sp.facing;
  // Trucks back in, so the troops step out of the back toward the spawn point.
  return {
    kind,
    pos: at.pos,
    facing: kind === 'glider' ? at.facing : heading + (kind === 'boat' ? 0 : Math.PI),
    alpha,
    heading,
    ...(kind === 'glider' ? { altitude: Math.max(0, 1 - f / ENTRANCE.gliderTouchdown) } : {}),
  };
}

/** A passenger's seat on their ride (two abreast, front rows first off). */
function seatPos(carrier: { kind: CarrierKind; pos: Vec2; heading: number }, seat: number): Vec2 {
  // ([D257]) They climb out behind a glider's nose, whatever their seat.
  const row = carrier.kind === 'glider' ? 0 : Math.floor(seat / 2);
  const along =
    carrier.kind !== 'truck'
      ? (0.6 - row) * ENTRANCE.passengerSpacing
      : (0.4 - row) * ENTRANCE.passengerSpacing * 0.9 + 30;
  const across = ((seat % 2) - 0.5) * ENTRANCE.passengerSpacing;
  const h = carrier.heading;
  return {
    x: carrier.pos.x + Math.cos(h) * along - Math.sin(h) * across,
    y: carrier.pos.y + Math.sin(h) * along + Math.cos(h) * across,
  };
}

/**
 * (PHASE25) Where an arriving soldier or vehicle is drawn at `tick`, ending exactly at
 * `destination` (the spot the sim puts them) at `entryTick`: on their ride then hopping off,
 * floating down in the drop circle, or running (driving) in along their lane.
 */
export function ticketPose(
  sp: SpawnPointDef,
  role: RoleId | undefined,
  ticket: ArrivalTicket,
  tick: number,
  entryTick: number,
  leadTicks: number,
  destination: Vec2,
): ArrivalPose {
  const a = arrivalOf(sp);
  const facing = arrivalSpot(sp, ticket, role).facing;
  const ground = { pos: destination, facing, height: 0, visible: true };
  const vehicle = !!roleDef(role).vehicle;
  if (ticket.ride !== undefined) {
    const ride: RideView = {
      spawnPointId: sp.id,
      ride: ticket.ride,
      rideTick: ticket.rideTick ?? entryTick,
      ...(vehicle && ticket.seat === undefined ? { vehicleRoleId: role! } : {}),
    };
    const carrier = ridePose(sp, ride, Math.min(tick, ride.rideTick), leadTicks);
    if (carrier) {
      const hop = vehicle ? ROLL_TICKS : HOP_TICKS;
      const seated = vehicle ? carrier.pos : seatPos(carrier, ticket.seat ?? 0);
      if (tick < entryTick - hop) {
        // On board: only the boat's cargo shows (a vehicle sits on the deck).
        return {
          ...ground,
          pos: seated,
          facing: carrier.heading,
          aboard: true,
          ...(carrier.kind === 'glider' ? { visible: false } : {}),
        };
      }
      const k = Math.min(1, Math.max(0, (tick - (entryTick - hop)) / hop));
      const pos = {
        x: seated.x + (destination.x - seated.x) * k,
        y: seated.y + (destination.y - seated.y) * k,
      };
      return {
        ...ground,
        pos,
        height: vehicle ? 0 : Math.sin(k * Math.PI) * ENTRANCE.truckJumpHeight,
      };
    }
  }
  const f = Math.min(1, Math.max(0, 1 - (entryTick - tick) / leadTicks));
  if (a.kind === 'parachute') {
    const touchdown = ENTRANCE.parachuteTouchdownFraction;
    const collapse = Math.max(0, (f - touchdown) / (1 - touchdown));
    return {
      ...ground,
      visible: collapse >= 0.5,
      parachute: { altitude: Math.max(0, 1 - f / touchdown), collapse },
    };
  }
  // Running (or driving) in along the lane, shifted to end at their own spot.
  const dx = destination.x - sp.position.x;
  const dy = destination.y - sp.position.y;
  const lane = [...a.path.map((p) => ({ x: p.x + dx, y: p.y + dy })), destination];
  const at = alongPath(lane, f);
  return { ...ground, pos: at.pos, facing: f >= 1 ? facing : at.facing };
}

/**
 * What a vehicle's moving parts are doing, worked out from what the game shows of it, like
 * `motion.ts` does for soldiers. Pure and read-only.
 */
import { RECOIL_SECONDS, VEHICLE_LOOKS } from '../../content/vehicle-pack';
import { UNITS_PER_METER } from '../../content/units';
import type { VehicleRoleId } from '../../contracts/mission';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import type { Vec2 } from '../../sim/core/vec';
import type { ShownPicture } from './atlas';

/** Tracks and wheels turn no faster than this: beyond it they only flicker. */
const LOOPS_PER_SECOND = 7; // TUNE
/** A longer step than this in one frame is a jump in time, not driving. */
const JUMP_UNITS = 60;

export class VehicleMotion {
  private last: { tick: number; x: number; y: number } | null = null;
  private roll = 0;
  private firedAt: number | null = null;

  fired(tick: number): void {
    this.firedAt = tick;
  }

  step(
    id: VehicleRoleId,
    now: { tick: number; x: number; y: number; facing: number },
  ): { hull: ShownPicture; gun: ShownPicture } {
    const { tick, x, y, facing } = now;
    if (this.last) {
      const [dx, dy] = [x - this.last.x, y - this.last.y];
      if (Math.hypot(dx, dy) < JUMP_UNITS) {
        const ahead = dx * Math.cos(facing) + dy * Math.sin(facing);
        const loops = ahead / UNITS_PER_METER / VEHICLE_LOOKS[id].rollMeters;
        const most = (Math.abs(tick - this.last.tick) / TICKS_PER_SECOND) * LOOPS_PER_SECOND;
        this.roll += Math.max(-most, Math.min(most, loops));
        this.roll -= Math.floor(this.roll);
      }
    }
    this.last = { tick, x, y };
    const since = this.firedAt === null ? -1 : (tick - this.firedAt) / TICKS_PER_SECOND;
    const at = since >= 0 && since < RECOIL_SECONDS ? since / RECOIL_SECONDS : 1;
    return { hull: { move: 'roll', at: this.roll }, gun: { move: 'shot', at } };
  }
}

/** Where the gun turns, for a vehicle at `at`. */
export function mountPoint(id: VehicleRoleId, at: Vec2, facing: number): Vec2 {
  const [ahead, right] = VEHICLE_LOOKS[id].mount;
  const [cos, sin] = [Math.cos(facing) * UNITS_PER_METER, Math.sin(facing) * UNITS_PER_METER];
  return { x: at.x + ahead * cos - right * sin, y: at.y + ahead * sin + right * cos };
}

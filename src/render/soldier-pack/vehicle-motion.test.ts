import { describe, expect, it } from 'vitest';
import { RECOIL_SECONDS, VEHICLE_LOOKS, vehicleRig } from '../../content/vehicle-pack';
import { rigId, startRig } from '../../content/loadouts';
import { UNITS_PER_METER } from '../../content/units';
import { VehicleMotion, mountPoint } from './vehicle-motion';

const LOOP = VEHICLE_LOOKS.tank.rollMeters * UNITS_PER_METER;

describe('vehicle motion', () => {
  it('rolls the tracks by the ground covered, both ways, and not while parked', () => {
    const m = new VehicleMotion();
    const at = (tick: number, x: number) => m.step('tank', { tick, x, y: 0, facing: 0 }).hull.at;
    expect(at(0, 0)).toBe(0);
    expect(at(30, LOOP / 4)).toBeCloseTo(0.25);
    expect(at(60, LOOP / 4)).toBeCloseTo(0.25);
    expect(at(90, 0)).toBeCloseTo(0);
    expect(at(120, -LOOP / 4)).toBeCloseTo(0.75);
    expect(at(121, 5000)).toBeCloseTo(0.75); // a jump in time
  });

  it('kicks back once per shot and comes to rest', () => {
    const m = new VehicleMotion();
    const at = (tick: number) => m.step('truck', { tick, x: 0, y: 0, facing: 0 }).gun.at;
    expect(at(0)).toBe(1);
    m.fired(10);
    expect(at(10)).toBe(0);
    expect(at(10 + Math.ceil(RECOIL_SECONDS * 60))).toBe(1);
    expect(at(5)).toBe(1); // before the shot, when time runs back
  });

  it('keeps the gun on its mount as the vehicle turns', () => {
    const [ahead, right] = VEHICLE_LOOKS.sidecar.mount;
    const p = mountPoint('sidecar', { x: 100, y: 100 }, Math.PI / 2);
    expect(p.x).toBeCloseTo(100 - right * UNITS_PER_METER);
    expect(p.y).toBeCloseTo(100 + ahead * UNITS_PER_METER);
  });

  it('reads what a vehicle is fitted with; plain ones come as they start', () => {
    expect(vehicleRig('tank')).toEqual(startRig('tank'));
    expect(vehicleRig(rigId({ vehicle: 'truck', weapon: 'lmg', body: 'heavy' }))).toEqual({
      vehicle: 'truck',
      weapon: 'lmg',
      body: 'heavy',
    });
    expect(vehicleRig('rifleman')).toBeNull();
    expect(vehicleRig(undefined)).toBeNull();
  });
});

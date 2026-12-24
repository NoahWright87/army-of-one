import { describe, expect, it } from 'vitest';
import { rigId, startRig, VEHICLES } from '../content/loadouts';
import { vehicleArtSize, vehicleMiniature } from './vehicle-miniatures';

describe('vehicle miniatures', () => {
  it('a customized vehicle looks like the plain one ([D239])', () => {
    for (const { id, weapons } of VEHICLES) {
      const rig = rigId({ ...startRig(id), weapon: weapons[1]! });
      expect(vehicleMiniature(id, 'live', true)).not.toBeNull();
      for (const alive of [true, false])
        expect(vehicleMiniature(rig, 'live', alive)).toEqual(vehicleMiniature(id, 'live', alive));
      expect(vehicleArtSize(20, rig)).toBe(vehicleArtSize(20, id));
    }
    expect(vehicleMiniature('rifleman', 'live', true)).toBeNull();
  });
});

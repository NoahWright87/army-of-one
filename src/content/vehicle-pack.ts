/**
 * The baked vehicles: one sheet per vehicle, with every body, weapon and wreck in it. Like the
 * soldiers (`soldier-pack.ts`), made by `npm run bake:soldiers` from simple 3D stand-ins
 * (`src/render/soldier3d/vehicles.ts`) and painted when loaded.
 */
import type { RoleId, VehicleRoleId } from '../contracts/mission';
import {
  BODIES,
  parseRig,
  startRig,
  vehicleDef,
  vehicleOf,
  type BodyId,
  type Rig,
  type VehicleWeaponId,
} from './loadouts';

/** Pictures in the loop of the tracks and wheels, and in one shot's recoil. */
export const ROLL_FRAMES = 6;
export const RECOIL_FRAMES = 7;
export const RECOIL_SECONDS = 0.28; // TUNE

export const VEHICLE_LOOKS: Record<
  VehicleRoleId,
  {
    /** Ground covered in one loop: the distance between two treads. */
    rollMeters: number;
    /** Where the gun mount turns: meters ahead and to the right of the vehicle's middle. */
    mount: readonly [ahead: number, right: number];
    /** How far the muzzles are from the mount, for the preview's flash. */
    muzzle: Partial<Record<VehicleWeaponId, number>>;
  }
> = {
  truck: { rollMeters: 0.12, mount: [-0.12, 0], muzzle: { mg: 0.76, lmg: 0.68 } },
  tank: { rollMeters: 0.14, mount: [-0.05, 0], muzzle: { cannon: 1.28, lightCannon: 1.02 } },
  sidecar: { rollMeters: 0.1, mount: [-0.08, 0.24], muzzle: { mg: 0.76, lmg: 0.68 } },
};

export const vehicleSheet = (id: VehicleRoleId): string => `vehicle_${id}`;

/** Every set in a vehicle's sheet, with how many frames it has. */
export function vehicleSets(id: VehicleRoleId): { set: string; frames: number }[] {
  return [
    ...BODIES.flatMap((b) => [
      { set: hullSet(b.id), frames: ROLL_FRAMES },
      ...vehicleDef(id).weapons.map((w) => ({ set: wreckSet(b.id, w), frames: 1 })),
    ]),
    ...vehicleDef(id).weapons.map((w) => ({ set: gunSet(w), frames: RECOIL_FRAMES })),
  ];
}
export const hullSet = (body: BodyId): string => `hull.${body}`;
export const gunSet = (weapon: VehicleWeaponId): string => `gun.${weapon}`;
/** Hull and gun in one, burnt out. */
export const wreckSet = (body: BodyId, weapon: VehicleWeaponId): string =>
  `wreck.${body}.${weapon}`;

/** What a vehicle is fitted with; plain ones (the enemies') as they come. Null: on foot. */
const plain = new Map<VehicleRoleId, Rig>();
export function vehicleRig(roleId: RoleId | undefined): Rig | null {
  const rig = parseRig(roleId);
  if (rig) return rig;
  const id = vehicleOf(roleId);
  if (!id) return null;
  let own = plain.get(id);
  if (!own) plain.set(id, (own = startRig(id)));
  return own;
}

import type { ImageKey } from '../content/assets';
import type { RoleId } from '../contracts/mission';
import { ENTRANCE } from '../content/tuning';
import type { SoldierRole } from '../sim/view';
import { vehicleOf } from '../content/loadouts';
/** Pure layer selection; hull heading and turret aim are applied independently by the renderer. */
export function vehicleMiniature(
  roleId: RoleId | undefined,
  state: SoldierRole,
  alive: boolean,
): { hull: ImageKey; turret: ImageKey | null; shadow: ImageKey; wreckTint?: number } | null {
  const role = vehicleOf(roleId);
  if (!role) return null;
  const faction = state === 'enemy' ? 'enemy' : 'ally';
  if (role === 'sidecar') {
    return {
      hull: faction === 'enemy' ? 'sidecar_enemy' : 'sidecar_ally',
      turret: null,
      shadow: 'mini_shadow_infantry',
      ...(alive ? {} : { wreckTint: 0x665950 }),
    };
  }
  return {
    hull: `mini_${alive ? 'hull_' + role + '_' + faction : 'wreck_' + role}` as ImageKey,
    turret: alive ? (`mini_turret_${role}_${faction}` as ImageKey) : null,
    shadow: `mini_shadow_${role}` as ImageKey,
  };
}

/** World-space art size shared by the hull, turret, and deployment preview. */
export function vehicleArtSize(bodyRadius: number, role: RoleId | undefined): number {
  // The painted sidecar seat reads at infantry scale with a slightly larger art footprint.
  const scale = vehicleOf(role) === 'sidecar' ? 2.65 : ENTRANCE.vehicleArtScale;
  return bodyRadius * 2 * scale;
}

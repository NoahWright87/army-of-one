/** Infantry figures used in the battlefield and deployment previews. */
import { CORPSE_OFFSET_RADII } from '../content/miniatures';
import type { ImageKey } from '../content/assets';
import type { BaseRoleId, RoleId } from '../contracts/mission';
import type { SoldierRole } from '../sim/view';
import { lookRole } from '../content/roles';
import { isVehicleRole } from '../sim/entities/soldier';

const INFANTRY: Partial<Record<BaseRoleId, readonly [ally: ImageKey, enemy: ImageKey]>> = {
  grenadier: ['mini_figure_grenadier_ally', 'mini_figure_grenadier_enemy'],
  gunner: ['mini_figure_gunner_ally', 'mini_figure_gunner_enemy'],
  shotgun: ['mini_figure_shotgun_ally', 'mini_figure_shotgun_enemy'],
  bazooka: ['mini_figure_bazooka_ally', 'mini_figure_bazooka_enemy'],
  rifleman: ['mini_figure_rifleman_ally', 'mini_figure_rifleman_enemy'],
  sniper: ['mini_figure_sniper_ally', 'mini_figure_sniper_enemy'],
  shield: ['mini_figure_shield_ally', 'mini_figure_shield_enemy'],
  smg: ['mini_figure_smg_ally', 'mini_figure_smg_enemy'],
  mortar: ['mini_figure_mortar_ally', 'mini_figure_mortar_enemy'],
  medic: ['mini_figure_medic_ally', 'mini_figure_medic_enemy'],
  engineer: ['mini_figure_engineer_ally', 'mini_figure_engineer_enemy'],
  scout: ['mini_figure_scout_ally', 'mini_figure_scout_enemy'],
  // (PHASE26) Placeholders: stand-ins until their own figures are drawn (`FIGURE_BRIEF`).
  molotov: ['mini_figure_grenadier_ally', 'mini_figure_grenadier_enemy'],
  flamethrower: ['mini_figure_bazooka_ally', 'mini_figure_bazooka_enemy'],
};

/** Cached layer choices: no allocations in the render loop. */
export function pilotMiniature(
  roleId: RoleId = 'rifleman',
  role: SoldierRole = 'live',
  alive = true,
): ImageKey | null {
  if (isVehicleRole(roleId)) return null;
  if (!alive) return role === 'enemy' ? 'mini_figure_fallen_enemy' : 'mini_figure_fallen_ally';
  return INFANTRY[lookRole(roleId)]?.[role === 'enemy' ? 1 : 0] ?? null;
}

/** Head points along +x in fallen art. Keep this displacement out of sim collision geometry. */
export function corpsePose(x: number, y: number, direction: number, radius: number) {
  return {
    x: x + Math.cos(direction) * radius * CORPSE_OFFSET_RADII,
    y: y + Math.sin(direction) * radius * CORPSE_OFFSET_RADII,
    facing: direction,
  };
}

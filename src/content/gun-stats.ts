/**
 * (PHASE27, [D233]) A gun's numbers for whoever carries it. A loadout's weapon can be a variant of
 * one of the six basic guns (an LMG is an MG, a revolver a pistol): it fires, records, draws and
 * steadies like that gun, with the numbers in `tuning.loadout.variants`. Recordings keep the basic
 * gun; the soldier's kit says which variant it is, so echoes shoot what the live soldier shot.
 */
import type { RoleId } from '../contracts/mission';
import { parseKit, parseRig, sidearmDef, weaponDef, type VariantId } from './loadouts';
import { roleDef } from './roles';
import type { GunSpread, GunVariant, ShellTuning, Tuning } from './tuning';

export type GunKind = 'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun';

export interface GunStats extends GunSpread {
  damage: number;
  range: number;
  cooldownSeconds: number;
}

export const isGun = (w: string | undefined): w is GunKind =>
  w === 'rifle' || w === 'smg' || w === 'mg' || w === 'pistol' || w === 'sniper' || w === 'shotgun';

/** Which variant this soldier's `gun` is, if any. */
export function variantId(roleId: RoleId | undefined, gun: GunKind): VariantId | undefined {
  const kit = parseKit(roleId);
  if (!kit) return undefined;
  if (gun === 'pistol') return kit.sidearm ? sidearmDef(kit.sidearm).variant : undefined;
  // Only the kit's own weapon is the variant, not some other gun fired on its behalf.
  return roleDef(roleId).weapon === gun ? weaponDef(kit.weapon).variant : undefined;
}

export function variantOf(
  t: Tuning,
  roleId: RoleId | undefined,
  gun: GunKind,
): GunVariant | undefined {
  const id = variantId(roleId, gun);
  return id && t.loadout.variants[id];
}

/** The gun's numbers in this soldier's hands (without a role: the basic gun's). */
export function gunStats(t: Tuning, gun: GunKind, roleId?: RoleId): GunStats {
  const v = variantOf(t, roleId, gun);
  if (v) return v;
  if (gun === 'mg' && parseRig(roleId)?.weapon === 'lmg') return t.loadout.vehicles.lmg;
  return gun === 'shotgun' ? { ...t.shotgun, damage: t.shotgun.pelletDamage } : t[gun];
}

/** The gun's row in `tuning.armor.pierce`: a variant that pierces has its own. */
export function gunDamageKind(t: Tuning, gun: GunKind, roleId?: RoleId): string {
  const id = variantId(roleId, gun);
  return id && t.armor.pierce[id] !== undefined ? id : gun;
}

/** ([D239]) Is this tank's cannon the light one? */
export const hasLightCannon = (roleId: RoleId | undefined): boolean =>
  parseRig(roleId)?.weapon === 'lightCannon';

/** A tank's cannon. */
export function shellStats(t: Tuning, roleId: RoleId | undefined): ShellTuning {
  return hasLightCannon(roleId) ? t.loadout.vehicles.lightCannon : t.shell;
}

/** What this soldier launches. */
export const launcherStats = (t: Tuning, weapon: 'rocket' | 'shell', roleId: RoleId | undefined) =>
  weapon === 'shell' ? shellStats(t, roleId) : t.rocket;

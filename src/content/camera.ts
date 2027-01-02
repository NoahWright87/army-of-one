/**
 * How far each class can look, and how much it zooms in when looking far.
 * Render-side numbers: the sim never reads them.
 *
 * A soldier's look reach is its weapon's range (never less than `minReach`, a rifleman's), times
 * its class's `reach`, plus bonuses for standing still, bracing on cover and (Machine Gunner)
 * being mounted. Aiming further out pans the camera that way until the screen's edge reaches the
 * look reach; past `zoomFrom` of the way out it also zooms in, up to the class's `maxZoom`
 * (a scope: you see further, and less around you).
 *
 * Plain data only.
 */
import type { BaseRoleId, RoleId } from '../contracts/mission';
import { parseKit } from './loadouts';
import { baseRole, hasGear } from './roles';
import { DEFAULT_TUNING } from './tuning';

export interface ClassLook {
  /** × the weapon's range. */
  reach: number; // TUNE
  /** Extra × when mounted / set up (Machine Gunner on cover, Sniper rifle up). */
  setUp: number; // TUNE
  /**
   * Keep the soldier on screen too, zooming out if the aim point and the soldier don't both fit
   * (a phone's narrow side). false: a scope, which may leave the shooter behind.
   */
  keepInView: boolean;
  /** Most it zooms in when looking as far as it can (1 = never). */
  maxZoom: number; // TUNE
  /** The camera may go this far from the soldier, in half-screens (> 1: off screen). */
  maxPan: number; // TUNE
}

export const CAMERA = {
  /** Never less look reach than this (a rifleman's range): even a pistol sees a fight coming. */
  minReach: 520, // TUNE
  /** Look reach bonus standing still, and braced on cover (any class). */
  stillBonus: 0.07, // TUNE
  braceBonus: 0.15, // TUNE
  /** Braced on cover, the camera leans this far toward the way you're facing (units). */
  braceShift: 70, // TUNE
  /** Zooming in starts this far out (share of the look reach). */
  zoomFrom: 0.55, // TUNE
  /**
   * Phones: zoom out until a rifleman's range fits on screen toward the aim: the shorter
   * half-screen covers at least this many world units.
   */
  minHalfView: 290, // TUNE
  /**
   * The soldier stays this far (px) above the screen's bottom edge, clear of the row of
   * buttons there; on a low screen, at most this share of its height.
   */
  bottomRowPx: 104, // TUNE
  bottomRowShare: 0.27, // TUNE
  /** Without a cursor (touch, auto-aim): look this far out (share of the reach). */
  defaultAim: 0.6, // TUNE
  /** The camera pans at least far enough to keep the aim point this far out (share of half
   * the view), so it never leaves the screen. */
  aimOnScreen: 0.75, // TUNE
  /** …and the soldier stays within this share of half the view (zooming out if need be). */
  meOnScreen: 0.85, // TUNE
  /** Aiming (and the camera) goes at most this × the look reach. */
  maxAimShare: 1.1, // TUNE
  /** How quickly the zoom follows (per second, 0..1 of the way). */
  zoomEase: 6, // TUNE
} as const;

const plain: ClassLook = { reach: 1, setUp: 1, maxZoom: 1.05, maxPan: 0.85, keepInView: true };

export const CLASS_LOOK: Record<BaseRoleId, ClassLook> = {
  rifleman: plain,
  smg: plain,
  // The Scout looks far past its pistol's reach.
  engineer: plain,
  // Set up, the Mortar looks far: its shells outrange every gun.
  mortar: { reach: 1, setUp: 3.2, maxZoom: 1.2, maxPan: 2.2, keepInView: true },
  medic: plain,
  scout: { ...plain, reach: 2.4, maxZoom: 1.3, maxPan: 1.6 },
  grenadier: plain,
  shield: plain,
  shotgun: plain,
  bazooka: { ...plain, maxZoom: 1.1 },
  molotov: plain,
  flamethrower: { ...plain, reach: 1.4 }, // sees well past its flames
  gunner: { reach: 1.05, setUp: 1.2, maxZoom: 1.25, maxPan: 1.1, keepInView: true }, // a small zoom
  sniper: { reach: 1, setUp: 1.15, maxZoom: 2.4, maxPan: 3, keepInView: false }, // a scope: zooms a lot
  sidecar: plain,
  truck: plain,
  tank: { ...plain, maxZoom: 1.1 },
};

/** On a mounted gun the reach is the gun's; the camera goes along with it. */
export const MOUNTED_LOOK: ClassLook = {
  reach: 1, // TUNE
  setUp: 1,
  maxZoom: 1.1, // TUNE
  maxPan: 2.2, // TUNE
  keepInView: true,
};

/** A mortar's view: how far it zooms out to show its nearest range. */
export const MORTAR_VIEW = {
  /** Half the screen's height shows at least this × the nearest range… */
  near: 1.15, // TUNE
  /** …but it never zooms out further than this. */
  minZoom: 0.45, // TUNE
} as const;

/** …through an 88's scope: like a Sniper's. */
export const MOUNTED_SCOPE: ClassLook = { ...CLASS_LOOK.sniper, setUp: 1 };

/** How far this soldier's camera looks: its weapon's, and binoculars look like a Scout. */
export function classLook(roleId: RoleId | undefined): ClassLook {
  const base = CLASS_LOOK[baseRole(roleId)];
  // Recon sees further, so its camera looks further.
  const kit = parseKit(roleId);
  const sight = kit ? DEFAULT_TUNING.loadout.classes[kit.classId].sight : 1;
  const own = sight === 1 ? base : { ...base, reach: base.reach * sight };
  if (!hasGear(roleId, 'binoculars')) return own;
  const far = CLASS_LOOK.scout;
  return {
    ...own,
    reach: Math.max(own.reach, far.reach),
    maxZoom: Math.max(own.maxZoom, far.maxZoom),
    maxPan: Math.max(own.maxPan, far.maxPan),
  };
}

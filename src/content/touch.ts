/**
 * (Issue #79) Twin-stick touch controls: gesture thresholds, and each scope's field of view.
 * Render/UI-side numbers: the sim never reads them. Plain data only.
 */
import type { GearIcon } from './gear-icons';
import type { BaseRoleId, RoleId } from '../contracts/mission';
import { baseRole, hasGear } from './roles';
import type { StringKey } from './strings';
import { meters } from './units';

export const TWIN = {
  /** Aim stick output below this (0..1) is the dead centre. */
  aimDeadZone: 0.15, // TUNE
  /**
   * Braced or deployed, the move stick must be pushed this far (0..1) to walk off cover; less does
   * nothing, so a resting or bumped thumb can't pull you out.
   */
  walkOffTilt: 0.6, // TUNE
  /** Past this (0..1) the thumb is in the outer ring and fires. */
  fireRing: 0.75, // TUNE
  /** A touch shorter than this (ms) that moved less than `tapSlopPx` is a tap. */
  tapMs: 220, // TUNE
  tapSlopPx: 14, // TUNE
  /**
   * Where the sticks sit until you first touch them (px in from the side and bottom edges). From
   * then on each stays where your thumb left it.
   */
  home: {
    landscape: { move: { x: 105, y: 170 }, aim: { x: 150, y: 170 } }, // TUNE
    // Lower and further apart: your soldier is between them.
    portrait: { move: { x: 90, y: 135 }, aim: { x: 105, y: 135 } }, // TUNE
  },
  /** A resting stick keeps at least this far (px) from the screen's edges. */
  stickEdgePx: 34, // TUNE
  /** A mounted gun's scope opens this far out (share of its range) with nobody to aim at. */
  scopeStartShare: 0.4, // TUNE
  /** Aim stick fully out looks this share of the look reach (the camera follows). */
  aimReachShare: 1, // TUNE
  /** Dragging a throw button this far (px) reaches the full range: a thumb's length. */
  throwDragPx: 80, // TUNE
  /** Letting go this close (px) to where the drag began calls the throw off. */
  throwCancelPx: 18, // TUNE
  /** The throw buttons sit on the aim stick's left edge: this far (px) from its middle… */
  throwArcPx: 88, // TUNE
  /** …round this direction (degrees, 180 = left, more = up), this far apart. */
  throwArcCenter: 200, // TUNE
  throwArcStep: 45, // TUNE
  /** While dragging a throw, the camera fits this × the throw range round the soldier. */
  throwViewShare: 1.15, // TUNE
  /** A tap-throw with no target and no earlier throw lands ahead, this share of the range out. */
  throwFacingShare: 0.5, // TUNE
  /**
   * Scope mode: one screen px of drag moves the reticle this × the px's world size. A
   * slow finger is finer (`slow`, up to `slowPx` a tick), a quick one crosses the field (`fast`,
   * from `fastPx` a tick).
   */
  scopeDragGain: { slow: 0.45, fast: 1.5, slowPx: 1.5, fastPx: 14 }, // TUNE
  /** Tapping the field in scope mode fires too, as well as the FIRE button. */
  scopeTapFires: false, // TUNE
  /** Aim stick reach (world units) of a rifle with a scope, unscoped: far shots need the scope. */
  unscopedReach: meters(12), // TUNE
} as const;

/**
 * Scope field of view: radius (world units) of the circle round the aim point you can see
 * through it. Per role, so different scopes can see more or less. Roles without one have no scope
 * mask (the Mortar's precision mode has no scope: it lobs over what it can't see).
 */
export const SCOPE_RADIUS: Partial<Record<BaseRoleId, number>> = {
  sniper: meters(3), // TUNE
};

/** The same for a mounted 88's scope. */
export const MOUNTED_SCOPE_RADIUS = meters(4); // TUNE

/** (#79) Roles with a scope (precision) toggle: it settles them (prone / set up) and aims by drag. */
export const PRECISION_ROLES: readonly BaseRoleId[] = ['sniper', 'mortar'];

/**
 * (#79) Throwables: one button each near the aim stick. Only the Grenadier's grenade today (it
 * is also that class's weapon); the list is per role so more can be added. `weapon` is the
 * loadout weapon whose cooldown the button shows.
 */
export interface ThrowableDef {
  id: string;
  icon: GearIcon;
  labelKey: StringKey;
  weapon: 'grenade' | 'molotov';
  /** Gear with its own button (`SoldierInput`'s of the same name), not the weapon. */
  gear?: 'frag' | 'molotov';
}

export const THROWABLES: Partial<Record<BaseRoleId, readonly ThrowableDef[]>> = {
  grenadier: [{ id: 'grenade', icon: 'frag', labelKey: 'touch.throw.grenade', weapon: 'grenade' }],
  molotov: [{ id: 'molotov', icon: 'molotov', labelKey: 'touch.throw.molotov', weapon: 'molotov' }],
};

const THROWN_GEAR: readonly ThrowableDef[] = [
  { id: 'frag', icon: 'frag', labelKey: 'gear.frag', weapon: 'grenade', gear: 'frag' },
  { id: 'molotov', icon: 'molotov', labelKey: 'gear.molotov', weapon: 'molotov', gear: 'molotov' },
];

/** The throw buttons this soldier gets: its class's weapon, or the gear it throws. */
export function throwablesOf(roleId: RoleId | undefined): readonly ThrowableDef[] {
  const gear = THROWN_GEAR.filter((t) => hasGear(roleId, t.gear!));
  return gear.length ? gear : (THROWABLES[baseRole(roleId)] ?? []);
}

/** (#79) How the scope hides what's outside its cone: dimmed, and (Display option) blurred. */
export const SCOPE_LOOK = {
  /** Dimming alone. */
  dim: 0.72, // TUNE
  /** Dimming on top of the blur (the blur does most of the hiding). */
  dimWithBlur: 0.35, // TUNE
  /** Phaser blur: quality 0 (low) … 2 (high), offset (px) and passes. */
  blurQuality: 0, // TUNE
  blurStrength: 3, // TUNE
  blurSteps: 2, // TUNE
  /** Below this frame rate for this many frames in a row with the blur on, it turns itself off. */
  blurMinFps: 45, // TUNE
  blurSlowFrames: 90, // TUNE
} as const;

/**
 * (#79) A tap on the aim stick fires a burst with automatic guns (so quick taps keep the gun
 * going); everything else fires once. Shots per tap, by the gun in hand (the Gun truck's gun is
 * an `mg` too).
 */
export const TAP_BURST: Partial<Record<'smg' | 'mg' | 'rifle', number>> = {
  smg: 3, // TUNE
  mg: 5, // TUNE
};

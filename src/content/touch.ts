/**
 * (Issue #79) Twin-stick touch controls: gesture thresholds, and each scope's field of view.
 * Render/UI-side numbers: the sim never reads them. Plain data only.
 */
import type { RoleId } from '../contracts/mission';
import type { StringKey } from './strings';
import { meters } from './units';

export const TWIN = {
  /** Aim stick output below this (0..1) is the dead centre. */
  aimDeadZone: 0.15, // TUNE
  /** Past this (0..1) the thumb is in the outer ring and fires. */
  fireRing: 0.75, // TUNE
  /** A touch shorter than this (ms) that moved less than `tapSlopPx` is a tap. */
  tapMs: 220, // TUNE
  tapSlopPx: 14, // TUNE
  /** The aim stick's home: this far (px) in from the right and bottom edges. */
  aimHomeRight: 150, // TUNE
  aimHomeBottom: 170, // TUNE
  /** A touch within this of the aim stick's home floats the stick to it. */
  aimZonePx: 140, // TUNE
  /** Aim stick fully out looks this share of the look reach (the camera follows). */
  aimReachShare: 1, // TUNE
  /** While dragging a throw, the camera fits this × the throw range round the soldier. */
  throwViewShare: 1.15, // TUNE
  /** Scope mode: one screen px of drag moves the reticle this × the px's world size. */
  scopeDragGain: 1, // TUNE
} as const;

/**
 * Scope field of view: radius (world units) of the circle round the aim point you can see
 * through it. Per role, so different scopes can see more or less. Roles without one have no scope
 * mask (the Mortar's precision mode has no scope: it lobs over what it can't see).
 */
export const SCOPE_RADIUS: Partial<Record<RoleId, number>> = {
  sniper: meters(3), // TUNE
};

/** (#79) Roles with a scope (precision) toggle: it settles them (prone / set up) and aims by drag. */
export const PRECISION_ROLES: readonly RoleId[] = ['sniper', 'mortar'];

/**
 * (#79) Throwables: one button each near the aim stick. Only the Grenadier's grenade today (it
 * is also that class's weapon); the list is per role so more can be added. `weapon` is the
 * loadout weapon whose cooldown the button shows.
 */
export interface ThrowableDef {
  id: string;
  icon: string;
  labelKey: StringKey;
  weapon: 'grenade';
}

export const THROWABLES: Partial<Record<RoleId, readonly ThrowableDef[]>> = {
  grenadier: [{ id: 'grenade', icon: '💣', labelKey: 'touch.throw.grenade', weapon: 'grenade' }],
};

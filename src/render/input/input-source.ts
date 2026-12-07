import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';

/**
 * Source of per-tick soldier input: keyboard/mouse today; touch, gamepad and auto-aim later
 * (06-b). Called exactly once per sim tick for the live soldier.
 *
 * `read` has no side effects on the sim: the caller decides whether to apply the result. That
 * lets PHASE04's lead-in read (and preview) inputs during the countdown and apply the held
 * input on the tick control switches.
 */
export interface InputSource {
  /** `soldierPos` is the live soldier's world position, used to turn a cursor into an aim angle. */
  read(soldierPos: Vec2): SoldierInput;
  /** Cursor position in world space (for the reticle), if this source has one. */
  pointerWorld(): Vec2 | null;
  destroy(): void;
  /** (07-b) The scene hands every new view to the source (auto-aim and touch read it). */
  observe?(view: WorldView): void;
  /** (PHASE12-d) The player is aiming by hand right now (touch tap-to-aim): auto-aim yields. */
  manualAim?(): boolean;
  /** (07-b) Auto-aim: the current target (present only on auto-aim sources). */
  aimTarget?(): Vec2 | null;
  /**
   * (aim test) Where the hand is aiming on screen right now (canvas px): the mouse, or a finger
   * on the reticle. Null when the aim isn't a screen point (auto-aim, aim stick, drag, no finger).
   */
  aimScreen?(): Vec2 | null;
  /**
   * Touch: the finger on the giant aim stick (the whole screen, `stickLookView`), each axis
   * −1..1. Null when no finger aims that way.
   */
  aimStick?(): Vec2 | null;
  /**
   * Touch, tap aim: the (lifted) finger from the screen centre in short half-screens (not
   * clamped); the camera puts the reticle right there (`fingerLookView`). Null: no finger.
   */
  aimFinger?(): Vec2 | null;
}

/** (aim test) A scene that can map a screen point to its settled aim point (`screenAimWorld`). */
export interface AimHost {
  /** Null: use the camera as it is now. */
  aimWorldAt?(px: number, py: number): Vec2 | null;
  /** Touch: how far the giant aim stick's edge aims right now (`stickReach`); null: unknown. */
  aimReach?(): number | null;
  /** Touch, tap aim: the world point a finger at `v` aims at (`fingerAimWorld`); null: unknown. */
  fingerAimWorld?(pos: Vec2, v: Vec2): Vec2 | null;
}

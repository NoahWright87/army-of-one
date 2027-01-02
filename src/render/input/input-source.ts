import type { Vec2 } from '../../sim/core/vec';
import type { Rect } from '../../sim/world/map';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';

/**
 * Source of per-tick soldier input: keyboard/mouse today; touch, gamepad and auto-aim later
 *. Called exactly once per sim tick for the live soldier.
 *
 * `read` has no side effects on the sim: the caller decides whether to apply the result. That
 * lets the lead-in read (and preview) inputs during the countdown and apply the held
 * input on the tick control switches.
 */
export interface InputSource {
  /** `soldierPos` is the live soldier's world position, used to turn a cursor into an aim angle. */
  read(soldierPos: Vec2): SoldierInput;
  /** Cursor position in world space (for the reticle), if this source has one. */
  pointerWorld(): Vec2 | null;
  destroy(): void;
  /** The scene hands every new view to the source (auto-aim and touch read it). */
  observe?(view: WorldView): void;
  /** The player is aiming by hand right now (touch tap-to-aim): auto-aim yields. */
  manualAim?(): boolean;
  /** (#79) The camera should frame something else for a moment (a throw's range). */
  cameraHint?(): CameraHint | null;
  /** Aiming a throw right now (it lands at `pointerWorld`): what's in hand. */
  aimingThrow?(): 'grenade' | 'molotov' | null;
  /** Forgets a throw being aimed (paused). */
  cancelThrow?(): void;
  /** (#79) Touch scope mode is on: the scene masks what the scope can't see. */
  readonly scope?: boolean;
  /** Auto-aim: the current target (present only on auto-aim sources). */
  aimTarget?(): Vec2 | null;
}

export interface CameraHint {
  /** (#79) Centre on the soldier and zoom out to fit this many world units each way. */
  fitRange?: number;
  /**
   * Pan over `box` by where the cursor is on screen (`at`, -1..1 each way), zoomed out to see
   * `near` around its edges. Not by what it points at: that moves with the camera.
   */
  pan?: { box: Rect; at: Vec2; near: number };
  /** Centre on this, zoomed out the same way. */
  centre?: { on: Vec2; near: number };
}

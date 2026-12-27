import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';

/**
 * Source of per-tick soldier input: keyboard/mouse, touch or gamepad. Called exactly once per sim tick for the live soldier.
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
  /** Sample frame-based input even when this frame has no simulation tick. */
  frame?(enabled: boolean): void;
  /** (07-b) The scene hands every new view to the source (auto-aim and touch read it). */
  observe?(view: WorldView): void;
  /** (PHASE12-d) The player is aiming by hand right now (touch tap-to-aim): auto-aim yields. */
  manualAim?(): boolean;
  /** (#79) The camera should frame something else for a moment (a throw's range). */
  cameraHint?(): CameraHint | null;
  /** ([D261]) Aiming a throw right now (it lands at `pointerWorld`): what's in hand. */
  aimingThrow?(): 'grenade' | 'molotov' | null;
  /** ([D261]) Forgets a throw being aimed (paused). */
  cancelThrow?(): void;
  /** (#79) Touch scope mode is on: the scene masks what the scope can't see. */
  readonly scope?: boolean;
  /** Explicit precision scope toggle, when the current device provides one. */
  readonly scopeOverride?: boolean | undefined;
  /** (07-b) Auto-aim: the current target (present only on auto-aim sources). */
  aimTarget?(): Vec2 | null;
}

/** (#79) Centre on the soldier and zoom out to fit this many world units each way. */
export interface CameraHint {
  fitRange: number;
}

/** Keep the device's full input lifecycle when an overlay temporarily blocks shots. */
export function blockInputFire(source: InputSource, blocked: () => boolean): InputSource {
  return {
    read: (pos) => {
      const input = source.read(pos);
      return blocked() ? { ...input, fire: false } : input;
    },
    frame: (enabled) => source.frame?.(enabled),
    observe: (view) => source.observe?.(view),
    destroy: () => source.destroy(),
    pointerWorld: () => source.pointerWorld(),
    manualAim: () => !!source.manualAim?.(),
    aimTarget: () => source.aimTarget?.() ?? null,
    cameraHint: () => source.cameraHint?.() ?? null,
    aimingThrow: () => source.aimingThrow?.() ?? null,
    cancelThrow: () => source.cancelThrow?.(),
    get scope() {
      return !!source.scope;
    },
    get scopeOverride() {
      return source.scopeOverride;
    },
  };
}

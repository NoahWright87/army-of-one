/** The signs of a map without a drill sergeant: walk up to one to read it. */
import { cloneWorldText } from '../content/world-text';
import type { SignDef } from '../content/sign-styles';
import type { Beacon } from '../render/fog/fog-layer';
import type { SessionOverlay } from '../render/phaser/services';
import { SignpostLayer } from '../render/worldtext/signpost-layer';

/** How wide the fog leaves a sign lit (world units). */
const SIGN_LIGHT_WIDTH = 90; // TUNE

export const signBeacons = (signs: readonly SignDef[]): Beacon[] =>
  signs.map(({ x, y }) => ({ from: { x, y }, width: SIGN_LIGHT_WIDTH }));

export function signOverlay(signs: readonly SignDef[]): SessionOverlay {
  let layer: SignpostLayer | null = null;
  return {
    create(scene) {
      layer = new SignpostLayer(scene, signs, cloneWorldText());
    },
    update(nowMs, live, input) {
      layer?.update(nowMs, live, input.fire);
    },
    respawnUpdate(nowMs) {
      layer?.update(nowMs, null, false);
    },
    destroy() {
      layer?.destroy();
      layer = null;
    },
  };
}

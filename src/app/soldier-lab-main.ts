/** `?scene=soldier-lab`: the 3D soldier behind the sprites. `window.__soldierLab` is for tools. */
import { SOLDIER_POSE_IDS } from '../content/soldier-poses';
import { SoldierRig } from '../render/soldier3d/rig';
import { SoldierLab } from '../ui/soldierlab/soldier-lab';

declare global {
  interface Window {
    __soldierLab?: { exportAll(): Record<string, string> };
  }
}

export async function startSoldierLab(root: HTMLElement): Promise<void> {
  const lab = new SoldierLab(root, await SoldierRig.load());
  window.__soldierLab = {
    /** PNG data URLs by file name. */
    exportAll: () =>
      Object.fromEntries(
        SOLDIER_POSE_IDS.flatMap((id) =>
          [...lab.exportPose(id)].map(([name, canvas]) => [name, canvas.toDataURL('image/png')]),
        ),
      ),
  };
}

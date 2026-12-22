/** `?scene=soldier-lab`: the 3D soldier behind the sprites. `window.__soldierLab` is for tools. */
import type { SoldierClipId } from '../content/soldier-clips';
import { SOLDIER_POSE_IDS } from '../content/soldier-poses';
import { SoldierRig } from '../render/soldier3d/rig';
import { SoldierLab, soldierLabLoading } from '../ui/soldierlab/soldier-lab';

declare global {
  interface Window {
    __soldierLab?: {
      exportAll(): Record<string, string>;
      exportClip(id: SoldierClipId): Promise<{ files: Record<string, string>; info: object }>;
    };
  }
}

export async function startSoldierLab(root: HTMLElement): Promise<void> {
  const loading = soldierLabLoading();
  root.append(loading);
  const rig = await SoldierRig.load().finally(() => loading.remove());
  const lab = new SoldierLab(root, rig);
  window.__soldierLab = {
    /** PNG data URLs by file name. */
    exportAll: () =>
      Object.fromEntries(
        SOLDIER_POSE_IDS.flatMap((id) =>
          [...lab.exportPose(id)].map(([name, canvas]) => [name, canvas.toDataURL('image/png')]),
        ),
      ),
    exportClip: async (id) => {
      const { sheets, info } = await lab.exportClip(id);
      const files = [...sheets].map(([name, canvas]) => [name, canvas.toDataURL('image/png')]);
      return { files: Object.fromEntries(files) as Record<string, string>, info };
    },
  };
}

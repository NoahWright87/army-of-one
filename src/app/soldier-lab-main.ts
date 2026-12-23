/** `?scene=soldier-lab`: the 3D soldier behind the sprites. `window.__soldierLab` is for tools. */
import { LOADOUT_ARMORS } from '../content/soldier-gear';
import { SOLDIER_POSE_IDS } from '../content/soldier-poses';
import { SoldierRig } from '../render/soldier3d/rig';
import {
  SoldierLab,
  soldierLabLoading,
  type Look,
  type SheetFacts,
} from '../ui/soldierlab/soldier-lab';

/** PNG data URLs by file name. */
type Files = Record<string, string>;

declare global {
  interface Window {
    __soldierLab?: {
      exportAll(): Files;
      exportSheets(look: Partial<Look>): Promise<{ files: Files; info: SheetFacts }>;
    };
  }
}

const encode = (canvases: Iterable<[string, HTMLCanvasElement]>): Files =>
  Object.fromEntries([...canvases].map(([name, c]) => [name, c.toDataURL('image/png')]));

export async function startSoldierLab(root: HTMLElement): Promise<void> {
  const loading = soldierLabLoading();
  root.append(loading);
  const rig = await SoldierRig.load().finally(() => loading.remove());
  const lab = new SoldierLab(root, rig);
  window.__soldierLab = {
    exportAll: () =>
      encode(
        SOLDIER_POSE_IDS.flatMap((pose) =>
          LOADOUT_ARMORS.flatMap((armor) => [...lab.exportPose(pose, armor)]),
        ),
      ),
    exportSheets: async (look) => {
      const { sheets, info } = await lab.exportSheets(look);
      return { files: encode(sheets), info };
    },
  };
}

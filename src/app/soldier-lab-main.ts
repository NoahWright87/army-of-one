/** `?scene=soldier-lab`: the 3D soldier behind the sprites. `window.__soldierLab` is for tools. */
import { LOADOUT_ARMORS } from '../content/soldier-gear';
import { SOLDIER_POSE_IDS } from '../content/soldier-poses';
import { SoldierRig } from '../render/soldier3d/rig';
import type { RawFrame } from '../render/soldier-pack/encode';
import { BLANK, bakeSheet, measureHeads, sheetIds } from '../ui/soldierlab/bake';
import {
  SoldierLab,
  soldierLabLoading,
  type Look,
  type SheetFacts,
} from '../ui/soldierlab/soldier-lab';

export type BakedFrame = Omit<RawFrame, 'bare' | 'mask'> & { bare: string; mask: string };

/** PNG data URLs by file name. */
type Files = Record<string, string>;

declare global {
  interface Window {
    __soldierLab?: {
      exportAll(): Files;
      exportSheets(look: Partial<Look>): Promise<{ files: Files; info: SheetFacts }>;
      /** For `npm run bake:soldiers`: a baked sheet's frames, pixels as base64. */
      bake(sheet: string): BakedFrame[];
      /** Only where its muzzles and joints are, without rendering. */
      points(sheet: string): Pick<RawFrame, 'set' | 'muzzle' | 'joints'>[];
      /** Where his head is in every pose, per armor. */
      heads(): ReturnType<typeof measureHeads>;
      sheetIds(): string[];
    };
  }
}

const encode = (canvases: Iterable<[string, HTMLCanvasElement]>): Files =>
  Object.fromEntries([...canvases].map(([name, c]) => [name, c.toDataURL('image/png')]));

function base64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

export async function startSoldierLab(root: HTMLElement): Promise<void> {
  const loading = soldierLabLoading();
  root.append(loading);
  const rig = await SoldierRig.load().finally(() => loading.remove());
  const lab = new SoldierLab(root, rig);
  window.__soldierLab = {
    sheetIds,
    heads: () => lab.withRig((r) => measureHeads(r)),
    bake: (sheet) =>
      lab.withRig((r, sprites) =>
        bakeSheet(r, sprites, sheet).map((f) => ({
          ...f,
          bare: base64(f.bare),
          mask: base64(f.mask),
        })),
      ),
    points: (sheet) =>
      lab.withRig((r) =>
        bakeSheet(r, BLANK, sheet).map(({ set, muzzle, joints }) => ({ set, muzzle, joints })),
      ),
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

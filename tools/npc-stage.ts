import { ARMY_PRESETS, paintArmy, type ArmyColors } from '../src/content/army-colors';
import { NPC_BAKE_PIXELS, NPC_PIXELS, NPC_WALKS, NPC_WALK_FRAMES } from '../src/content/npcs';
import type { SoldierClipId } from '../src/content/soldier-clips';
import type { ArmorId, HelmetId } from '../src/content/soldier-gear';
import { SOLDIER_POSES, type SoldierLayer } from '../src/content/soldier-poses';
import type { NpcKey } from '../src/content/npcs';
import { SoldierRig } from '../src/render/soldier3d/rig';
import { SoldierSpriteRenderer } from '../src/render/soldier3d/sprite-renderer';

interface Outfit {
  colors: ArmyColors;
  armor: ArmorId;
  helmet?: HelmetId;
  armed?: boolean;
  clip?: SoldierClipId;
}

const olive = ARMY_PRESETS.olive;
const looks = {
  desk_clerk: {
    colors: { ...olive, primary: 0xa3996c },
    armor: 'light',
    clip: 'Sitting_Idle_Loop',
  },
  officer: { colors: { ...olive, primary: 0x555a3b }, armor: 'none', helmet: 'beret' },
  guard: { colors: olive, armor: 'light', helmet: 'pot', armed: true, clip: 'Idle_Loop' },
  jogger: { colors: ARMY_PRESETS.grey, armor: 'light', clip: 'Jog_Fwd_Loop' },
  patrol: { colors: olive, armor: 'medium', helmet: 'pot', armed: true, clip: 'Walk_Loop' },
  shooter: { colors: ARMY_PRESETS.desert, armor: 'light', helmet: 'pot', armed: true },
  mechanic: {
    colors: { ...ARMY_PRESETS.grey, primary: 0x537580 },
    armor: 'none',
    clip: 'Fixing_Kneeling',
  },
  scientist: { colors: { ...olive, primary: 0x5e6650 }, armor: 'none', clip: 'Idle_Loop' },
  comms: {
    colors: ARMY_PRESETS.desert,
    armor: 'light',
    helmet: 'beret',
    clip: 'Idle_Talking_Loop',
  },
  trooper: { colors: olive, armor: 'medium', helmet: 'cutaway', armed: true, clip: 'Idle_Loop' },
  projectionist: { colors: ARMY_PRESETS.grey, armor: 'none', clip: 'Sitting_Talking_Loop' },
  sarge: {
    colors: { ...olive, primary: 0x716338 },
    armor: 'medium',
    helmet: 'beret',
    clip: 'Idle_Talking_Loop',
  },
} as const satisfies Record<NpcKey | 'sarge', Outfit>;

function renderOutfit(
  rig: SoldierRig,
  renderer: SoldierSpriteRenderer,
  look: Outfit,
  count: number,
) {
  rig.setArmor(look.armor);
  if (look.helmet) rig.setHelmet(look.helmet);
  const layers: SoldierLayer[] = ['body', 'vest', 'weapon'];
  if (look.helmet) layers.push('helmet');
  const strip = document.createElement('canvas');
  strip.width = NPC_PIXELS * count;
  strip.height = NPC_PIXELS;
  const cell = document.createElement('canvas');
  cell.width = cell.height = NPC_BAKE_PIXELS;
  for (let i = 0; i < count; i++) {
    if (look.clip) {
      const phase = count === 1 ? 0.28 : i / count;
      rig.applyClip(look.clip, rig.clipSeconds(look.clip) * phase, look.armed ?? false);
    } else {
      rig.apply(SOLDIER_POSES.standing);
    }
    const { bare, mask } = renderer.whole(
      { canvas: cell.width, pivot: [0, 0] },
      layers,
      look.armed ?? false,
    );
    paintArmy(bare.data, mask.data, look.colors);
    cell.getContext('2d')!.putImageData(bare, 0, 0);
    strip.getContext('2d')!.drawImage(cell, i * NPC_PIXELS, 0, NPC_PIXELS, NPC_PIXELS);
  }
  return strip;
}

export async function bakeNpcs(rig: SoldierRig, renderer: SoldierSpriteRenderer) {
  const coatRig = await SoldierRig.load(true);
  const coatRenderer = new SoldierSpriteRenderer(coatRig);
  const output: Record<string, string> = {};
  for (const [key, look] of Object.entries(looks)) {
    const scientist = key === 'scientist';
    output['npc_' + key] = renderOutfit(
      scientist ? coatRig : rig,
      scientist ? coatRenderer : renderer,
      look,
      1,
    ).toDataURL();
  }
  for (const key of ['patrol', 'jogger'] as const) {
    output[NPC_WALKS[key].key] = renderOutfit(
      rig,
      renderer,
      looks[key],
      NPC_WALK_FRAMES,
    ).toDataURL();
  }
  return output;
}

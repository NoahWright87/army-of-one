/** Delivered infantry miniatures. Vehicles retain the original renderer. */
import { CORPSE_OFFSET_RADII } from '../content/miniatures';
import type { ImageKey } from '../content/assets';
import type { RoleId } from '../contracts/mission';
import type { SoldierRole } from '../sim/view';

export interface MiniaturePiece {
  base: ImageKey | null;
  figure: ImageKey;
}

function pieces(
  shape: 'round' | 'octagon' | 'square',
  ally: ImageKey,
  enemy: ImageKey,
): Record<
  'live' | 'echo' | 'teammate' | 'enemy' | 'fallenLive' | 'fallenAlly' | 'fallenEnemy',
  MiniaturePiece
> {
  const gold = `mini_base_${shape}_gold` as const;
  const tarnished = `mini_base_${shape}_gold_tarnished` as const;
  const silver = `mini_base_${shape}_silver` as const;
  return {
    live: { base: gold, figure: ally },
    echo: { base: tarnished, figure: ally },
    enemy: { base: silver, figure: enemy },
    teammate: { base: `mini_base_${shape}_silver_tarnished`, figure: ally },
    fallenLive: { base: null, figure: 'mini_figure_fallen_ally' },
    fallenAlly: { base: null, figure: 'mini_figure_fallen_ally' },
    fallenEnemy: { base: null, figure: 'mini_figure_fallen_enemy' },
  };
}

const INFANTRY: Partial<Record<RoleId, ReturnType<typeof pieces>>> = {
  grenadier: pieces('round', 'mini_figure_grenadier_ally', 'mini_figure_grenadier_enemy'),
  gunner: pieces('square', 'mini_figure_gunner_ally', 'mini_figure_gunner_enemy'),
  shotgun: pieces('octagon', 'mini_figure_shotgun_ally', 'mini_figure_shotgun_enemy'),
  bazooka: pieces('square', 'mini_figure_bazooka_ally', 'mini_figure_bazooka_enemy'),
  rifleman: pieces('round', 'mini_figure_rifleman_ally', 'mini_figure_rifleman_enemy'),
  sniper: pieces('round', 'mini_figure_sniper_ally', 'mini_figure_sniper_enemy'),
  shield: pieces('octagon', 'mini_figure_shield_ally', 'mini_figure_shield_enemy'),
  // (PHASE24) Until the SMG sculpt is delivered it borrows the Rifleman's (its role icon differs).
  smg: pieces('round', 'mini_figure_rifleman_ally', 'mini_figure_rifleman_enemy'),
  // (PHASE24) The Scout borrows the Sniper's sculpt until its own is delivered.
  // (PHASE24) The Engineer borrows the Rifleman's sculpt.
  // (PHASE24) The Mortar borrows the Machine Gunner's sculpt; the Medic the Rifleman's.
  mortar: pieces('round', 'mini_figure_gunner_ally', 'mini_figure_gunner_enemy'),
  medic: pieces('round', 'mini_figure_rifleman_ally', 'mini_figure_rifleman_enemy'),
  engineer: pieces('round', 'mini_figure_rifleman_ally', 'mini_figure_rifleman_enemy'),
  scout: pieces('round', 'mini_figure_sniper_ally', 'mini_figure_sniper_enemy'),
};

/** Cached layer choices: no allocations in the render loop. */
export function pilotMiniature(
  roleId: RoleId = 'rifleman',
  role: SoldierRole = 'live',
  alive = true,
  teammate = false,
): MiniaturePiece | null {
  const set = INFANTRY[roleId];
  if (!set) {
    if (alive || roleId === 'truck' || roleId === 'tank') return null;
    return role === 'enemy' ? INFANTRY.rifleman!.fallenEnemy : INFANTRY.rifleman!.fallenAlly;
  }
  if (!alive)
    return role === 'enemy' ? set.fallenEnemy : role === 'live' ? set.fallenLive : set.fallenAlly;
  if (teammate) return set.teammate;
  return role === 'live' ? set.live : role === 'enemy' ? set.enemy : set.echo;
}

/** Head points along +x in fallen art. Keep this displacement out of sim collision geometry. */
export function corpsePose(x: number, y: number, direction: number, radius: number) {
  return {
    x: x + Math.cos(direction) * radius * CORPSE_OFFSET_RADII,
    y: y + Math.sin(direction) * radius * CORPSE_OFFSET_RADII,
    facing: direction,
  };
}

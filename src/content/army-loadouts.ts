/**
 * ([D297]) What our soldiers carry in the missions from real battles: preset, so everyone has gear
 * that fits the day and does the job. The player's own loadouts are for the other missions.
 * One loadout per class; a first step toward armies (issue #123). The nearest guns we have.
 */
import { defaultLoadouts, type Loadout, type LoadoutSet } from './loadouts';
import { rosterOf } from './roles';
import type { ClassId, RoleId } from '../contracts/mission';

type Kit = Omit<Loadout, 'classId'>;

function army(kits: Record<ClassId, Kit>): readonly RoleId[] {
  const set: LoadoutSet = defaultLoadouts(); // the vehicles as they come
  for (const [classId, kit] of Object.entries(kits) as [ClassId, Kit][]) {
    set[classId] = { classId, ...kit };
  }
  return rosterOf(set);
}

const medium = { sidearm: null, armor: 'medium' } as const;
const SNIPER: Kit = {
  weapon: 'sniper',
  sidearm: 'pistol',
  armor: 'ghillie',
  gear: ['binoculars', 'boots'],
};

/** British glider troops, June 1944. */
export const BRITISH_AIRBORNE: readonly RoleId[] = army({
  infantry: { ...medium, weapon: 'rifle', gear: ['frag', 'bandolier'] }, // Lee-Enfield
  heavy: { ...medium, weapon: 'lmg', gear: ['frag', 'bandolier'] }, // Bren
  support: { ...medium, weapon: 'smg', gear: ['medkit', 'bandolier'] }, // Sten
  engineer: { ...medium, weapon: 'smg', gear: ['sandbags', 'mineDetector'] }, // Sten
  demolitions: { ...medium, weapon: 'bazooka', gear: ['frag', 'bandolier'] }, // PIAT
  recon: SNIPER,
});

/** US infantry and paratroopers on D-Day. */
export const US_ARMY: readonly RoleId[] = army({
  infantry: { ...medium, weapon: 'rifle', gear: ['frag', 'bandolier'] }, // M1 Garand
  heavy: { ...medium, weapon: 'mg', gear: ['frag', 'bandolier'] }, // M1919
  support: { ...medium, weapon: 'carbine', gear: ['medkit', 'bandolier'] }, // M1 carbine
  engineer: { ...medium, weapon: 'carbine', gear: ['sandbags', 'mineDetector'] },
  demolitions: { ...medium, weapon: 'bazooka', gear: ['frag', 'bandolier'] },
  recon: SNIPER,
});

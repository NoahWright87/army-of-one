/**
 * What our soldiers carry in the missions from real battles: preset, so everyone has gear
 * that fits the day and does the job. The player's own loadouts are for the other missions.
 * One loadout per class; a first step toward armies (issue #123). The nearest guns we have.
 */
import { defaultLoadouts, parseKit, type Loadout, type LoadoutSet } from './loadouts';
import { rosterOf } from './roles';
import type { ClassId, RoleId } from '../contracts/mission';

type Kit = Omit<Loadout, 'classId'>;

type Kits = Record<ClassId, Kit>;

function army(kits: Kits): readonly RoleId[] {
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

/** British glider troops, June 1944. On foot: a glider brings no trucks or tanks. */
export const BRITISH_AIRBORNE: readonly RoleId[] = army({
  infantry: { ...medium, weapon: 'rifle', gear: ['frag', 'bandolier'] }, // Lee-Enfield
  heavy: { ...medium, weapon: 'lmg', gear: ['frag', 'bandolier'] }, // Bren
  support: { ...medium, weapon: 'smg', gear: ['medkit', 'bandolier'] }, // Sten
  engineer: { ...medium, weapon: 'smg', gear: ['sandbags', 'mineDetector'] }, // Sten
  demolitions: { ...medium, weapon: 'bazooka', gear: ['frag', 'bandolier'] }, // PIAT
  recon: SNIPER,
}).filter((role) => parseKit(role));

/** US infantry and paratroopers on D-Day. */
const US_KITS: Kits = {
  infantry: { ...medium, weapon: 'rifle', gear: ['frag', 'bandolier'] }, // M1 Garand
  heavy: { ...medium, weapon: 'mg', gear: ['frag', 'bandolier'] }, // M1919
  support: { ...medium, weapon: 'carbine', gear: ['medkit', 'bandolier'] }, // M1 carbine
  engineer: { ...medium, weapon: 'carbine', gear: ['sandbags', 'mineDetector'] },
  demolitions: { ...medium, weapon: 'bazooka', gear: ['frag', 'bandolier'] },
  recon: SNIPER,
};
export const US_ARMY: readonly RoleId[] = army(US_KITS);

/** US paratroopers: nothing on wheels or tracks comes by parachute. */
export const US_AIRBORNE: readonly RoleId[] = US_ARMY.filter((role) => parseKit(role));

/** Omaha has bunkers and no armour, so a flamethrower there. */
export const US_ARMY_OMAHA: readonly RoleId[] = army({
  ...US_KITS,
  demolitions: { ...medium, weapon: 'flamethrower', gear: ['frag', 'boots'] },
});

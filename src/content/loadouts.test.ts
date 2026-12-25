/** (PHASE27) The loadout rules ([D227]–[D230], [D232]). */
import { describe, expect, it } from 'vitest';
import {
  ARMORS,
  armorSlots,
  CLASSES,
  defaultLoadouts,
  GEAR,
  gearFor,
  isLegalKit,
  kitId,
  kitsOf,
  legalLoadout,
  parseKit,
  parseLoadouts,
  PLANNED_EQUIPMENT,
  rosterKey,
  SIDEARMS,
  startLoadout,
  weaponDef,
  WEAPONS,
  type GearId,
  type Loadout,
} from './loadouts';
import {
  baseRole,
  freeRole,
  hasGear,
  isDeployable,
  isRoleId,
  lookRole,
  pickerRoster,
  roleDef,
  ROLES,
  rosterOf,
} from './roles';

const recon = startLoadout('recon');

/** Every loadout a player could build. */
function everyLoadout(): Loadout[] {
  const out: Loadout[] = [];
  for (const c of CLASSES) {
    for (const weapon of c.weapons) {
      for (const armor of c.armor) {
        const gear = gearFor(c.id, weapon).map((g) => g.id);
        const add = (g: GearId[]) =>
          out.push(legalLoadout({ classId: c.id, weapon, sidearm: null, armor, gear: g }));
        add([]);
        for (const a of gear) add([a]);
        for (const a of gear) for (const b of gear) if (a < b) add([a, b]);
      }
    }
  }
  return out;
}

describe('classes', () => {
  it('are the six of the brief, Infantry free, each starting with a legal loadout', () => {
    expect(CLASSES.map((c) => c.id)).toEqual([
      'infantry',
      'heavy',
      'support',
      'engineer',
      'demolitions',
      'recon',
    ]);
    for (const c of CLASSES) {
      const l = startLoadout(c.id);
      expect(legalLoadout(l)).toEqual(l);
      expect(l.gear).toHaveLength(armorSlots(l.armor));
      expect(isLegalKit(kitId(l))).toBe(true);
    }
    for (const l of everyLoadout().filter((x) => x.classId === 'infantry'))
      expect(roleDef(kitId(l)).cost).toBe(0);
  });

  it('armor decides the gear slots; Recon swaps heavy armor for a ghillie suit', () => {
    expect(Object.fromEntries(ARMORS.map((a) => [a.id, a.slots]))).toMatchObject({
      light: 3,
      medium: 2,
    });
    expect(armorSlots('heavy')).toBeLessThan(2);
    for (const c of CLASSES) {
      expect(c.armor.includes('ghillie')).toBe(c.id === 'recon');
      expect(c.armor.includes('heavy')).toBe(c.id !== 'recon');
      // Every slot can be filled, whatever the weapon and armor.
      for (const w of c.weapons)
        expect(gearFor(c.id, w).length).toBeGreaterThanOrEqual(
          Math.max(...c.armor.map(armorSlots)),
        );
    }
  });

  it('placeholders are never offered and never valid', () => {
    const real = new Set<string>([...WEAPONS, ...SIDEARMS, ...GEAR].map((x) => x.id));
    for (const p of PLANNED_EQUIPMENT) {
      expect(p.status).toBe('planned');
      expect(real.has(p.id)).toBe(false);
      expect(parseKit(`kit:infantry/${p.id}/-/light/-`)).toBeNull();
      expect(parseKit(`kit:infantry/rifle/-/light/${p.id}`)).toBeNull();
    }
  });
});

describe('legalLoadout', () => {
  it('drops gear past the slots, doubles, and what the class may not take', () => {
    const l = legalLoadout({
      classId: 'recon',
      weapon: 'bazooka',
      sidearm: null,
      armor: 'heavy',
      gear: ['boots', 'boots', 'frag', 'bandolier', 'binoculars'],
    });
    expect(l).toEqual({
      classId: 'recon',
      weapon: 'sniper',
      sidearm: 'pistol',
      armor: 'ghillie',
      gear: ['bandolier', 'boots'],
    });
  });

  it('has a sidearm only when the weapon needs one', () => {
    const shield = startLoadout('support');
    expect(shield.weapon).toBe('shield');
    expect(shield.sidearm).toBe('pistol');
    expect(legalLoadout({ ...shield, weapon: 'smg' }).sidearm).toBeNull();
    for (const l of everyLoadout()) expect(l.sidearm !== null).toBe(!!weaponDef(l.weapon).sidearm);
  });
});

describe('sidearms ([D233])', () => {
  it('the silenced pistol is Recon’s alone; an illegal pick becomes the pistol', () => {
    const recon = { ...startLoadout('recon'), sidearm: 'silencedPistol' as const };
    expect(legalLoadout(recon).sidearm).toBe('silencedPistol');
    const support = { ...startLoadout('support'), sidearm: 'silencedPistol' as const };
    expect(legalLoadout(support).sidearm).toBe('pistol');
    expect(legalLoadout({ ...support, sidearm: 'revolver' }).sidearm).toBe('revolver');
  });

  it('a flamethrower leaves the bandolier behind', () => {
    const l = legalLoadout({ ...startLoadout('heavy'), weapon: 'flamethrower' });
    expect(l.gear).toEqual(['molotov']);
  });
});

describe('kit ids', () => {
  it('round-trip, whatever order the gear was picked in', () => {
    for (const l of everyLoadout()) {
      expect(parseKit(kitId(l))).toEqual(l);
      expect(isLegalKit(kitId(l))).toBe(true);
      expect(isRoleId(kitId(l))).toBe(true);
    }
    expect(kitId({ ...recon, gear: ['boots', 'binoculars'] })).toBe(
      kitId({ ...recon, gear: ['binoculars', 'boots'] }),
    );
  });

  it('junk is refused, and an illegal kit is readable but not deployable', () => {
    for (const bad of [
      '',
      'kit:',
      'kit:wizard/rifle/-/light/-',
      'kit:infantry/rifle/-/light/boots+frag', // not in catalog order
      'kit:infantry/rifle/-/light/boots+boots',
      'kit:infantry/rifle/-/light/-/x',
      'kit:infantry/rifle/-/light/',
      `kit:${'x'.repeat(500)}`,
      42,
      null,
    ]) {
      expect(parseKit(bad)).toBeNull();
      expect(isDeployable(bad)).toBe(false);
    }
    const tooMuch = 'kit:infantry/rifle/-/heavy/frag+bandolier+boots';
    expect(parseKit(tooMuch)).not.toBeNull();
    expect(isRoleId(tooMuch)).toBe(true); // an old recording still plays
    expect(isDeployable(tooMuch)).toBe(false);
    expect(isDeployable('gunner')).toBe(true);
  });

  it('resolve to the built-in role their weapon works like', () => {
    const k = kitId({ ...startLoadout('engineer'), weapon: 'shotgun' });
    expect(baseRole(k)).toBe('shotgun');
    expect(lookRole(k)).toBe('engineer');
    expect(roleDef(k).weapon).toBe('shotgun');
    expect(roleDef(k).nameKey).toBe('class.engineer');
    expect(hasGear(k, 'sandbags')).toBe(true);
    expect(hasGear(k, 'medkit')).toBe(false);
    expect(hasGear('medic', 'medkit')).toBe(true); // the old specialists keep theirs
    expect(baseRole('scout')).toBe('scout');
  });
});

describe('rosters', () => {
  it('six classes, then the vehicles; the free one is the Infantry', () => {
    const roster = rosterOf(defaultLoadouts());
    expect(roster.map(rosterKey)).toEqual([
      'infantry',
      'heavy',
      'support',
      'engineer',
      'demolitions',
      'recon',
      'truck',
      'tank',
      'sidecar',
    ]);
    expect(freeRole(roster)).toBe(roster[0]);
    expect(freeRole(undefined)).toBe('rifleman');
    expect(freeRole(['rifleman', 'shield'])).toBe('rifleman');
  });

  it('a map with the old roles (basic training) still lists them all', () => {
    const roster = rosterOf(defaultLoadouts());
    expect(pickerRoster(roster)).toBe(roster);
    expect(pickerRoster(['rifleman', 'shield'])).toEqual(ROLES.map((r) => r.id));
    expect(pickerRoster(undefined)).toHaveLength(ROLES.length);
  });

  it('stored loadouts are made legal; junk falls back to the defaults', () => {
    const set = defaultLoadouts();
    set.heavy = { ...set.heavy, armor: 'light', gear: ['frag', 'bandolier', 'boots'] };
    expect(parseLoadouts(JSON.parse(JSON.stringify(kitsOf(set))))).toEqual(set);
    expect(parseLoadouts('nope')).toEqual(defaultLoadouts());
    const mixed = parseLoadouts([7, 'kit:infantry/smg/-/heavy/frag+bandolier+boots']);
    expect(mixed.infantry).toEqual({
      classId: 'infantry',
      weapon: 'smg',
      sidearm: null,
      armor: 'heavy',
      gear: ['frag'],
    });
    expect(mixed.recon).toEqual(recon);
  });
});

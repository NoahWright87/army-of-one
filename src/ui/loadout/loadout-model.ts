/**
 * (PHASE27, [D227]–[D229], [D232]) What the loadout screen shows and what a tap does. Pure: the
 * DOM is `loadout-screen.ts`. Every tap ends in `legalLoadout`, so there's never an illegal pick.
 */
import type { GearIcon } from '../../content/gear-icons';
import {
  ARMORS,
  BODIES,
  armorSlots,
  classDef,
  GEAR,
  gearFor,
  legalLoadout,
  parseKit,
  parseRig,
  SIDEARMS,
  sidearmsFor,
  vehicleDef,
  vehicleWeaponDef,
  weaponDef,
  type ArmorId,
  type BodyId,
  type GearId,
  type Loadout,
  type Rig,
  type SidearmId,
  type VehicleWeaponId,
  type WeaponId,
} from '../../content/loadouts';
import { str, type StringKey } from '../../content/strings';
import type { RoleId } from '../../contracts/mission';

/**
 * A class being edited. `slots` keeps which row each piece of gear is in, and remembers gear
 * from rows a heavier armor hides, so switching armor back brings it back.
 */
export interface LoadoutDraft {
  loadout: Loadout;
  slots: (GearId | null)[];
}

export type RowId = 'weapon' | 'sidearm' | 'armor' | 'body' | `gear${number}`;

export interface Tile {
  id: string;
  nameKey: StringKey;
  /** A weapon's role icon, or a picture of the gear. */
  icon: { role: ReturnType<typeof weaponDef>['icon'] } | { gear: GearIcon } | { pistol: true };
  on: boolean;
  /** Gear already in another row: picking it here swaps the two. */
  taken: boolean;
}

export interface Row {
  id: RowId;
  labelKey: StringKey;
  /** The picked tile's one line, or null when the row is empty. */
  blurbKey: StringKey | null;
  tiles: Tile[];
}

const MAX_SLOTS = Math.max(...ARMORS.map((a) => a.slots));

export function draftOf(l: Loadout): LoadoutDraft {
  const loadout = legalLoadout(l);
  return {
    loadout,
    slots: Array.from({ length: MAX_SLOTS }, (_, i) => loadout.gear[i] ?? null),
  };
}

function settle(loadout: Loadout, slots: (GearId | null)[]): LoadoutDraft {
  const shown = slots.slice(0, armorSlots(loadout.armor)).filter((g): g is GearId => g !== null);
  return { loadout: legalLoadout({ ...loadout, gear: shown }), slots };
}

/** A tap on a tile. The picked gear tile again empties its row. */
export function pick(d: LoadoutDraft, row: RowId, id: string): LoadoutDraft {
  const l = d.loadout;
  if (row === 'weapon') {
    const next = legalLoadout({ ...l, weapon: id as WeaponId });
    const allowed = new Set(gearFor(l.classId, next.weapon).map((g) => g.id));
    return settle(
      next,
      d.slots.map((g) => (g && allowed.has(g) ? g : null)),
    );
  }
  if (row === 'sidearm') return settle({ ...l, sidearm: id as SidearmId }, d.slots);
  if (row === 'armor') {
    if (!classDef(l.classId).armor.includes(id as ArmorId)) return d;
    return settle({ ...l, armor: id as ArmorId }, d.slots);
  }
  const at = Number(row.slice(4));
  const gear = id as GearId;
  if (at >= armorSlots(l.armor) || !gearFor(l.classId, l.weapon).some((g) => g.id === gear))
    return d;
  const slots = [...d.slots];
  const from = slots.indexOf(gear);
  if (from === at) slots[at] = null;
  else {
    if (from >= 0) slots[from] = slots[at]!;
    slots[at] = gear;
  }
  return settle(l, slots);
}

export function rowsOf(d: LoadoutDraft): Row[] {
  const l = d.loadout;
  const c = classDef(l.classId);
  const w = weaponDef(l.weapon);
  const rows: Row[] = [
    {
      id: 'weapon',
      labelKey: 'kit.row.weapon',
      blurbKey: w.blurbKey,
      tiles: c.weapons.map((id) => {
        const def = weaponDef(id);
        return {
          id,
          nameKey: def.nameKey,
          icon: { role: def.icon },
          on: id === l.weapon,
          taken: false,
        };
      }),
    },
  ];
  if (w.sidearm) {
    rows.push({
      id: 'sidearm',
      labelKey: 'kit.row.sidearm',
      blurbKey: SIDEARMS.find((s) => s.id === l.sidearm)?.blurbKey ?? null,
      tiles: sidearmsFor(l.classId).map((s) => ({
        id: s.id,
        nameKey: s.nameKey,
        icon: { pistol: true },
        on: s.id === l.sidearm,
        taken: false,
      })),
    });
  }
  rows.push({
    id: 'armor',
    labelKey: 'kit.row.armor',
    blurbKey: ARMORS.find((a) => a.id === l.armor)!.blurbKey,
    tiles: ARMORS.filter((a) => c.armor.includes(a.id)).map((a) => ({
      id: a.id,
      nameKey: a.nameKey,
      icon: { gear: a.icon },
      on: a.id === l.armor,
      taken: false,
    })),
  });
  const n = armorSlots(l.armor);
  for (let i = 0; i < n; i++) {
    const at = d.slots[i];
    rows.push({
      id: `gear${i}`,
      labelKey: 'kit.row.gear',
      blurbKey: GEAR.find((g) => g.id === at)?.blurbKey ?? null,
      tiles: gearFor(l.classId, l.weapon).map((g) => ({
        id: g.id,
        nameKey: g.nameKey,
        icon: { gear: g.icon },
        on: g.id === at,
        taken: g.id !== at && d.slots.slice(0, n).includes(g.id),
      })),
    });
  }
  return rows;
}

/** ([D239]) A tap on a vehicle's tile. */
export function pickRig(r: Rig, row: RowId, id: string): Rig {
  if (row === 'weapon' && vehicleDef(r.vehicle).weapons.includes(id as VehicleWeaponId))
    return { ...r, weapon: id as VehicleWeaponId };
  if (row === 'body' && BODIES.some((b) => b.id === id)) return { ...r, body: id as BodyId };
  return r;
}

export function rigRows(r: Rig): Row[] {
  return [
    {
      id: 'weapon',
      labelKey: 'kit.row.weapon',
      blurbKey: vehicleWeaponDef(r.weapon).blurbKey,
      tiles: vehicleDef(r.vehicle).weapons.map((id) => {
        const w = vehicleWeaponDef(id);
        return {
          id,
          nameKey: w.nameKey,
          icon: { role: w.icon },
          on: id === r.weapon,
          taken: false,
        };
      }),
    },
    {
      id: 'body',
      labelKey: 'kit.row.body',
      blurbKey: BODIES.find((b) => b.id === r.body)!.blurbKey,
      tiles: BODIES.map((b) => ({
        id: b.id,
        nameKey: b.nameKey,
        icon: { gear: b.icon },
        on: b.id === r.body,
        taken: false,
      })),
    },
  ];
}

/** "Shotgun · Medium": a kit's gun and armor, and its gear apart; null for anything else. */
export function kitParts(
  roleId: RoleId | undefined,
): { line: string; gear: { icon: GearIcon; name: string }[] } | null {
  const rig = parseRig(roleId);
  if (rig) {
    const body = BODIES.find((b) => b.id === rig.body)!;
    return {
      line: `${str(vehicleWeaponDef(rig.weapon).nameKey)} · ${str(body.nameKey)}`,
      gear: [],
    };
  }
  const l = parseKit(roleId);
  if (!l) return null;
  return {
    line: `${str(weaponDef(l.weapon).nameKey)} · ${str(ARMORS.find((a) => a.id === l.armor)!.nameKey)}`,
    gear: GEAR.filter((g) => l.gear.includes(g.id)).map((g) => ({
      icon: g.icon,
      name: str(g.nameKey),
    })),
  };
}

/** "Shotgun · Medium · Sandbags, Mine detector": the same, all in words. */
export function kitLine(roleId: RoleId | undefined): string | null {
  const kit = kitParts(roleId);
  if (!kit) return null;
  const gear = kit.gear.map((g) => g.name).join(', ');
  return gear ? `${kit.line} · ${gear}` : kit.line;
}

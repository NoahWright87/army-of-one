/**
 * The six classes and what they can carry: weapons, sidearms, armor and
 * gear, and who may take what. Plain data plus the pure rules that read it.
 * What each piece does in a fight is `tuning.loadout` (and the weapons' own tuning).
 *
 * A finished loadout is a `KitId` string, which is a `RoleId`: see `contracts/mission.ts`.
 *
 * `status: 'planned'` entries are placeholders for follow-ups: they document the catalog of issue
 * #83 and are never offered, never valid in a kit, and do nothing.
 *
 * WHO MAY TAKE WHAT (`classes`, `not`) IS PROVISIONAL: a first guess for the owner.
 */
import type { GearIcon } from './gear-icons';
import type {
  BaseRoleId,
  ClassId,
  KitId,
  RoleId,
  RosterKey,
  VehicleRoleId,
} from '../contracts/mission';
import type { StringKey } from './strings';

export type WeaponId =
  | 'rifle'
  | 'assaultRifle'
  | 'carbine'
  | 'smg'
  | 'mg'
  | 'lmg'
  | 'flamethrower'
  | 'shield'
  | 'shotgun'
  | 'bazooka'
  | 'mortar'
  | 'sniper'
  | 'scopedRifle'
  | 'silencedSniper'
  | 'antiTankRifle';
export type SidearmId = 'pistol' | 'revolver' | 'silencedPistol';
/** Weapons that are a basic gun with other numbers (`tuning.loadout.variants`). */
export type VariantId =
  | 'assaultRifle'
  | 'carbine'
  | 'lmg'
  | 'scopedRifle'
  | 'silencedSniper'
  | 'antiTankRifle'
  | 'revolver'
  | 'silencedPistol';
export type ArmorId = 'light' | 'medium' | 'heavy' | 'ghillie';
export type GearId =
  | 'frag'
  | 'molotov'
  | 'sandbags'
  | 'medkit'
  | 'mineDetector'
  | 'binoculars'
  | 'bandolier'
  | 'boots';

export interface Loadout {
  classId: ClassId;
  weapon: WeaponId;
  sidearm: SidearmId | null;
  armor: ArmorId;
  /** In catalog order, no doubles, at most the armor's slots. */
  gear: GearId[];
}

export interface ClassDef {
  id: ClassId;
  nameKey: StringKey;
  blurbKey: StringKey;
  weapons: readonly WeaponId[];
  armor: readonly ArmorId[];
  /** What a player who never opens the loadout screen gets. */
  start: Omit<Loadout, 'classId'>;
}

export interface WeaponDef {
  id: WeaponId;
  nameKey: StringKey;
  blurbKey: StringKey;
  icon: BaseRoleId;
  /** The built-in role whose weapon code, AI profile and camera this weapon uses. */
  role: BaseRoleId;
  /** The basic gun (`role`'s) with its own numbers. */
  variant?: VariantId;
  /** Shows the sidearm row. */
  sidearm?: true;
}

export interface SidearmDef {
  id: SidearmId;
  nameKey: StringKey;
  blurbKey: StringKey;
  /** The pistol with its own numbers. */
  variant?: VariantId;
  classes: readonly ClassId[];
}

export interface GearDef {
  id: GearId;
  nameKey: StringKey;
  blurbKey: StringKey;
  icon: GearIcon;
  /** `passive`: always on; `aura`: helps others nearby; `active`: a button and a cooldown. */
  kind: 'passive' | 'aura' | 'active';
  classes: readonly ClassId[];
  /** Weapons it can't go with. */
  not?: readonly WeaponId[];
}

const ALL: readonly ClassId[] = [
  'infantry',
  'heavy',
  'support',
  'engineer',
  'demolitions',
  'recon',
];

const BODY: readonly ArmorId[] = ['light', 'medium', 'heavy'];

export const CLASSES: readonly ClassDef[] = [
  {
    id: 'infantry',
    nameKey: 'class.infantry',
    blurbKey: 'class.infantry.blurb',
    weapons: ['rifle', 'assaultRifle', 'smg'],
    armor: BODY,
    start: { weapon: 'rifle', sidearm: null, armor: 'medium', gear: ['frag', 'molotov'] },
  },
  {
    id: 'heavy',
    nameKey: 'class.heavy',
    blurbKey: 'class.heavy.blurb',
    weapons: ['mg', 'lmg', 'flamethrower'],
    armor: BODY,
    start: { weapon: 'mg', sidearm: null, armor: 'medium', gear: ['frag', 'bandolier'] },
  },
  {
    id: 'support',
    nameKey: 'class.support',
    blurbKey: 'class.support.blurb',
    weapons: ['carbine', 'smg', 'shield'],
    armor: BODY,
    start: { weapon: 'shield', sidearm: 'pistol', armor: 'medium', gear: ['medkit', 'bandolier'] },
  },
  {
    id: 'engineer',
    nameKey: 'class.engineer',
    blurbKey: 'class.engineer.blurb',
    weapons: ['carbine', 'smg', 'shotgun'],
    armor: BODY,
    start: {
      weapon: 'shotgun',
      sidearm: null,
      armor: 'medium',
      gear: ['sandbags', 'mineDetector'],
    },
  },
  {
    id: 'demolitions',
    nameKey: 'class.demolitions',
    blurbKey: 'class.demolitions.blurb',
    weapons: ['bazooka', 'mortar', 'flamethrower'],
    armor: BODY,
    start: { weapon: 'bazooka', sidearm: null, armor: 'medium', gear: ['frag', 'bandolier'] },
  },
  {
    id: 'recon',
    nameKey: 'class.recon',
    blurbKey: 'class.recon.blurb',
    weapons: ['sniper', 'scopedRifle', 'silencedSniper', 'antiTankRifle'],
    armor: ['light', 'medium', 'ghillie'],
    start: {
      weapon: 'sniper',
      sidearm: 'silencedPistol',
      armor: 'ghillie',
      gear: ['binoculars', 'boots'],
    },
  },
];

export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 'rifle',
    nameKey: 'weapon.rifle',
    blurbKey: 'weapon.rifle.blurb',
    icon: 'rifleman',
    role: 'rifleman',
  },
  {
    id: 'assaultRifle',
    nameKey: 'weapon.assaultRifle',
    blurbKey: 'weapon.assaultRifle.blurb',
    icon: 'rifleman',
    role: 'rifleman',
    variant: 'assaultRifle',
  },
  {
    id: 'carbine',
    nameKey: 'weapon.carbine',
    blurbKey: 'weapon.carbine.blurb',
    icon: 'rifleman',
    role: 'rifleman',
    variant: 'carbine',
  },
  { id: 'smg', nameKey: 'weapon.smg', blurbKey: 'weapon.smg.blurb', icon: 'smg', role: 'smg' },
  { id: 'mg', nameKey: 'weapon.mg', blurbKey: 'weapon.mg.blurb', icon: 'gunner', role: 'gunner' },
  {
    id: 'lmg',
    nameKey: 'weapon.lmg',
    blurbKey: 'weapon.lmg.blurb',
    icon: 'gunner',
    role: 'gunner',
    variant: 'lmg',
  },
  {
    id: 'flamethrower',
    nameKey: 'weapon.flamethrower',
    blurbKey: 'weapon.flamethrower.blurb',
    icon: 'flamethrower',
    role: 'flamethrower',
  },
  {
    id: 'shield',
    nameKey: 'weapon.shield',
    blurbKey: 'weapon.shield.blurb',
    icon: 'shield',
    role: 'shield',
    sidearm: true,
  },
  {
    id: 'shotgun',
    nameKey: 'weapon.shotgun',
    blurbKey: 'weapon.shotgun.blurb',
    icon: 'shotgun',
    role: 'shotgun',
  },
  {
    id: 'bazooka',
    nameKey: 'weapon.bazooka',
    blurbKey: 'weapon.bazooka.blurb',
    icon: 'bazooka',
    role: 'bazooka',
  },
  {
    id: 'mortar',
    nameKey: 'weapon.mortar',
    blurbKey: 'weapon.mortar.blurb',
    icon: 'mortar',
    role: 'mortar',
    sidearm: true,
  },
  {
    id: 'sniper',
    nameKey: 'weapon.sniper',
    blurbKey: 'weapon.sniper.blurb',
    icon: 'sniper',
    role: 'sniper',
    sidearm: true,
  },
  {
    id: 'scopedRifle',
    nameKey: 'weapon.scopedRifle',
    blurbKey: 'weapon.scopedRifle.blurb',
    icon: 'sniper',
    role: 'sniper',
    variant: 'scopedRifle',
    sidearm: true,
  },
  {
    id: 'silencedSniper',
    nameKey: 'weapon.silencedSniper',
    blurbKey: 'weapon.silencedSniper.blurb',
    icon: 'sniper',
    role: 'sniper',
    variant: 'silencedSniper',
    sidearm: true,
  },
  {
    id: 'antiTankRifle',
    nameKey: 'weapon.antiTankRifle',
    blurbKey: 'weapon.antiTankRifle.blurb',
    icon: 'sniper',
    role: 'sniper',
    variant: 'antiTankRifle',
    sidearm: true,
  },
];

/** The first is what a class gets when its pick isn't allowed. */
export const SIDEARMS: readonly SidearmDef[] = [
  { id: 'pistol', nameKey: 'sidearm.pistol', blurbKey: 'sidearm.pistol.blurb', classes: ALL },
  {
    id: 'revolver',
    nameKey: 'sidearm.revolver',
    blurbKey: 'sidearm.revolver.blurb',
    variant: 'revolver',
    classes: ALL,
  },
  {
    id: 'silencedPistol',
    nameKey: 'sidearm.silencedPistol',
    blurbKey: 'sidearm.silencedPistol.blurb',
    variant: 'silencedPistol',
    classes: ['recon'],
  },
];

/** Gear slots per armor; what the armor does is `tuning.loadout.armor`. */
export const ARMORS: readonly {
  id: ArmorId;
  nameKey: StringKey;
  blurbKey: StringKey;
  icon: GearIcon;
  slots: number;
}[] = [
  {
    id: 'light',
    nameKey: 'armor.light',
    blurbKey: 'armor.light.blurb',
    icon: 'armor_light',
    slots: 3,
  },
  {
    id: 'medium',
    nameKey: 'armor.medium',
    blurbKey: 'armor.medium.blurb',
    icon: 'armor_medium',
    slots: 2,
  },
  {
    id: 'heavy',
    nameKey: 'armor.heavy',
    blurbKey: 'armor.heavy.blurb',
    icon: 'armor_heavy',
    slots: 1,
  }, // TUNE
  {
    id: 'ghillie',
    nameKey: 'armor.ghillie',
    blurbKey: 'armor.ghillie.blurb',
    icon: 'armor_ghillie',
    slots: 2,
  }, // TUNE
];

export const GEAR: readonly GearDef[] = [
  {
    id: 'frag',
    nameKey: 'gear.frag',
    blurbKey: 'gear.frag.blurb',
    icon: 'frag',
    kind: 'active',
    classes: ['infantry', 'heavy', 'engineer', 'demolitions'],
  },
  {
    id: 'molotov',
    nameKey: 'gear.molotov',
    blurbKey: 'gear.molotov.blurb',
    icon: 'molotov',
    kind: 'active',
    classes: ['infantry', 'heavy', 'engineer', 'demolitions'],
  },
  {
    id: 'sandbags',
    nameKey: 'gear.sandbags',
    blurbKey: 'gear.sandbags.blurb',
    icon: 'sandbags',
    kind: 'active',
    classes: ['engineer'],
  },
  {
    id: 'medkit',
    nameKey: 'gear.medkit',
    blurbKey: 'gear.medkit.blurb',
    icon: 'medkit',
    kind: 'aura',
    classes: ['support'],
  },
  {
    id: 'mineDetector',
    nameKey: 'gear.mineDetector',
    blurbKey: 'gear.mineDetector.blurb',
    icon: 'mineDetector',
    kind: 'passive',
    classes: ['engineer'],
  },
  {
    id: 'binoculars',
    nameKey: 'gear.binoculars',
    blurbKey: 'gear.binoculars.blurb',
    icon: 'binoculars',
    kind: 'passive',
    classes: ['support', 'demolitions', 'recon'],
  },
  {
    id: 'bandolier',
    nameKey: 'gear.bandolier',
    blurbKey: 'gear.bandolier.blurb',
    icon: 'bandolier',
    kind: 'passive',
    classes: ALL,
    // It has no magazine to change.
    not: ['flamethrower'],
  },
  {
    id: 'boots',
    nameKey: 'gear.boots',
    blurbKey: 'gear.boots.blurb',
    icon: 'boots',
    kind: 'passive',
    classes: ALL,
  },
];

/**
 * The rest of issue #83's catalog, for follow-ups. Not offered, not valid in a kit, no effect:
 * give an entry a definition above (and its mechanic) to make it real.
 */
export const PLANNED_EQUIPMENT: readonly {
  id: string;
  row: 'weapon' | 'sidearm' | 'gear';
  status: 'planned';
  classes: readonly ClassId[];
  /** What it's meant to be. */
  brief: string;
}[] = [
  {
    id: 'suppressedRifle',
    row: 'weapon',
    status: 'planned',
    classes: ['recon'],
    brief: 'Quieter; less damage, slower fire.',
  },
  { id: 'stickyBomb', row: 'gear', status: 'planned', classes: ALL, brief: 'Sticks to vehicles.' },
  { id: 'smokeGrenade', row: 'gear', status: 'planned', classes: ALL, brief: 'A smoke screen.' },
  { id: 'mines', row: 'gear', status: 'planned', classes: ['engineer'], brief: 'Lays mines.' },
  {
    id: 'repairKit',
    row: 'gear',
    status: 'planned',
    classes: ['engineer'],
    brief: 'Vehicle repair aura; auras should stack with diminishing returns.',
  },
  {
    id: 'entrenchingTool',
    row: 'gear',
    status: 'planned',
    classes: ['engineer'],
    brief: 'Digs in.',
  },
  {
    id: 'bayonet',
    row: 'gear',
    status: 'planned',
    classes: ALL,
    brief: 'Automatic point-blank melee.',
  },
  {
    id: 'satchelCharge',
    row: 'gear',
    status: 'planned',
    classes: ['demolitions'],
    brief: 'A big placed charge.',
  },
  { id: 'apRounds', row: 'gear', status: 'planned', classes: ALL, brief: 'Armor-piercing rounds.' },
];

// ---------- Rules ----------

const byId = <T extends { id: string }>(list: readonly T[], id: string): T | undefined =>
  list.find((x) => x.id === id);

export const classDef = (id: ClassId): ClassDef => byId(CLASSES, id)!;
export const weaponDef = (id: WeaponId): WeaponDef => byId(WEAPONS, id)!;
export const sidearmDef = (id: SidearmId): SidearmDef => byId(SIDEARMS, id)!;
/** The string key of a variant's name, whichever row it's in. */
export const variantNameKey = (id: VariantId | 'lightCannon'): StringKey =>
  id === 'lightCannon'
    ? 'rig.lightCannon'
    : (WEAPONS.find((w) => w.variant === id) ?? SIDEARMS.find((s) => s.variant === id))!.nameKey;
export const armorSlots = (id: ArmorId): number => byId(ARMORS, id)!.slots;

export function gearAllowed(g: GearDef, classId: ClassId, weapon: WeaponId): boolean {
  return g.classes.includes(classId) && !g.not?.includes(weapon);
}

/** The gear a class can choose from with this weapon, in catalog order. */
export function gearFor(classId: ClassId, weapon: WeaponId): GearDef[] {
  return GEAR.filter((g) => gearAllowed(g, classId, weapon));
}

/** The sidearms a class can choose from. */
export function sidearmsFor(classId: ClassId): SidearmDef[] {
  return SIDEARMS.filter((s) => s.classes.includes(classId));
}

/** The class as it comes. */
export function startLoadout(classId: ClassId): Loadout {
  const s = classDef(classId).start;
  return { classId, ...s, gear: [...s.gear] };
}

/**
 * The nearest legal loadout: what isn't allowed is replaced by the class's default, the sidearm
 * follows the weapon, and gear past the armor's slots is dropped from the end. Every change a
 * player makes goes through this, so nothing illegal can be saved or deployed.
 */
export function legalLoadout(l: Loadout): Loadout {
  const c = classDef(l.classId);
  const weapon = c.weapons.includes(l.weapon) ? l.weapon : c.start.weapon;
  const armor = c.armor.includes(l.armor) ? l.armor : c.start.armor;
  const sidearms = sidearmsFor(c.id);
  const allowed = gearFor(c.id, weapon).map((g) => g.id);
  const picked = [...new Set(l.gear)]
    .filter((g) => allowed.includes(g))
    .slice(0, armorSlots(armor));
  return {
    classId: c.id,
    weapon,
    sidearm: weaponDef(weapon).sidearm
      ? (sidearms.find((s) => s.id === l.sidearm) ?? sidearms[0]!).id
      : null,
    armor,
    gear: GEAR.map((g) => g.id).filter((g) => picked.includes(g)),
  };
}

/** The loadout as a role id. */
export function kitId(l: Loadout): KitId {
  const gear = GEAR.map((g) => g.id).filter((g) => l.gear.includes(g));
  return `kit:${l.classId}/${l.weapon}/${l.sidearm ?? '-'}/${l.armor}/${gear.join('+') || '-'}`;
}

// ---------- Veterans ----------

/** Who a veteran is: written behind their loadout, so that recordings and replays have it too. */
export interface VeteranTag {
  /** 1: no better than a recruit. */
  level: number;
  /** Where in `RANK_IDS` and `SURNAMES` (`soldier-names.ts`). */
  rank: number;
  name: number;
  /** Their number in the campaign's roster. */
  serial: number;
}

const TAG = /^(\d{1,2})\.(\d)\.(\d{1,3})\.(\d{1,6})$/;
const tags = new Map<string, VeteranTag | null>();

/** A veteran's role id: `kit:…@3.2.17.42`. */
export function veteranId(kit: KitId, v: VeteranTag): KitId {
  return `${recruitId(kit)}@${v.level}.${v.rank}.${v.name}.${v.serial}` as KitId;
}

/** The veteran behind a role id; null for a recruit. */
export function veteranOf(id: RoleId | undefined): VeteranTag | null {
  if (!id?.startsWith('kit:')) return null;
  const hit = tags.get(id);
  if (hit !== undefined) return hit;
  const at = id.indexOf('@');
  const m = at < 0 ? null : TAG.exec(id.slice(at + 1));
  const out = m
    ? { level: Number(m[1]), rank: Number(m[2]), name: Number(m[3]), serial: Number(m[4]) }
    : null;
  if (tags.size >= CACHE_LIMIT) tags.clear();
  tags.set(id, out);
  return out;
}

/** The same class and gear without the veteran. */
export function recruitId<T extends RoleId>(id: T): T {
  const at = id.indexOf('@');
  return at < 0 ? id : (id.slice(0, at) as T);
}

const parsed = new Map<string, Loadout | null>();
/** Ids come from saves and from other players: don't let junk fill the cache. */
const CACHE_LIMIT = 2000;

/**
 * Reads a kit id; null if it isn't one written by `kitId` from known pieces. It may still be one
 * the current rules wouldn't let you pick (a recording from before a rule change plays as it was
 * recorded): `isLegalKit` tells.
 */
export function parseKit(id: unknown): Loadout | null {
  if (typeof id !== 'string' || !id.startsWith('kit:') || id.length > 200) return null;
  const hit = parsed.get(id);
  if (hit !== undefined) return hit;
  let out: Loadout | null = null;
  if (id.includes('@')) {
    out = veteranOf(id as KitId) ? parseKit(recruitId(id as KitId)) : null;
    parsed.set(id, out);
    return out;
  }
  const [classId, weapon, sidearm, armor, gear, ...rest] = id.slice(4).split('/');
  if (rest.length === 0 && classId && weapon && sidearm && armor && gear) {
    const l = {
      classId,
      weapon,
      sidearm: sidearm === '-' ? null : sidearm,
      armor,
      gear: gear === '-' ? [] : gear.split('+'),
    } as Loadout;
    const known =
      byId(CLASSES, classId) &&
      byId(WEAPONS, weapon) &&
      byId(ARMORS, armor) &&
      (l.sidearm === null || byId(SIDEARMS, l.sidearm)) &&
      l.gear.every((g) => byId(GEAR, g));
    if (known && kitId(l) === id) out = l;
  }
  if (parsed.size >= CACHE_LIMIT) parsed.clear();
  parsed.set(id, out);
  return out;
}

/** A kit a player may deploy under the current rules. */
export function isLegalKit(id: unknown): id is KitId {
  const l = parseKit(id);
  return l !== null && kitId(legalLoadout(l)) === id;
}

// ---------- Vehicles ----------

export type VehicleWeaponId = 'mg' | 'lmg' | 'cannon' | 'lightCannon';
export type BodyId = 'light' | 'heavy';

/** A vehicle with its loadout. */
export interface Rig {
  vehicle: VehicleRoleId;
  weapon: VehicleWeaponId;
  body: BodyId;
}

export interface VehicleDef {
  id: VehicleRoleId;
  weapons: readonly VehicleWeaponId[];
  /** How it comes: exactly the plain vehicle that maps and enemies use. */
  start: { weapon: VehicleWeaponId; body: BodyId };
}

/** In the spawn picker's order. Names are the roles' (`roles.ts`). */
export const VEHICLES: readonly VehicleDef[] = [
  { id: 'truck', weapons: ['mg', 'lmg'], start: { weapon: 'mg', body: 'light' } },
  { id: 'tank', weapons: ['cannon', 'lightCannon'], start: { weapon: 'cannon', body: 'heavy' } },
  { id: 'sidecar', weapons: ['mg', 'lmg'], start: { weapon: 'mg', body: 'light' } },
];

export const VEHICLE_WEAPONS: readonly {
  id: VehicleWeaponId;
  nameKey: StringKey;
  blurbKey: StringKey;
  icon: BaseRoleId;
}[] = [
  { id: 'mg', nameKey: 'weapon.mg', blurbKey: 'rig.mg.blurb', icon: 'gunner' },
  { id: 'lmg', nameKey: 'weapon.lmg', blurbKey: 'rig.lmg.blurb', icon: 'gunner' },
  { id: 'cannon', nameKey: 'rig.cannon', blurbKey: 'rig.cannon.blurb', icon: 'tank' },
  {
    id: 'lightCannon',
    nameKey: 'rig.lightCannon',
    blurbKey: 'rig.lightCannon.blurb',
    icon: 'tank',
  },
];

export const BODIES: readonly {
  id: BodyId;
  nameKey: StringKey;
  blurbKey: StringKey;
  icon: GearIcon;
}[] = [
  { id: 'light', nameKey: 'armor.light', blurbKey: 'rig.body.light.blurb', icon: 'body_light' },
  { id: 'heavy', nameKey: 'armor.heavy', blurbKey: 'rig.body.heavy.blurb', icon: 'body_heavy' },
];

export const vehicleDef = (id: VehicleRoleId): VehicleDef => byId(VEHICLES, id)!;
export const vehicleWeaponDef = (id: VehicleWeaponId) => byId(VEHICLE_WEAPONS, id)!;

/** The vehicle as it comes. */
export function startRig(vehicle: VehicleRoleId): Rig {
  return { vehicle, ...vehicleDef(vehicle).start };
}

export function rigId(r: Rig): KitId {
  return `kit:${r.vehicle}/${r.weapon}/${r.body}`;
}

/** Every vehicle loadout there is, by id: few enough to list. */
const RIGS: ReadonlyMap<string, Rig> = new Map(
  VEHICLES.flatMap((v) =>
    v.weapons.flatMap((weapon) =>
      BODIES.map(({ id: body }): [string, Rig] => {
        const r = { vehicle: v.id, weapon, body };
        return [rigId(r), r];
      }),
    ),
  ),
);

/** Reads a vehicle loadout's id; null for anything else, a plain vehicle included. */
export function parseRig(id: unknown): Rig | null {
  if (typeof id !== 'string') return null;
  const rig = RIGS.get(id);
  if (rig || !id.includes('@')) return rig ?? null;
  return veteranOf(id as KitId) ? (RIGS.get(recruitId(id as KitId)) ?? null) : null;
}

/** The vehicle a role drives, whatever its loadout; null: on foot. */
export function vehicleOf(roleId: RoleId | undefined): VehicleRoleId | null {
  if (roleId === 'truck' || roleId === 'tank' || roleId === 'sidecar') return roleId;
  return parseRig(roleId)?.vehicle ?? null;
}

// ---------- A player's (or campaign's) loadouts: six classes and the vehicles ----------

export type LoadoutSet = Record<ClassId, Loadout> & Record<VehicleRoleId, Rig>;

export function defaultLoadouts(): LoadoutSet {
  return Object.fromEntries([
    ...CLASSES.map((c) => [c.id, startLoadout(c.id)]),
    ...VEHICLES.map((v) => [v.id, startRig(v.id)]),
  ]) as LoadoutSet;
}

/** The loadouts as kit ids, classes then vehicles (how they're stored, and the spawn picker). */
export function kitsOf(set: LoadoutSet): KitId[] {
  return [...CLASSES.map((c) => kitId(set[c.id])), ...VEHICLES.map((v) => rigId(set[v.id]))];
}

/** Reads stored kit ids: anything missing or no longer legal becomes the nearest legal choice. */
export function parseLoadouts(raw: unknown): LoadoutSet {
  const out = defaultLoadouts();
  if (!Array.isArray(raw)) return out;
  for (const id of raw) {
    const l = parseKit(id);
    if (l) out[l.classId] = legalLoadout(l);
    const r = parseRig(id);
    if (r) out[r.vehicle] = r;
  }
  return out;
}

const LEGACY_CLASS: Record<BaseRoleId, RosterKey> = {
  rifleman: 'infantry',
  smg: 'infantry',
  grenadier: 'infantry',
  molotov: 'infantry',
  gunner: 'heavy',
  flamethrower: 'heavy',
  medic: 'support',
  shield: 'support',
  engineer: 'engineer',
  shotgun: 'engineer',
  bazooka: 'demolitions',
  mortar: 'demolitions',
  sniper: 'recon',
  scout: 'recon',
  truck: 'truck',
  tank: 'tank',
  sidecar: 'sidecar',
};

/** What cooldowns and survivors of this role are counted under; old roles go to their nearest class. */
export function rosterKey(roleId: RoleId | undefined): RosterKey {
  const l = parseKit(roleId);
  return l
    ? l.classId
    : (vehicleOf(roleId) ?? LEGACY_CLASS[(roleId ?? 'rifleman') as BaseRoleId] ?? 'infantry');
}

export const ROSTER_KEYS: readonly RosterKey[] = [...ALL, 'sidecar', 'truck', 'tank'];

export function isRosterKey(k: string): k is RosterKey {
  return (ROSTER_KEYS as readonly string[]).includes(k);
}

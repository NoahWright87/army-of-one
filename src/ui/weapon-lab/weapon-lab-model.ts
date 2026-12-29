/**
 * ([D238]) The weapon lab's rules: which numbers belong to which weapon, how they're shown
 * (metres and degrees), and the JSON the owner copies and sends back. Pure; the DOM is
 * `weapon-lab-panel.ts`.
 */
import { gunStats, isGun, type GunKind } from '../../content/gun-stats';
import {
  CLASSES,
  kitId,
  rigId,
  SIDEARMS,
  startLoadout,
  startRig,
  WEAPONS,
  type GearId,
  type Loadout,
  type VariantId,
  type WeaponId,
} from '../../content/loadouts';
import { roleDef } from '../../content/roles';
import type { StringKey } from '../../content/strings';
import { DEFAULT_TUNING, withTuning, type DeepPartial, type Tuning } from '../../content/tuning';
import { UNITS_PER_METER } from '../../content/units';
import type { RoleId } from '../../contracts/mission';
import { secondsToTicks } from '../../sim/core/time';

/** Changed numbers by path into `Tuning`: `{ 'rifle.damage': 30 }`. */
export type StatChanges = Record<string, number>;

export interface LabItem {
  id: string;
  nameKey: StringKey;
  /** What you become to try it: no other gear, so nothing else changes its numbers. */
  roleId: RoleId;
  /** Starts with the sidearm in hand. */
  sidearm?: true;
  gun?: GunKind;
  /** One of the player's own guns; everything else enemies use too. */
  variant?: VariantId;
  /** It never reloads. */
  belt?: true;
  /** Every number of it, as paths into `Tuning`. */
  paths: readonly string[];
}

type Tree = Record<string, unknown>;

export function readPath(t: Tuning, path: string): number | undefined {
  let v: unknown = t;
  for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Tree)[k] : undefined;
  return typeof v === 'number' ? v : undefined;
}

/** Not a weapon's feel: the old Grenadier's cooldowns, the AI's own rule, the camera. */
const NOT_SHOWN = new Set([
  'grenade.cooldownSeconds',
  'molotov.cooldownSeconds',
  'flame.aiRangeShare',
  'sniper.lookAheadMultiplier',
]);

/** The numbers under `path` (itself, if it is one). */
function leaves(path: string): string[] {
  let v: unknown = DEFAULT_TUNING;
  for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Tree)[k] : undefined;
  if (typeof v === 'number') return NOT_SHOWN.has(path) ? [] : [path];
  if (!v || typeof v !== 'object') return [];
  return Object.keys(v).flatMap((k) => leaves(`${path}.${k}`));
}

const lastKey = (path: string): string => path.slice(path.lastIndexOf('.') + 1);

/** A gun's numbers; for a variant, its own ones and what it still takes from the basic gun. */
function gunPaths(gun: GunKind, variant?: VariantId): string[] {
  const own = variant ? leaves(`loadout.variants.${variant}`) : [];
  const replaced = new Set(own.map(lastKey));
  return [
    ...own,
    ...leaves(gun).filter((p) => !variant || !replaced.has(lastKey(p)) || p.split('.').length > 2),
    ...(variant ? [] : leaves(`magazine.guns.${gun}`)),
    ...leaves(`armor.pierce.${variant ?? gun}`),
    ...leaves(`bullets.speed.${gun}`),
    ...leaves(`bullets.drag.${gun}`),
    ...leaves(`senses.sounds.${gun}`),
  ];
}

const OTHER_WEAPONS: Partial<Record<WeaponId, readonly string[]>> = {
  flamethrower: ['flame', 'armor.pierce.fire', 'senses.sounds.flame'],
  shield: ['armor.roles.shield'],
  bazooka: ['rocket', 'armor.pierce.rocket', 'fire.blast.rocket', 'senses.sounds.rocket'],
  mortar: ['mortar', 'fire.blast.mortar'],
};

function kit(over: Partial<Loadout> & { weapon: WeaponId }): RoleId {
  const c = CLASSES.find((d) => d.weapons.includes(over.weapon))!;
  return kitId({ ...startLoadout(c.id), armor: 'medium', gear: [], ...over });
}

const thrown = (id: GearId & ('frag' | 'molotov'), nameKey: StringKey, own: string[]): LabItem => ({
  id,
  nameKey,
  roleId: kit({ weapon: 'rifle', gear: [id] }),
  paths: [`loadout.gear.${id}`, ...own].flatMap(leaves),
});

export const LAB_ITEMS: readonly LabItem[] = [
  ...WEAPONS.map((w): LabItem => {
    const gun = roleDef(w.role).weapon;
    const speed = leaves(`loadout.weaponSpeed.${w.id}`);
    const base = {
      id: w.id,
      nameKey: w.nameKey,
      roleId: kit({ weapon: w.id, sidearm: w.sidearm ? 'pistol' : null }),
    };
    const other = OTHER_WEAPONS[w.id];
    if (other) return { ...base, paths: [...other.flatMap(leaves), ...speed] };
    if (!isGun(gun)) throw new Error(`The weapon lab doesn't know ${w.id}`);
    return {
      ...base,
      gun,
      ...(w.variant ? { variant: w.variant } : {}),
      paths: [
        ...gunPaths(gun, w.variant),
        ...(w.id === 'smg' ? ['magazine.drumRounds'] : []),
        ...speed,
      ],
    };
  }),
  ...SIDEARMS.map((s): LabItem => ({
    id: s.id,
    nameKey: s.nameKey,
    roleId: kit({ weapon: 'sniper', sidearm: s.id }),
    sidearm: true,
    gun: 'pistol',
    ...(s.variant ? { variant: s.variant } : {}),
    paths: gunPaths('pistol', s.variant),
  })),
  thrown('frag', 'gear.frag', [
    'grenade',
    'armor.pierce.grenade',
    'armor.pierce.fragment',
    'fire.blast.grenade',
  ]),
  thrown('molotov', 'gear.molotov', ['molotov']),
  {
    id: 'tankGun',
    nameKey: 'lab.tankGun',
    roleId: 'tank',
    paths: ['shell', 'armor.pierce.shell', 'fire.blast.shell', 'senses.sounds.shell'].flatMap(
      leaves,
    ),
  },
  // ([D239]) The vehicles' other weapons. They share the basic ones' pierce, sound and bullets.
  {
    id: 'lightCannon',
    nameKey: 'lab.lightCannon',
    roleId: rigId({ ...startRig('tank'), weapon: 'lightCannon' }),
    paths: [
      'loadout.vehicles.lightCannon',
      'armor.pierce.shell',
      'fire.blast.shell',
      'senses.sounds.shell',
    ].flatMap(leaves),
  },
  {
    id: 'vehicleLmg',
    nameKey: 'lab.vehicleLmg',
    roleId: rigId({ ...startRig('truck'), weapon: 'lmg' }),
    gun: 'mg',
    belt: true,
    paths: [
      'loadout.vehicles.lmg',
      'armor.pierce.mg',
      'bullets.speed.mg',
      'bullets.drag.mg',
      'senses.sounds.mg',
    ].flatMap(leaves),
  },
];

const users = new Map<string, LabItem[]>();
for (const item of LAB_ITEMS) {
  for (const p of item.paths) users.set(p, [...(users.get(p) ?? []), item]);
}
export const LAB_PATHS: ReadonlySet<string> = new Set(users.keys());

/** The item's own numbers, those other weapons use too, and which weapons those are. */
export function splitPaths(item: LabItem): { own: string[]; shared: string[]; others: LabItem[] } {
  const isShared = (p: string) => users.get(p)!.length > 1;
  const shared = item.paths.filter(isShared);
  const others = new Set(shared.flatMap((p) => users.get(p)!));
  others.delete(item);
  return { own: item.paths.filter((p) => !isShared(p)), shared, others: [...others] };
}

// ---------- Units ----------

export type LabUnit = 'm' | 'm/s' | '°' | '°/s' | 's' | '';

const METERS = new Set([
  'range',
  'minRange',
  'maxRange',
  'blastRadius',
  'fragmentRange',
  'centerRadius',
  'globFrom',
  'globTo',
  'braceReach',
]);
const RADIANS = new Set([
  'baseSpread',
  'movingSpread',
  'kick',
  'maxRecoil',
  'pelletSpread',
  'movingTargetAimError',
  'soldierAimError',
  'halfAngle',
  'spread',
]);
const WHOLE = new Set(['pellets', 'fragments', 'globs', 'rounds', 'drumRounds', 'bits']);
const SPEEDS = new Set(['speed', 'throwSpeed', 'shellSpeed']);

export function unitOf(path: string): LabUnit {
  const k = lastKey(path);
  if (path.startsWith('loadout.weaponSpeed.')) return '';
  if (path.startsWith('bullets.speed.') || SPEEDS.has(k)) return 'm/s';
  if (k === 'recoveryPerSecond') return '°/s';
  if (RADIANS.has(k)) return '°';
  if (METERS.has(k) || k === 'audibleMeters') return 'm';
  if (k.endsWith('Seconds')) return 's';
  return '';
}

/** What one shown unit is in the tuning's own units. */
function scaleOf(path: string): number {
  if (lastKey(path) === 'audibleMeters') return 1;
  const u = unitOf(path);
  if (u === 'm' || u === 'm/s') return UNITS_PER_METER;
  return u === '°' || u === '°/s' ? Math.PI / 180 : 1;
}

/** Which `lab.stat.…` name a number goes by. */
export function statKey(path: string): string {
  const k = lastKey(path);
  if (path.startsWith('armor.pierce.')) return k === 'fragment' ? 'pierceFragment' : 'pierce';
  if (path.startsWith('armor.roles.')) return `block.${k}`;
  if (path.startsWith('loadout.weaponSpeed.')) return 'walkSpeed';
  if (path.startsWith('bullets.')) return path.startsWith('bullets.speed.') ? 'speed' : 'drag';
  if (path.startsWith('senses.sounds.') && k === 'heat') return 'soundHeat';
  if (path.startsWith('fire.blast.')) return `blast.${k}`;
  if (path.includes('.deadCenter.')) return `center.${k}`;
  if (path.includes('.mounted.')) return `mounted.${k}`;
  return k;
}

const round = (v: number, digits: number): number => Number(v.toFixed(digits));

/** The number as the panel shows it. */
export const toShown = (path: string, v: number): number => round(v / scaleOf(path), 3);

/** A number typed in the panel, as the tuning wants it; null: not a usable number. */
export function fromShown(path: string, shown: number): number | null {
  if (!Number.isFinite(shown)) return null;
  // Typing the default back in is the default, not its rounded twin.
  const def = readPath(DEFAULT_TUNING, path)!;
  if (shown === toShown(path, def)) return def;
  return usable(path, round(shown * scaleOf(path), 5));
}

/** Within what the game can take: no negatives, whole pellets, at least one round. */
function usable(path: string, v: number): number | null {
  if (!Number.isFinite(v) || v < 0 || v > 1e5) return null;
  const k = lastKey(path);
  const whole = WHOLE.has(k) ? Math.round(v) : v;
  const atLeastOne =
    k === 'rounds' || k === 'drumRounds' || k === 'range' || k === 'maxRange' || k === 'pellets';
  if (atLeastOne || unitOf(path) === 'm/s') return Math.max(1, whole);
  return whole;
}

/** The arrows' step: about a twentieth of the number, 1-2-5 style. */
export function stepOf(path: string): number {
  if (WHOLE.has(lastKey(path))) return 1;
  const v = toShown(path, readPath(DEFAULT_TUNING, path)!) || 1;
  const raw = v / 20;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const m = raw / mag;
  return Math.max(0.001, round((m >= 5 ? 5 : m >= 2 ? 2 : 1) * mag, 3));
}

// ---------- Changes ----------

/** `{ 'a.b': 1 }` as `{ a: { b: 1 } }`, for `withTuning`. */
export function nested(changes: StatChanges): DeepPartial<Tuning> {
  const out: Tree = {};
  for (const [path, v] of Object.entries(changes)) {
    const keys = path.split('.');
    let node = out;
    for (const k of keys.slice(0, -1)) node = (node[k] ??= {}) as Tree;
    node[keys[keys.length - 1]!] = v;
  }
  return out as DeepPartial<Tuning>;
}

export const withStats = (t: Tuning, changes: StatChanges): Tuning =>
  Object.keys(changes).length ? withTuning(t, nested(changes)) : t;

/** Keeps the entries that are weapon numbers the game can take. */
export function cleanChanges(raw: unknown): StatChanges {
  const out: StatChanges = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [path, v] of Object.entries(raw)) {
    if (!LAB_PATHS.has(path) || typeof v !== 'number') continue;
    const ok = usable(path, v);
    if (ok !== null) out[path] = ok;
  }
  return out;
}

/** Every weapon number in `t` that isn't the official one (however it was changed). */
export function changedStats(t: Tuning): StatChanges {
  const out: StatChanges = {};
  for (const p of LAB_PATHS) {
    const v = readPath(t, p);
    if (v !== undefined && v !== readPath(DEFAULT_TUNING, p)) out[p] = v;
  }
  return out;
}

export const EXPORT_KIND = 'army-of-one weapon stats';

/** What gets copied: every change with the official number it replaces, in the tuning's units. */
export function exportStats(changes: StatChanges, build: string): string {
  return JSON.stringify(
    {
      kind: EXPORT_KIND,
      version: 1,
      build,
      units: `src/content/tuning.ts (${UNITS_PER_METER} units = 1 m, angles in radians)`,
      changes: Object.fromEntries(
        Object.entries(changes).map(([p, now]) => [p, { was: readPath(DEFAULT_TUNING, p), now }]),
      ),
    },
    null,
    2,
  );
}

/** Reads `exportStats` text back. `skipped`: entries this build doesn't know or can't take. */
export function importStats(text: string): { changes: StatChanges; skipped: number } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const o = raw as { kind?: unknown; changes?: unknown } | null;
  if (!o || o.kind !== EXPORT_KIND || !o.changes || typeof o.changes !== 'object') return null;
  const entries = Object.entries(o.changes as Record<string, { now?: unknown } | null>);
  const changes = cleanChanges(Object.fromEntries(entries.map(([p, e]) => [p, e?.now])));
  return { changes, skipped: entries.length - Object.keys(changes).length };
}

// ---------- What the numbers add up to ----------

export interface GunSummary {
  shotsToKill: number;
  secondsToKill: number;
  shotsPerSecond: number;
  damagePerSecond: number;
  /** Including reloads. */
  sustained: number;
}

/** A gun against an unarmored soldier up close, every shot hitting. */
export function gunSummary(t: Tuning, item: LabItem): GunSummary | null {
  if (!item.gun) return null;
  const g = gunStats(t, item.gun, item.roleId);
  const mag = item.belt
    ? { rounds: Infinity, reloadSeconds: 0 }
    : item.variant
      ? t.loadout.variants[item.variant]
      : t.magazine.guns[item.gun];
  const perShot = g.damage * (item.gun === 'shotgun' ? t.shotgun.pellets : 1);
  if (perShot <= 0) return null;
  const gap = Math.max(1, secondsToTicks(g.cooldownSeconds)) / 60;
  const shotsToKill = Math.ceil(t.soldier.maxHp / perShot);
  const reloads = Math.floor((shotsToKill - 1) / mag.rounds);
  const cycle = item.belt ? 0 : (mag.rounds - 1) * gap + Math.max(gap, mag.reloadSeconds);
  return {
    shotsToKill,
    secondsToKill: (shotsToKill - 1 - reloads) * gap + reloads * Math.max(gap, mag.reloadSeconds),
    shotsPerSecond: 1 / gap,
    damagePerSecond: perShot / gap,
    sustained: item.belt ? perShot / gap : (mag.rounds * perShot) / cycle,
  };
}

/** Adds up what you did to the targets; starts over after a pause. */
export class DamageMeter {
  static readonly PAUSE_TICKS = 120; // TUNE
  damage = 0;
  hits = 0;
  private first = 0;
  private last = -Infinity;

  hit(amount: number, tick: number): void {
    if (tick - this.last > DamageMeter.PAUSE_TICKS) {
      this.damage = this.hits = 0;
      this.first = tick;
    }
    this.damage += amount;
    this.hits += 1;
    this.last = tick;
  }

  clear(): void {
    this.damage = this.hits = 0;
    this.last = -Infinity;
  }

  get seconds(): number {
    return this.hits ? (this.last - this.first) / 60 : 0;
  }
}

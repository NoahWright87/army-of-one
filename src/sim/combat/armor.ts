/**
 * (PHASE12-b) One armor rule for everything that takes damage ([D70]):
 *
 *   damage taken = hit × (1 − max(0, armor from that direction − the weapon's pierce))
 *
 * Armor is a share (0..1) and can differ by direction: front / side / rear, relative to the
 * target's facing (a Shield's 135° front, a tank's weaker rear). Pierce is a share per damage
 * kind (a sniper 5 %, a rocket 50 %, being run over 100 %). No other special cases.
 *
 * Open for later: bullets through walls would be a wall's armor plus a pierce, through this same
 * function (the walls themselves can stay unbreakable).
 */
import { parseKit, parseRig } from '../../content/loadouts';
import { baseRole } from '../../content/roles';
import type { Tuning } from '../../content/tuning';
import type { RoleId } from '../../contracts/mission';
import type { Vec2 } from '../core/vec';

export interface ArmorProfile {
  front: number;
  side: number;
  rear: number;
  /** Width of the front arc, degrees, centred on the facing. */
  frontArc: number;
  /** Width of the rear arc, degrees, centred opposite the facing. */
  rearArc: number;
}

export const NO_ARMOR: ArmorProfile = { front: 0, side: 0, rear: 0, frontArc: 0, rearArc: 0 };

/** The same armor all round. */
export function uniformArmor(a: number): ArmorProfile {
  return { front: a, side: a, rear: a, frontArc: 360, rearArc: 0 };
}

/** A unit's armor, by role (`tuning.armor.roles`). */
export function roleArmor(tuning: Tuning, roleId: RoleId | undefined): ArmorProfile {
  const kit = parseKit(roleId);
  if (!kit) {
    const base = tuning.armor.roles[baseRole(roleId)] ?? NO_ARMOR;
    const rig = parseRig(roleId);
    const more = rig && tuning.loadout.vehicles.bodies[rig.vehicle][rig.body].armor;
    if (!more) return base;
    const side = (a: number) => Math.max(0, Math.min(1, a + more));
    return { ...base, front: side(base.front), side: side(base.side), rear: side(base.rear) };
  }
  // (PHASE27, [D229]) What the class and its body armor stop, behind the shield if it has one.
  const l = tuning.loadout;
  const body = layered(l.classes[kit.classId].armor, l.armor[kit.armor].armor);
  if (kit.weapon !== 'shield') return uniformArmor(body);
  const s = tuning.armor.roles.shield;
  return {
    ...s,
    front: layered(s.front, body),
    side: layered(s.side, body),
    rear: layered(s.rear, body),
  };
}

/** Two layers of armor: the second stops its share of what the first lets through. */
function layered(a: number, b: number): number {
  return 1 - (1 - a) * (1 - b);
}

/** A damage kind's pierce (`tuning.armor.pierce`, default 0). */
export function pierceOf(tuning: Tuning, kind: string): number {
  return tuning.armor.pierce[kind] ?? 0;
}

/**
 * The armor facing a hit from `from` on a target at `at` facing `facing`. No source (contact,
 * a collapsing bridge): the side armor.
 */
export function armorFrom(profile: ArmorProfile, at: Vec2, facing: number, from?: Vec2): number {
  if (!from) return profile.side;
  const dx = from.x - at.x;
  const dy = from.y - at.y;
  if (dx === 0 && dy === 0) return profile.side;
  const diff = Math.abs(
    Math.atan2(Math.sin(Math.atan2(dy, dx) - facing), Math.cos(Math.atan2(dy, dx) - facing)),
  );
  const deg = (diff * 180) / Math.PI;
  if (deg <= profile.frontArc / 2) return profile.front;
  if (deg >= 180 - profile.rearArc / 2) return profile.rear;
  return profile.side;
}

/** The share of a hit that gets through `armor` for a weapon with `pierce`. */
export function throughArmor(armor: number, pierce: number): number {
  return 1 - Math.max(0, Math.min(1, armor - pierce));
}

/**
 * Roughly how much of a hit from a weapon of `kind` gets through a unit of `roleId` (its side
 * armor). For target choice: the AI and auto-aim prefer targets they can actually hurt.
 */
export function damageShare(tuning: Tuning, kind: string, roleId: RoleId | undefined): number {
  return throughArmor(roleArmor(tuning, roleId).side, pierceOf(tuning, kind));
}

/** Below this share a target is "not worth shooting" while a better one is in view. */
export const WORTH_SHOOTING = 0.2;

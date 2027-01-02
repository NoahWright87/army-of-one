/**
 * Veterans: everyone alive when a campaign battle is won joins its roster, with the gear they had.
 * What they did in the battle as it finally went is their experience. One who is sent again and is
 * dead at the win is gone. Pure.
 */
import { parseKit, parseRig, recruitId, veteranId, veteranOf } from '../content/loadouts';
import { RANK_IDS, recruitIdentity } from '../content/soldier-names';
import type { Tuning } from '../content/tuning';
import type { KitId, MissionState, SoldierId } from '../contracts/mission';
import type { Tick } from '../sim/core/time';
import type { TapeFrame } from '../sim/tape/tape';

export interface Veteran {
  serial: number;
  /** Class and gear, without a tag. */
  kit: KitId;
  /** Places in `SURNAMES` and `RANK_IDS`; the rank is the one they started with. */
  name: number;
  rank: number;
  xp: number;
}

export interface Roster {
  /** The next serial. Never used twice: a battle left halfway may still have the old one in it. */
  next: number;
  soldiers: Veteran[];
}

export const EMPTY_ROSTER: Roster = { next: 1, soldiers: [] };

type VeteranTuning = Tuning['veterans'];

/** The level for this much experience, and how far along the next one is (0–1; 1 at the top). */
export function levelAt(xp: number, t: VeteranTuning): { level: number; share: number } {
  const done = t.levels.filter((need) => xp >= need).length;
  const from = done === 0 ? 0 : t.levels[done - 1]!;
  const to = t.levels[done];
  return { level: done + 1, share: to === undefined ? 1 : (xp - from) / (to - from) };
}

/** The role id to send a veteran as. */
export function veteranRole(v: Veteran, t: VeteranTuning): KitId {
  const { level } = levelAt(v.xp, t);
  const rank = Math.min(RANK_IDS.length - 1, v.rank + Math.floor((level - 1) / t.levelsPerRank));
  return veteranId(v.kit, { level, rank, name: v.name, serial: v.serial });
}

/** Experience each of our soldiers earned up to the win. */
export function battleXp(
  frames: readonly TapeFrame[],
  ours: ReadonlySet<SoldierId>,
  win: Tick,
  t: VeteranTuning,
): Map<SoldierId, number> {
  const out = new Map<SoldierId, number>();
  const add = (id: SoldierId, n: number) => out.set(id, (out.get(id) ?? 0) + n);
  for (const { tick, view } of frames) {
    if (tick > win) break;
    for (const e of view.events) {
      // Only what one side did to the other: your own grenade teaches you nothing.
      if (e.kind !== 'damaged' || !e.by || ours.has(e.by) === ours.has(e.target)) continue;
      if (ours.has(e.by)) add(e.by, e.amount * t.perDamage);
      else add(e.target, (e.amount + (e.stopped ?? 0)) * t.perDamageTaken);
    }
  }
  return out;
}

/** How the battle went for one soldier, for the level-up screen. */
export interface ServiceRow {
  /** Who they were in the battle, and are now (the same for the fallen). */
  before: KitId;
  after: KitId;
  xpBefore: number;
  xpAfter: number;
  fallen: boolean;
}

/**
 * The roster after a won battle, and a row for everyone who fought: most experience earned first,
 * the fallen last. Null if it isn't won.
 */
export function afterBattle(
  roster: Roster,
  mission: MissionState,
  frames: readonly TapeFrame[],
  t: VeteranTuning,
): { roster: Roster; rows: ServiceRow[] } | null {
  const win = mission.completed?.tick;
  if (win === undefined) return null;
  const xp = battleXp(frames, new Set(mission.soldiers.map((s) => s.id)), win, t);
  const lanes = new Map(mission.lanes.map((l) => [l.soldierId, l]));
  const soldiers = new Map(roster.soldiers.map((v) => [v.serial, v]));
  let next = roster.next;
  const rows: ServiceRow[] = [];
  for (const s of mission.soldiers) {
    const end = lanes.get(s.id)?.end;
    if (end?.kind === 'neverSpawned' || s.spawnTick > win) continue;
    // Only missions with loadouts have a campaign.
    if (!s.roleId || (!parseKit(s.roleId) && !parseRig(s.roleId))) continue;
    const kit = recruitId(s.roleId as KitId);
    const tag = veteranOf(s.roleId);
    // Gone from the roster meanwhile: died in another battle that was left halfway.
    const known = tag && soldiers.get(tag.serial);
    if (tag && !known) continue;
    const was: Veteran = known || {
      serial: next,
      kit,
      ...recruitIdentity(s.id, kit, mission.missionId),
      xp: 0,
    };
    const fallen = end?.kind === 'death' && end.tick <= win;
    const now = fallen ? was : { ...was, xp: Math.round(was.xp + (xp.get(s.id) ?? 0)) };
    if (fallen) soldiers.delete(was.serial);
    else {
      soldiers.set(was.serial, now);
      if (!tag) next++;
    }
    rows.push({
      before: veteranRole(was, t),
      after: veteranRole(now, t),
      xpBefore: was.xp,
      xpAfter: now.xp,
      fallen,
    });
  }
  const earned = (r: ServiceRow) => r.xpAfter - r.xpBefore;
  rows.sort(
    (a, b) =>
      Number(a.fallen) - Number(b.fallen) || earned(b) - earned(a) || b.xpBefore - a.xpBefore,
  );
  return { roster: { next, soldiers: [...soldiers.values()] }, rows };
}

/** Reads a saved roster; anyone unreadable is left out. */
export function parseRoster(raw: unknown): Roster {
  const o = raw as Partial<Roster> | null | undefined;
  if (!o || typeof o !== 'object' || !Array.isArray(o.soldiers)) return EMPTY_ROSTER;
  const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  const soldiers = (o.soldiers as Partial<Veteran>[]).filter(
    (v): v is Veteran =>
      !!v &&
      (!!parseKit(v.kit) || !!parseRig(v.kit)) &&
      [v.serial, v.name, v.rank, v.xp].every(whole),
  );
  const last = Math.max(0, ...soldiers.map((v) => v.serial));
  return { next: Math.max(last + 1, whole(o.next) ? o.next : 1), soldiers };
}

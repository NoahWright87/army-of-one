/**
 * Pure respawn-screen logic: rows, span/end styling, captions, labels, option selection and
 * keyboard cycling, the scrubber's dimmed range. The DOM layer (respawn-screen.ts) only renders
 * what these functions return. No DOM, no sim knowledge beyond the shared contracts.
 */
import { veteranOf } from '../../content/loadouts';
import { identityVars, soldierIdentity } from '../../content/soldier-names';
import { freeRole } from '../../content/roles';
import { str, strDynamic, type StringKey } from '../../content/strings';
import type {
  CaptureChange,
  CaptureTruth,
  LaneChange,
  LaneEnd,
  LaneSpan,
  LaneSpanKind,
  LaneTruth,
  MarkerKind,
  SoldierId,
  SoldierRecord,
  SpawnOption,
  TimelineMarker,
  RoleId,
} from '../../contracts/mission';
import { compareIds } from '../../sim/core/ids';
import { formatBattleTime, TICKS_PER_SECOND, type Tick } from '../../sim/core/time';
import type { MapDef } from '../../sim/world/map';
import { arrivalOf, canArriveAs } from '../../sim/world/arrivals';
import type { RoleStatus } from '../../timeline/cooldowns';
import type { RevealOptions } from '../../timeline/reveal';
import type { Tuning } from '../../content/tuning';
import type { Tape } from '../../sim/tape/tape';
import { MIN_DOMAIN_TICKS, type TimeDomain } from './time-scale';

/** Everything the screen renders. The game flow builds this from MissionState + the latest fold. */
export interface RespawnProps {
  map: MapDef;
  /** Every recorded soldier (for ordinals and spawn points). */
  soldiers: readonly SoldierRecord[];
  lanes: readonly LaneTruth[];
  options: readonly SpawnOption[];
  /** Lanes whose endpoint changed in the latest fold (pulsed + captioned). */
  changes?: readonly LaneChange[];
  /** Attempts played so far (MissionState.attemptCount). The header shows the next one. */
  attemptsPlayed: number;
  /** Last simulated tick of the latest attempt, or null before the first attempt. */
  reachedTick: Tick | null;
  objectiveComplete?: boolean;
  /**
   * Scrubber position: history is confirmed up to this tick; null/undefined = no
   * background resolve running (everything shown is current truth).
   */
  resolvedUntil?: Tick | null;
  /** Capture truth: forward points and when they became ours. */
  captures?: readonly CaptureTruth[];
  /** Points whose capture changed in the latest fold ("Point lost" etc.). */
  captureChanges?: readonly CaptureChange[];
  /** Revealed-map options (`revealOptions(tuning)`); default: from DEFAULT_TUNING. */
  reveal?: RevealOptions;
  /**
   * Role picker: the role the next new soldier deploys as, and where a pick goes.
   * Without `onRole` there's no picker (dev fixtures).
   */
  roleId?: RoleId;
  /** Roles open in this mission; absent = all. Others show locked. */
  roles?: readonly RoleId[];
  /** Veterans you can still send, best first, as role ids. */
  veterans?: readonly RoleId[];
  onRole?: (roleId: RoleId) => void;
  /**
   * The option selected when the screen opens: the quick-redeploy choice (last spawn point's
   * next slot), so DEPLOY is one tap back into the action. Absent: the first option.
   */
  preferred?: SpawnOption | null;
  /** How a class stands at an option; absent: no cooldowns shown (dev fixtures). */
  statusOf?: (o: Extract<SpawnOption, { kind: 'new' }>, roleId: RoleId) => RoleStatus;
  /** (POC in-world respawn) The mission's tuning, to replay the battle behind the picker. */
  tuning?: Tuning;
  /** The battle tape: the respawn view plays it. */
  tape?: Tape;
}

/** A progressive truth update (from the scrubber, or a fresh fold). */
export interface RespawnUpdate {
  lanes?: readonly LaneTruth[];
  changes?: readonly LaneChange[];
  options?: readonly SpawnOption[];
  resolvedUntil?: Tick | null;
  reachedTick?: Tick | null;
  attemptsPlayed?: number;
  objectiveComplete?: boolean;
  soldiers?: readonly SoldierRecord[];
  captures?: readonly CaptureTruth[];
  captureChanges?: readonly CaptureChange[];
}

// ---------- Rows ----------

export interface LaneRow {
  soldierId: SoldierId;
  ordinal: number;
  label: string;
  /** The soldier's role (an icon replaces the name). */
  roleId: RoleId;
  spawnName: string;
  lane: LaneTruth;
  neverSpawned: boolean;
}

/** One row per lane, ordered by ordinal (falls back to id order for unknown soldiers). */
export function laneRows(
  lanes: readonly LaneTruth[],
  soldiers: readonly SoldierRecord[],
  map: MapDef,
): LaneRow[] {
  const byId = new Map(soldiers.map((s) => [s.id, s]));
  return lanes
    .map((lane) => {
      const s = byId.get(lane.soldierId);
      const ordinal = s?.ordinal ?? ordinalFromId(lane.soldierId);
      return {
        soldierId: lane.soldierId,
        ordinal,
        label: soldierLabel(s, ordinal),
        roleId: s?.roleId ?? 'rifleman',
        spawnName: s ? spawnPointName(map, s.spawnPointId) : '',
        lane,
        neverSpawned: lane.end.kind === 'neverSpawned',
      };
    })
    .sort((a, b) => a.ordinal - b.ordinal || compareIds(a.soldierId, b.soldierId));
}

/** "Soldier 3", or a veteran's rank and name. */
export function soldierLabel(s: Pick<SoldierRecord, 'roleId'> | undefined, n: number): string {
  return veteranName(s?.roleId) ?? str('hud.soldier', { n });
}

/** "Sgt. Ramirez"; null for a recruit. */
export function veteranName(roleId: RoleId | undefined): string | null {
  return roleId && veteranOf(roleId) ? identityVars(soldierIdentity('', roleId)).full! : null;
}

export function ordinalFromId(id: SoldierId): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}

/** Display name of a capture point. */
export function capturePointName(map: MapDef, pointId: string): string {
  const c = (map.capturePoints ?? []).find((p) => p.id === pointId);
  return strDynamic(c ? c.nameKey : pointId);
}

/** The capture point a spawn point belongs to (forward spawns only). */
export function captureOfSpawn(map: MapDef, spawnPointId: string): string | null {
  const p = map.spawnPoints.find((sp) => sp.id === spawnPointId);
  return p?.kind === 'capture' ? (p.capturePointId ?? null) : null;
}

/** Capture flags drawn on the time axis: every point held as ours, with its tick. */
export function captureFlags(
  p: Pick<RespawnProps, 'map' | 'captures' | 'resolvedUntil'>,
): { pointId: string; tick: Tick; label: string; unconfirmed: boolean }[] {
  return (p.captures ?? [])
    .filter((c) => c.stage === 'ours')
    .map((c) => ({
      pointId: c.pointId,
      tick: c.tick,
      label: str('respawn.capture.tip', {
        point: capturePointName(p.map, c.pointId),
        time: formatBattleTime(c.tick),
      }),
      unconfirmed: isUnconfirmed(c.tick, p.resolvedUntil),
    }));
}

export function spawnPointName(map: MapDef, spawnPointId: string): string {
  const p = map.spawnPoints.find((sp) => sp.id === spawnPointId);
  return strDynamic(p ? p.nameKey : `spawn.fixture.${spawnPointId}`);
}

// ---------- Styling ----------

/** CSS class per span kind (see the stylesheet in respawn-screen.ts). */
export function spanClass(kind: LaneSpanKind): string {
  switch (kind) {
    case 'alive':
      return 'sp-alive'; // solid
    case 'lost':
      return 'sp-lost'; // dashed + grey: "you made it worse" / no longer happens
    case 'frozen':
      return 'sp-frozen'; // dashed, interruption colour
    case 'unresolved':
      return 'sp-unresolved'; // hatched + shimmer
  }
}

/**
 * Spans as drawn: adjacent spans of the same kind are joined even when different attempts
 * established them (the attempt doesn't matter to the player; a seam would look like an event).
 */
export function displaySpans(
  spans: readonly LaneSpan[],
): { from: Tick; to: Tick; kind: LaneSpanKind }[] {
  const out: { from: Tick; to: Tick; kind: LaneSpanKind }[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && last.kind === s.kind && last.to + 1 === s.from) last.to = s.to;
    else out.push({ from: s.from, to: s.to, kind: s.kind });
  }
  return out;
}

export type EndGlyph = 'X' | 'O' | '!' | '✓';

export interface EndStyle {
  glyph: EndGlyph | null;
  cls: string;
  tick: Tick | null;
  /** Only O endpoints can be clicked/tapped to select a resume. */
  selectable: boolean;
}

export function endStyle(end: LaneEnd): EndStyle {
  switch (end.kind) {
    case 'death':
      return { glyph: 'X', cls: 'end-x', tick: end.tick, selectable: false };
    case 'open':
      return { glyph: 'O', cls: 'end-o', tick: end.tick, selectable: true };
    case 'interrupted':
      return { glyph: '!', cls: 'end-bang', tick: end.tick, selectable: false };
    case 'complete':
      return { glyph: '✓', cls: 'end-check', tick: end.tick, selectable: false };
    case 'neverSpawned':
    case 'unresolved':
      return { glyph: null, cls: '', tick: null, selectable: false };
  }
}

export function endTooltip(end: LaneEnd, ordinal: number): string {
  const n = ordinal;
  switch (end.kind) {
    case 'death':
      return str('respawn.end.death', { n, time: formatBattleTime(end.tick) });
    case 'open':
      return end.hp === undefined
        ? str('respawn.end.open', { n, time: formatBattleTime(end.tick) })
        : str('respawn.end.openHp', {
            n,
            time: formatBattleTime(end.tick),
            hp: Math.round(end.hp * 100),
          });
    case 'interrupted':
      return str('respawn.end.interrupted', { n, time: formatBattleTime(end.tick) });
    case 'complete':
      return str('respawn.end.complete', { n, time: formatBattleTime(end.tick) });
    case 'neverSpawned':
      return str('respawn.end.neverSpawned', { n });
    case 'unresolved':
      return str('respawn.end.unresolved', { n });
  }
}

/** Markers drawn as subtle dots along the lane. End-type markers are covered by the glyph. */
const EVENT_MARKERS: ReadonlySet<MarkerKind> = new Set<MarkerKind>([
  'kill',
  'hazardDestroyed',
  'interact',
  'damaged',
  'capture',
  'objective',
]);

export function isEventMarker(m: TimelineMarker): boolean {
  return EVENT_MARKERS.has(m.kind);
}

export function markerTooltip(m: TimelineMarker, ordinal: number): string {
  const what = strDynamic(m.stringKey === '' ? `marker.${m.kind}` : m.stringKey);
  return str('marker.tip', { what, n: ordinal, time: formatBattleTime(m.tick) });
}

/**
 * Sub-ranges of `next` whose kind differs from what `prev` showed at the same ticks (or that
 * `prev` didn't cover). These get a one-shot "history changed" animation.
 */
export function changedRanges(
  prev: readonly LaneSpan[] | undefined,
  next: readonly LaneSpan[],
): { from: Tick; to: Tick; kind: LaneSpanKind }[] {
  if (!prev) return [];
  const out: { from: Tick; to: Tick; kind: LaneSpanKind }[] = [];
  for (const s of next) {
    let t = s.from;
    while (t <= s.to) {
      const p = prev.find((x) => x.from <= t && x.to >= t);
      const segEnd = p ? Math.min(s.to, p.to) : nextStart(prev, t, s.to);
      if (!p || p.kind !== s.kind) push(out, { from: t, to: segEnd, kind: s.kind });
      t = segEnd + 1;
    }
  }
  return out;
}

function nextStart(spans: readonly LaneSpan[], t: Tick, limit: Tick): Tick {
  let end = limit;
  for (const s of spans) if (s.from > t && s.from - 1 < end) end = s.from - 1;
  return end;
}

function push(out: { from: Tick; to: Tick; kind: LaneSpanKind }[], r: (typeof out)[number]) {
  const last = out[out.length - 1];
  if (last && last.kind === r.kind && last.to + 1 === r.from) last.to = r.to;
  else out.push(r);
}

// ---------- Domain / scrubber ----------

/** Battle-time range the axis covers: 0 to the latest thing worth showing. */
export function timelineDomain(p: {
  lanes: readonly LaneTruth[];
  options: readonly SpawnOption[];
  reachedTick: Tick | null;
  resolvedUntil?: Tick | null;
  captures?: readonly CaptureTruth[];
}): TimeDomain {
  let to = 0;
  for (const l of p.lanes) to = Math.max(to, l.recordedTo);
  for (const o of p.options) to = Math.max(to, o.kind === 'new' ? o.entryTick : o.resumeTick);
  for (const c of p.captures ?? []) to = Math.max(to, c.tick);
  if (p.reachedTick !== null) to = Math.max(to, p.reachedTick);
  if (p.resolvedUntil !== null && p.resolvedUntil !== undefined) to = Math.max(to, p.resolvedUntil);
  // A little room after the last event so end glyphs never sit on the edge.
  to = Math.ceil((to + 3 * TICKS_PER_SECOND) / TICKS_PER_SECOND) * TICKS_PER_SECOND;
  return { from: 0, to: Math.max(MIN_DOMAIN_TICKS, to) };
}

/** Time to the right of the scrubber is dimmed as unconfirmed. null = nothing dimmed. */
export function unconfirmedRange(
  resolvedUntil: Tick | null | undefined,
  domain: TimeDomain,
): TimeDomain | null {
  if (resolvedUntil === null || resolvedUntil === undefined) return null;
  if (resolvedUntil >= domain.to) return null;
  return { from: Math.max(domain.from, resolvedUntil), to: domain.to };
}

/** True while the scrubber hasn't confirmed this tick yet (still deployable). */
export function isUnconfirmed(tick: Tick, resolvedUntil: Tick | null | undefined): boolean {
  return resolvedUntil !== null && resolvedUntil !== undefined && tick > resolvedUntil;
}

// ---------- Options and selection ----------

export type OptionKey = string;

export function optionKey(o: SpawnOption): OptionKey {
  return o.kind === 'new' ? `new:${o.spawnPointId}` : `resume:${o.soldierId}`;
}

export function findOption(
  options: readonly SpawnOption[],
  key: OptionKey | null,
): SpawnOption | null {
  if (key === null) return null;
  return options.find((o) => optionKey(o) === key) ?? null;
}

/** The resume option belonging to a lane's O, if offered. */
export function resumeOptionFor(
  options: readonly SpawnOption[],
  soldierId: SoldierId,
): SpawnOption | null {
  return options.find((o) => o.kind === 'resume' && o.soldierId === soldierId) ?? null;
}

/** Default selection on open: the first offered option (a new soldier at the first point). */
export function defaultSelection(options: readonly SpawnOption[]): OptionKey | null {
  return options[0] ? optionKey(options[0]) : null;
}

/**
 * After options change (e.g. the scrubber removes an O), keep the selection if it's still
 * offered. Otherwise clear it, so Enter never deploys something the player didn't pick.
 */
export function reconcileSelection(
  prev: OptionKey | null,
  options: readonly SpawnOption[],
): OptionKey | null {
  return prev !== null && findOption(options, prev) ? prev : null;
}

/** Arrow/Tab cycling through the option list (wraps around). */
export function cycleSelection(
  options: readonly SpawnOption[],
  current: OptionKey | null,
  dir: 1 | -1,
): OptionKey | null {
  if (options.length === 0) return null;
  const i = current === null ? -1 : options.findIndex((o) => optionKey(o) === current);
  if (i < 0) return optionKey(dir === 1 ? options[0]! : options[options.length - 1]!);
  const n = options.length;
  return optionKey(options[(i + dir + n) % n]!);
}

export type ScreenKeyAction = 'next' | 'prev' | 'deploy' | 'zoomIn' | 'zoomOut' | 'fit' | null;

/** Keyboard map for the respawn screen. */
export function screenKeyAction(key: string, shift: boolean): ScreenKeyAction {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return 'next';
    case 'ArrowUp':
    case 'ArrowLeft':
      return 'prev';
    case 'Tab':
      return shift ? 'prev' : 'next';
    case 'Enter':
      return 'deploy';
    case '+':
    case '=':
      return 'zoomIn';
    case '-':
    case '_':
      return 'zoomOut';
    case '0':
    case 'f':
    case 'F':
      return 'fit';
    default:
      return null;
  }
}

export interface OptionLabel {
  key: OptionKey;
  title: string;
  detail: string;
  deployLabel: string;
  /** Tick the player takes control (entry or resume). */
  tick: Tick;
  unconfirmed: boolean;
  /** A forward (capture) spawn point. */
  forward?: boolean;
  /** "Captured at 0:45 by Soldier 1". */
  capturedBy?: string;
}

function ordinalOf(soldiers: readonly SoldierRecord[], id: SoldierId): number {
  return soldiers.find((s) => s.id === id)?.ordinal ?? ordinalFromId(id);
}

export function optionLabel(
  o: SpawnOption,
  p: Pick<RespawnProps, 'map' | 'soldiers' | 'resolvedUntil' | 'captures'>,
): OptionLabel {
  if (o.kind === 'new') {
    const point = spawnPointName(p.map, o.spawnPointId);
    const time = formatBattleTime(o.entryTick);
    const cpId = captureOfSpawn(p.map, o.spawnPointId);
    const cap = cpId
      ? (p.captures ?? []).find((c) => c.pointId === cpId && c.stage === 'ours')
      : undefined;
    const n = nextOrdinal(p.soldiers);
    const by = cap?.by[0] ? ordinalOf(p.soldiers, cap.by[0]) : null;
    return {
      key: optionKey(o),
      title: str('respawn.spawn.newTitle', { point, time }),
      detail: cap
        ? str('respawn.spawn.forwardDetail', { open: formatBattleTime(cap.tick), n })
        : str('respawn.spawn.newDetail', { n }),
      ...(cap && by !== null
        ? { capturedBy: str('respawn.spawn.forwardOpen', { time: formatBattleTime(cap.tick), by }) }
        : {}),
      deployLabel: str('respawn.deploy.new', { point, time }),
      tick: o.entryTick,
      unconfirmed: cap ? isUnconfirmed(cap.tick, p.resolvedUntil) : false,
      forward: !!cpId,
    };
  }
  const s = p.soldiers.find((x) => x.id === o.soldierId);
  const n = s?.ordinal ?? ordinalFromId(o.soldierId);
  const time = formatBattleTime(o.resumeTick);
  const vet = veteranName(s?.roleId);
  return {
    key: optionKey(o),
    title: vet
      ? str('inworld.pointAt', { name: vet, time })
      : str('respawn.spawn.resumeTitle', { n, time }),
    detail: str('respawn.spawn.resumeDetail', { from: formatBattleTime(o.leadInFromTick) }),
    deployLabel: str('respawn.deploy.resume', { n, time }),
    tick: o.resumeTick,
    unconfirmed: isUnconfirmed(o.resumeTick, p.resolvedUntil),
  };
}

export function nextOrdinal(soldiers: readonly SoldierRecord[]): number {
  let max = 0;
  for (const s of soldiers) max = Math.max(max, s.ordinal);
  return max + 1;
}

// ---------- Cooldowns ----------

/**
 * Why a role can't arrive at this option's spawn point: no vehicles by
 * parachute, no Tank by boat. Null: it can (or it's a resume).
 */
export function roleCantArrive(
  p: Pick<RespawnProps, 'map'>,
  o: SpawnOption | null,
  roleId: RoleId,
): StringKey | null {
  if (o?.kind !== 'new') return null;
  const sp = p.map.spawnPoints.find((x) => x.id === o.spawnPointId);
  if (!sp || canArriveAs(sp, roleId)) return null;
  const { kind } = arrivalOf(sp);
  if (kind === 'glider') return 'role.card.noGlider';
  return kind === 'parachute' ? 'role.card.noAirdrop' : 'role.card.noLanding';
}

/** A role not open in this mission. */
export function roleLocked(p: Pick<RespawnProps, 'roles' | 'veterans'>, roleId: RoleId): boolean {
  return !!p.roles && !p.roles.includes(roleId) && !p.veterans?.includes(roleId);
}

/** A class's whole cooldown in words: "1 in 8". */
export function cooldownText(cooldown: number): string {
  return cooldown > 0 ? str('cooldown.oneIn', { n: cooldown + 1 }) : str('cooldown.always');
}

export interface RoleReadiness {
  /** Why it can't come here at all (not the same as cooling down). */
  blocked: StringKey | null;
  /** How many others have to be sent first; 0: it can be picked, unless it's blocked. */
  left: number;
  /** "NOW", "5", or nothing (blocked, or no cooldowns here). */
  label: string;
  /** How much of its cooldown is left, 0–1: the grey part of the dial. */
  waiting: number;
  /** When it would be in control. */
  tick: Tick | null;
  /** "1 in 8". */
  cooldown: string;
}

/** How a class stands at the selected option: ready, cooling down, or it can't come. */
export function roleReadiness(
  p: Pick<RespawnProps, 'map' | 'roles' | 'statusOf' | 'veterans'>,
  o: SpawnOption | null,
  roleId: RoleId,
): RoleReadiness {
  const none = { left: 0, label: '', waiting: 0, tick: null, cooldown: '' };
  if (roleLocked(p, roleId)) return { ...none, blocked: 'role.card.locked' };
  const away = roleCantArrive(p, o, roleId);
  if (away) return { ...none, blocked: away };
  if (o?.kind !== 'new' || !p.statusOf) return { ...none, blocked: null };
  const s = p.statusOf(o, roleId);
  const cooldown = cooldownText(s.cooldown);
  if (!s.option) return { ...none, cooldown, blocked: 'role.card.pointLost' };
  return {
    blocked: null,
    left: s.left,
    label: s.left ? String(s.left) : str('cooldown.now'),
    waiting: Math.min(1, s.left / Math.max(1, s.cooldown)),
    tick: s.option.entryTick,
    cooldown,
  };
}

/** What DEPLOY says when this class can't be sent; null: it can. */
export function cantSend(r: RoleReadiness): string | null {
  return r.blocked ? str(r.blocked) : r.left ? str('cooldown.first', { n: r.left }) : null;
}

/** Who you'd send here: your pick, or the free class while that one can't come. */
export function roleToSend(
  p: Pick<RespawnProps, 'map' | 'roles' | 'statusOf' | 'roleId' | 'veterans'>,
  o: SpawnOption | null,
): RoleId {
  const free = freeRole(p.roles);
  const pick = p.roleId ?? free;
  return cantSend(roleReadiness(p, o, pick)) === null ? pick : free;
}

// ---------- Timeline rows (spawn points on the timeline) ----------

/** A spawn point's row: its marker sits at its next entry slot. */
export interface SpawnTimelineRow {
  kind: 'spawn';
  spawnPointId: string;
  /** Its option's key, or null when the point isn't offered right now (closed / lost). */
  key: OptionKey | null;
  option: Extract<SpawnOption, { kind: 'new' }> | null;
  name: string;
  /** When the point opened (0 for initial points, the capture tick for forward ones). */
  openTick: Tick;
  /** Earlier entries at this point (the queue so far). */
  entries: Tick[];
  /** Its soldiers are folded into compact lines. */
  collapsed: boolean;
  /** How many soldiers belong to it. */
  count: number;
  y: number;
  h: number;
}

export interface LaneTimelineRow {
  kind: 'lane';
  row: LaneRow;
  /** The spawn point it's nested under. */
  spawnPointId: string;
  /** Resumable (offered) or selected: full height. Everything else is shorter. */
  interactive: boolean;
  /** Folded under a collapsed spawn point: a thin line, no label. */
  compact: boolean;
  /** Its spawn tick (where the branch leaves the spawn row). */
  spawnTick: Tick;
  y: number;
  h: number;
}

export type TimelineRow = SpawnTimelineRow | LaneTimelineRow;

/** Row heights from the base row height: spawn rows and inert lanes are shorter. */
export function rowHeights(rowH: number): {
  spawn: number;
  lane: number;
  inert: number;
  compact: number;
} {
  return {
    spawn: Math.max(22, Math.round(rowH * 0.6)),
    lane: rowH,
    inert: Math.max(22, Math.round(rowH * 0.62)),
    compact: 8,
  };
}

/**
 * Every timeline row top to bottom, grouped by spawn point (map order): the point's
 * row, then its soldiers nested under it. Within a group, soldiers you can resume come first,
 * earliest resume first; the rest follow by spawn time. A collapsed point folds its soldiers
 * into thin unlabeled lines. Each row has its y and height.
 */
export function timelineRows(
  p: Pick<RespawnProps, 'map' | 'lanes' | 'soldiers' | 'options' | 'captures'>,
  selected: OptionKey | null,
  rowH: number,
  collapsed: ReadonlySet<string> = new Set(),
): TimelineRow[] {
  const hs = rowHeights(rowH);
  const resumeTick = new Map<SoldierId, Tick>();
  for (const o of p.options) if (o.kind === 'resume') resumeTick.set(o.soldierId, o.resumeTick);
  const bySoldier = new Map(p.soldiers.map((s) => [s.id, s]));
  const lanes = laneRows(p.lanes, p.soldiers, p.map);
  const groups = new Map<string, LaneRow[]>();
  for (const l of lanes) {
    const sp = bySoldier.get(l.soldierId)?.spawnPointId ?? '';
    const g = groups.get(sp) ?? [];
    g.push(l);
    groups.set(sp, g);
  }
  const out: TimelineRow[] = [];
  let y = 0;
  const known = new Set(p.map.spawnPoints.map((sp) => sp.id));
  const order = [
    ...p.map.spawnPoints.map((sp) => sp.id),
    ...[...groups.keys()].filter((k) => !known.has(k)),
  ];
  for (const spId of order) {
    const sp = p.map.spawnPoints.find((x) => x.id === spId);
    const members = groups.get(spId) ?? [];
    const option =
      p.options.find(
        (o): o is Extract<SpawnOption, { kind: 'new' }> =>
          o.kind === 'new' && o.spawnPointId === spId,
      ) ?? null;
    if (!option && members.length === 0) continue;
    const cap =
      sp?.kind === 'capture'
        ? (p.captures ?? []).find((c) => c.pointId === sp.capturePointId && c.stage === 'ours')
        : undefined;
    const openTick = cap?.tick ?? 0;
    const fold = collapsed.has(spId) && members.length > 0;
    if (sp) {
      out.push({
        kind: 'spawn',
        spawnPointId: spId,
        key: option ? optionKey(option) : null,
        option,
        name: spawnPointName(p.map, spId),
        openTick,
        entries: members
          .map((m) => bySoldier.get(m.soldierId)?.spawnTick ?? 0)
          .sort((a, b) => a - b),
        collapsed: fold,
        count: members.length,
        y,
        h: hs.spawn,
      });
      y += hs.spawn;
    }
    const sorted = [...members].sort((a, b) => {
      const ra = resumeTick.get(a.soldierId);
      const rb = resumeTick.get(b.soldierId);
      if (ra !== undefined || rb !== undefined) {
        if (ra === undefined) return 1;
        if (rb === undefined) return -1;
        if (ra !== rb) return ra - rb;
      }
      const sa = bySoldier.get(a.soldierId)?.spawnTick ?? 0;
      const sb = bySoldier.get(b.soldierId)?.spawnTick ?? 0;
      return sa - sb || a.ordinal - b.ordinal;
    });
    for (const row of sorted) {
      const interactive = resumeTick.has(row.soldierId) || selected === `resume:${row.soldierId}`;
      const h = fold ? hs.compact : interactive ? hs.lane : hs.inert;
      out.push({
        kind: 'lane',
        row,
        spawnPointId: spId,
        interactive,
        compact: fold,
        spawnTick: bySoldier.get(row.soldierId)?.spawnTick ?? row.lane.recordedFrom,
        y,
        h,
      });
      y += h;
    }
  }
  return out;
}

/** The option to select when the screen opens: `preferred` if still offered, else the first. */
export function initialSelection(
  options: readonly SpawnOption[],
  preferred: SpawnOption | null | undefined,
): OptionKey | null {
  if (preferred && findOption(options, optionKey(preferred))) return optionKey(preferred);
  return defaultSelection(options);
}

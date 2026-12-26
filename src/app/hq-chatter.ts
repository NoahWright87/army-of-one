/**
 * [D258] HQ chatter: who says what as the general walks past. Pure: the area page feeds it where
 * everyone is and draws what it returns. Lines are `npcsay.<context>.<n>` in strings.ts; a
 * speaker's contexts run from specific (a trooper's ghillie suit) to general (any trooper), and
 * it cycles through all of their lines so you rarely hear the same one twice in a row.
 */
import { stringsWithPrefix } from '../content/strings';
import { HQ_CHATTER } from '../content/tuning';

export interface Speaker {
  id: string;
  x: number;
  y: number;
  /** Most specific first, e.g. `['trooper.armor.ghillie', 'trooper']`. */
  contexts: readonly string[];
}

export const linesFor = (context: string): string[] => stringsWithPrefix(`npcsay.${context}.`);

/** The contexts that have any lines. */
export function withLines(contexts: readonly string[]): string[] {
  return contexts.filter((c) => linesFor(c).length > 0);
}

/**
 * What a placed NPC talks about: the nearest station within `HQ_CHATTER.stationNear` if there are
 * lines for it (an officer by the table asks where to), else its own kind's lines.
 */
export function npcContexts(
  npc: string,
  at: { x: number; y: number },
  stations: readonly { station: string; rect: { x: number; y: number; w: number; h: number } }[],
  props: readonly { prop: string; rect: { x: number; y: number; w: number; h: number } }[] = [],
): string[] {
  // Guards, joggers and patrols keep to their own lines (a guard by a booth talks about the booth).
  const places = [
    ...(OWN_LINES.has(npc)
      ? []
      : stations.map((s) => ({ key: `station.${s.station}`, rect: s.rect }))),
    ...props.map((p) => ({ key: `prop.${p.prop}`, rect: p.rect })),
  ].filter((p) => linesFor(p.key).length > 0);
  let best: { key: string; d: number } | null = null;
  for (const s of places) {
    const dx = Math.max(s.rect.x - at.x, 0, at.x - (s.rect.x + s.rect.w));
    const dy = Math.max(s.rect.y - at.y, 0, at.y - (s.rect.y + s.rect.h));
    const d = Math.hypot(dx, dy);
    if (d <= HQ_CHATTER.stationNear && (!best || d < best.d)) best = { key: s.key, d };
  }
  return withLines([...(best ? [best.key] : []), npc]);
}

/** NPCs who don't take up a station's talk. */
const OWN_LINES = new Set(['guard', 'jogger', 'patrol', 'trooper']);

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class Chatter {
  private readonly inside = new Set<string>();
  private readonly lastSaid = new Map<string, number>();
  private readonly turn = new Map<string, number>();
  private lastAny = -Infinity;

  /** The next line for `id` from these contexts (rotating), or null if there are none. */
  line(id: string, contexts: readonly string[]): string | null {
    const pool = contexts.flatMap(linesFor);
    if (!pool.length) return null;
    const n = this.turn.get(id) ?? hash(id);
    this.turn.set(id, n + 1);
    return pool[n % pool.length]!;
  }

  /** Someone speaks now whatever the distance (the mechanic as the truck pulls out). */
  force(id: string, contexts: readonly string[], nowMs: number): string | null {
    const text = this.line(id, contexts);
    if (text) {
      this.lastSaid.set(id, nowMs);
      this.lastAny = nowMs;
    }
    return text;
  }

  /** One step: at most one line, from the nearest speaker you just walked up to. */
  update(
    speakers: readonly Speaker[],
    me: { x: number; y: number } | null,
    nowMs: number,
  ): { id: string; text: string } | null {
    if (!me) return null;
    let pick: { s: Speaker; d: number } | null = null;
    for (const s of speakers) {
      const d = Math.hypot(s.x - me.x, s.y - me.y);
      if (d > HQ_CHATTER.rearmRadius) {
        this.inside.delete(s.id);
        continue;
      }
      if (d > HQ_CHATTER.sayRadius || this.inside.has(s.id)) continue;
      if (nowMs - (this.lastSaid.get(s.id) ?? -Infinity) < HQ_CHATTER.cooldownMs) {
        this.inside.add(s.id);
        continue;
      }
      if (!pick || d < pick.d) pick = { s, d };
    }
    if (!pick || nowMs - this.lastAny < HQ_CHATTER.minGapMs) return null;
    const text = this.line(pick.s.id, pick.s.contexts);
    this.inside.add(pick.s.id);
    if (!text) return null;
    this.lastSaid.set(pick.s.id, nowMs);
    this.lastAny = nowMs;
    return { id: pick.s.id, text };
  }
}

/** A trooper's lines: their armor, gear and weapon first, then any trooper's. */
export function trooperContexts(l: {
  armor: string;
  gear: readonly string[];
  weapon: string;
}): string[] {
  return withLines([
    `trooper.armor.${l.armor}`,
    ...l.gear.map((g) => `trooper.gear.${g}`),
    `trooper.weapon.${l.weapon}`,
    'trooper',
  ]);
}

/**
 * The armory's troopers stand for your classes in order, top row first, left to right; a seventh
 * trooper or more starts over.
 */
export function trooperClasses<C>(
  troopers: readonly { id: string; at: { x: number; y: number } }[],
  classes: readonly C[],
): Map<string, C> {
  const sorted = [...troopers].sort(
    (a, b) => a.at.y - b.at.y || a.at.x - b.at.x || (a.id < b.id ? -1 : 1),
  );
  return new Map(sorted.map((t, i) => [t.id, classes[i % classes.length]!]));
}

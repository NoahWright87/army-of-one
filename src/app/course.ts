/**
 * The drill sergeant of a scenario: runs the cues placed in the editor (`CourseCue`) as you play,
 * and on a training course unlocks classes and hints what to deploy next. One document holds the
 * layout and his words, so a course is changed and handed over as one file. No Phaser, no DOM.
 *
 * Running past him skips what he was saying: walking into the next cue's area cuts him off.
 */
import type { RoleId, SpawnOption } from '../contracts/mission';
import { kitId, startLoadout } from '../content/loadouts';
import { DEFAULT_SARGE_SCRIPT } from '../content/sarge-script';
import type { WorldView } from '../sim/view';
import type { CourseCue, MapDef, Rect } from '../sim/world/map';
import type { BtGuide, BtHint, BtSay } from './basic-training';

const inRect = (r: Rect, p: { x: number; y: number }) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** Seconds between a `stay` cue's lines when it doesn't say. */
const STAY_SECONDS = 4; // TUNE
/** Seconds before a `spray` cue tells you off again when it doesn't say. */
const SPRAY_SECONDS = 5; // TUNE

export class CourseDirector {
  readonly script = DEFAULT_SARGE_SCRIPT; // his pacing
  private readonly cues: readonly CourseCue[];
  /** Cues said (the once-only ones). */
  private readonly said = new Set<string>();
  private readonly turn = new Map<string, number>();
  private readonly roles: RoleId[] = [kitId(startLoadout('infantry'))];
  /** A class just offered: suggested until you deploy it. */
  private offered: RoleId | null = null;
  private liveId: string | null = null;
  private readonly diedIds = new Set<string>();
  private readonly resumed = new Set<string>();
  /** Cues whose area your soldier is (or, between lives, ended) in, and since when. */
  private inside = new Map<string, number>();
  private readonly sprayedAt = new Map<string, number>();
  private standing: CourseCue | null = null;
  /** Cues he's got to so far: their signs on the floor are lit. */
  private readonly reached = new Set<string>();
  private readonly over = new Set<string>();
  /** Flags in the order they were first taken. */
  private readonly flags: string[] = [];
  private lastTalkMs = 0;
  private respawn: { spot: { x: number; y: number }; fresh: boolean } | null = null;

  constructor(private readonly map: MapDef) {
    this.cues = map.cues ?? [];
    if (map.training) this.applyRoles();
    // The first signs are lit before you even land.
    const start = map.spawnPoints[0]?.position;
    for (const c of this.cues) if (start && inRect(c.rect, start)) this.reached.add(c.id);
  }

  /** Is this cue's sign on the floor lit: he's got to it, and it isn't done with? */
  lit(c: CourseCue): boolean {
    return this.reached.has(c.id) && !this.over.has(c.id);
  }

  /** What his cues light up now: things to see through the fog. */
  get lights(): { x: number; y: number }[] {
    return this.cues.flatMap((c) => {
      if (!c.light || !this.lit(c)) return [];
      const { objectives = [], capturePoints = [], gates = [] } = this.map;
      const thing = [...objectives, ...capturePoints].find((o) => o.id === c.light);
      if (thing) return [thing.position];
      const g = gates.find((o) => o.id === c.light)?.rect;
      return g ? [{ x: g.x + g.w / 2, y: g.y + g.h / 2 }] : [];
    });
  }

  /** The cue leading the way now: chevrons run from it to where Sarge stands. */
  get lead(): CourseCue | null {
    return this.standing;
  }

  spoke(nowMs: number): void {
    this.lastTalkMs = nowMs;
  }

  startLife(liveId: string, view: WorldView, nowMs: number): BtSay[] {
    this.liveId = liveId;
    this.inside.clear();
    this.standing = null;
    // Missed the new class? It's suggested again next time.
    if (view.soldiers.find((s) => s.id === liveId)?.roleId === this.offered) this.offered = null;
    return this.walk(view, nowMs);
  }

  step(view: WorldView, nowMs: number): BtSay[] {
    const out: BtSay[] = [];
    let died = false;
    for (const e of view.events) {
      if (e.kind === 'soldierDied') {
        this.diedIds.add(e.id);
        if (e.id === this.liveId) died = true;
      } else if (e.kind === 'captureStageChanged' && e.stage === 'ours') {
        if (!this.flags.includes(e.id)) this.flags.push(e.id);
        out.push(...this.event(e.id));
      } else if (e.kind === 'gateChanged' && e.open) out.push(...this.event(e.id));
      else if (e.kind === 'objectiveDestroyed') out.push(...this.event(e.id));
    }
    if (died) {
      for (const c of this.cues) {
        if (c.on === 'die' && this.inside.has(c.id)) out.push(...this.fire(c, true));
      }
      return out;
    }
    return [...out, ...this.walk(view, nowMs)];
  }

  /** Where the live soldier is: cues walked into, stayed in, and hurt in. */
  private walk(view: WorldView, nowMs: number): BtSay[] {
    const me = view.soldiers.find((s) => s.id === this.liveId);
    if (!me?.alive) return [];
    if (this.standing?.until && done(view, this.standing.until)) this.standing = null;
    for (const c of this.cues)
      if ([c.until, c.light].some((id) => id && done(view, id))) this.over.add(c.id);
    const sprayed =
      !me.steady && view.events.some((e) => e.kind === 'shotFired' && e.by === this.liveId);
    const out: BtSay[] = [];
    for (const c of this.cues) {
      const was = this.inside.has(c.id);
      if (!inRect(c.rect, me)) {
        this.inside.delete(c.id);
        continue;
      }
      if (!was) this.inside.set(c.id, nowMs);
      if (c.until && done(view, c.until)) continue;
      switch (c.on) {
        case 'enter':
          if (!was) out.push(...this.fire(c, true));
          break;
        case 'hurt':
          if (me.hp < me.maxHp) out.push(...this.fire(c, false));
          break;
        case 'stay': {
          const wait = (c.seconds ?? STAY_SECONDS) * 1000;
          const since = Math.max(this.inside.get(c.id)!, this.lastTalkMs);
          if (nowMs - since < wait) break;
          this.reached.add(c.id);
          this.stand(c);
          this.unlock(c);
          const n = this.turn.get(c.id) ?? 0;
          this.turn.set(c.id, n + 1);
          if (c.say.length) out.push({ id: c.id, text: c.say[n % c.say.length]! });
          this.lastTalkMs = nowMs;
          break;
        }
        case 'spray': {
          const last = this.sprayedAt.get(c.id) ?? -Infinity;
          if (!sprayed || nowMs - last < (c.seconds ?? SPRAY_SECONDS) * 1000) break;
          if (c.of && !done(view, c.of)) break;
          this.sprayedAt.set(c.id, nowMs);
          this.reached.add(c.id);
          this.stand(c);
          const n = this.turn.get(c.id) ?? 0;
          this.turn.set(c.id, n + 1);
          if (c.say.length) out.push({ id: c.id, text: c.say[n % c.say.length]!, urgent: true });
          break;
        }
        case 'respawn':
          // Its class has to be open by the time the respawn view asks for the roster.
          this.unlock(c);
          break;
        default:
          break;
      }
    }
    return out;
  }

  private event(id: string): BtSay[] {
    return this.cues
      .filter((c) => c.on === 'event' && c.of === id)
      .flatMap((c) => this.fire(c, true));
  }

  /** Runs a cue: where he stands and what it unlocks every time, its words once (a death: always). */
  private fire(c: CourseCue, urgent: boolean): BtSay[] {
    this.reached.add(c.id);
    this.stand(c);
    if (this.said.has(c.id) && c.on !== 'die') return [];
    this.said.add(c.id);
    this.unlock(c);
    return c.say.map((text, i) => ({ id: c.id, text, ...(urgent && i === 0 ? { urgent } : {}) }));
  }

  private stand(c: CourseCue): void {
    if (c.stand) this.standing = c;
  }

  private unlock(c: CourseCue): void {
    if (!c.offer || !this.map.training) return;
    const role = kitId(startLoadout(c.offer));
    if (this.roles.includes(role)) return;
    this.roles.push(role);
    this.offered = role;
    this.applyRoles();
  }

  /** The mission's open classes are what's unlocked (the respawn view reads them). */
  private applyRoles(): void {
    (this.map as { roles?: readonly RoleId[] }).roles = [...this.roles];
  }

  /** Where he wants to be (null: tagging along with you). */
  guide(): BtGuide | null {
    return this.standing?.stand ? { at: this.standing.stand, face: null } : null;
  }

  // --- The respawn view ---

  /** What to press next, or null when it's up to the player (not a training course). */
  respawnHint(options: readonly SpawnOption[]): BtHint | null {
    if (!this.map.training) return null;
    if (this.liveId === null) return { kind: 'deploy', text: 'bt.coach.deploy' };
    // Someone who died and has since been saved (not one you stepped out of).
    if (!this.offered) {
      const saved = options.find(
        (o) =>
          o.kind === 'resume' && this.diedIds.has(o.soldierId) && !this.resumed.has(o.soldierId),
      );
      if (saved?.kind === 'resume')
        return { kind: 'resume', soldierId: saved.soldierId, text: 'bt.coach.resume' };
    }
    const newest = [...this.flags]
      .reverse()
      .map((f) => this.map.spawnPoints.find((s) => s.capturePointId === f))
      .find((s) => s && options.some((o) => o.kind === 'new' && o.spawnPointId === s.id));
    return {
      kind: 'spawn',
      spawnPointId: newest?.id ?? null,
      text: 'bt.coach.spawn',
      place: (newest ?? this.map.spawnPoints[0]!).nameKey,
      ...(this.offered ? { role: this.offered } : {}),
    };
  }

  followed(h: BtHint): void {
    if (h.kind === 'resume') this.resumed.add(h.soldierId);
  }

  enterRespawn(hint: BtHint | null): void {
    const id = hint?.kind === 'spawn' ? hint.spawnPointId : null;
    const sp = this.map.spawnPoints.find((s) => s.id === id) ?? this.map.spawnPoints[0]!;
    this.respawn = { spot: sp.position, fresh: true };
    this.standing = null;
  }

  leaveRespawn(): void {
    this.respawn = null;
  }

  respawnGuide(): BtGuide | null {
    const r = this.respawn;
    return r ? { at: { x: r.spot.x - 50, y: r.spot.y - 40 }, face: 0 } : null;
  }

  respawnSays(): BtSay[] {
    if (!this.respawn?.fresh) return [];
    this.respawn.fresh = false;
    return this.cues
      .filter((c) => c.on === 'respawn' && this.inside.has(c.id))
      .flatMap((c) => c.say.map((text) => ({ id: c.id, text })));
  }
}

/** Is that flag ours, that gate open or that target down, as the world stands now? */
function done(view: WorldView, id: string): boolean {
  return (
    view.capturePoints.some((c) => c.id === id && c.stage === 'ours') ||
    view.gates.some((g) => g.id === id && g.open) ||
    view.objectives.some((o) => o.id === id && o.destroyed)
  );
}

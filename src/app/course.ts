/**
 * The drill sergeant of a scenario: runs the cues placed in the editor (`CourseCue`) as you play,
 * and on a training course unlocks classes and hints what to deploy next. One document holds the
 * layout and his words, so a course is changed and handed over as one file. No Phaser, no DOM.
 *
 * Running past him skips what he was saying: walking into the next cue's area cuts him off.
 */
import type { ClassId, RoleId, SpawnOption } from '../contracts/mission';
import { kitId, parseKit, startLoadout } from '../content/loadouts';
import { DEFAULT_SARGE_SCRIPT } from '../content/sarge-script';
import type { WorldView } from '../sim/view';
import type { CourseCue, MapDef, Rect } from '../sim/world/map';
import type { BtGuide, BtHint, BtSay } from './basic-training';

const inRect = (r: Rect, p: { x: number; y: number }) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** Seconds between a `stay` cue's lines when it doesn't say. */
const STAY_SECONDS = 4; // TUNE
/** Seconds before a `spray` or `shoot` cue tells you off again when it doesn't say. */
const SPRAY_SECONDS = 5; // TUNE

export class CourseDirector {
  readonly script = DEFAULT_SARGE_SCRIPT; // his pacing
  private readonly cues: readonly CourseCue[];
  /** Cues said (the once-only ones). */
  private readonly said = new Set<string>();
  private readonly turn = new Map<string, number>();
  /** A class was just suggested: the next soldier should be one unless the player says otherwise. */
  onSuggest: (role: RoleId) => void = () => {};
  private readonly roles: RoleId[] = [kitId(startLoadout('infantry'))];
  /** A class just offered: suggested until you deploy it. */
  private offered: RoleId | null = null;
  private liveId: string | null = null;
  /** The class you are, or were until just now. */
  private liveClass: ClassId | null = null;
  private alive = false;
  private readonly diedIds = new Set<string>();
  private readonly resumed = new Set<string>();
  /** What each of your soldiers is. */
  private readonly classes = new Map<string, ClassId>();
  /** Who can be picked up again, as the respawn view last heard. */
  private resumable: readonly string[] = [];
  /** The soldier a `saved` cue points at on this respawn view. */
  private pointed: { cue: CourseCue; soldierId: string } | null = null;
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
  /** Each squad's soldiers: enemies are numbered in map order. */
  private readonly squads = new Map<string, readonly string[]>();
  private pointedSaid = false;
  private respawn: { spot: { x: number; y: number }; fresh: boolean } | null = null;

  constructor(
    private readonly map: MapDef,
    private readonly random: () => number = Math.random,
  ) {
    this.cues = map.cues ?? [];
    let n = 0;
    for (const q of map.squads ?? [])
      this.squads.set(
        q.id,
        q.members.map(() => `E${++n}`),
      );
    this.begin();
  }

  private begin(): void {
    if (this.map.training) this.applyRoles();
    // The first signs are lit before you even land.
    const start = this.map.spawnPoints[0]?.position;
    for (const c of this.cues) if (start && !c.of && inRect(c.rect, start)) this.reached.add(c.id);
  }

  /** "Play again": nothing said, nothing unlocked, and the first soldier is Infantry. */
  restart(): void {
    for (const s of [this.said, this.diedIds, this.resumed, this.reached, this.over]) s.clear();
    for (const m of [this.turn, this.inside, this.sprayedAt, this.classes]) m.clear();
    this.resumable = [];
    this.pointed = null;
    this.flags.length = 0;
    this.offered = this.liveId = this.liveClass = this.standing = this.respawn = null;
    this.alive = false;
    this.lastTalkMs = 0;
    this.roles.length = 1;
    this.begin();
    if (this.map.training) this.onSuggest(this.roles[0]!);
  }

  /** Is this cue's sign on the floor lit: he's got to it, and it isn't done with? */
  lit(c: CourseCue): boolean {
    return this.reached.has(c.id) && !this.over.has(c.id);
  }

  /** Its controls on the floor: not `stepOut` for the class you already came back as. */
  painted(c: CourseCue): boolean {
    return this.lit(c) && !(c.paint === 'stepOut' && c.offer && c.offer === this.liveClass);
  }

  /** He's telling you to step out: point at the way to do it. */
  get stepOutNow(): boolean {
    return (
      this.alive && !this.respawn && this.cues.some((c) => c.paint === 'stepOut' && this.painted(c))
    );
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
    const role = view.soldiers.find((s) => s.id === liveId)?.roleId;
    this.liveClass = (role && parseKit(role)?.classId) || null;
    if (this.liveClass) this.classes.set(liveId, this.liveClass);
    // Missed the new class? It's suggested again next time.
    if (role === this.offered) this.offered = null;
    return cutInOnce(this.walk(view, nowMs));
  }

  step(view: WorldView, nowMs: number): BtSay[] {
    const out: BtSay[] = [];
    let died = false;
    for (const e of view.events) {
      if (e.kind === 'soldierDied') {
        this.diedIds.add(e.id);
        if (e.id === this.liveId) died = true;
        for (const [id, members] of this.squads)
          if (members.includes(e.id) && this.done(view, id)) out.push(...this.event(view, id));
      } else if (e.kind === 'captureStageChanged' && e.stage === 'ours') {
        if (!this.flags.includes(e.id)) this.flags.push(e.id);
        out.push(...this.event(view, e.id));
      } else if (e.kind === 'gateChanged' && e.open) out.push(...this.event(view, e.id));
      else if (e.kind === 'objectiveDestroyed' || e.kind === 'coverDestroyed')
        out.push(...this.event(view, e.id));
    }
    if (died) {
      this.alive = false;
      for (const c of this.cues) {
        if (c.on === 'saved' && this.inside.has(c.id)) this.due(c);
        if (c.on === 'die' && this.inside.has(c.id) && this.due(c)) out.push(...this.fire(c, true));
      }
      return cutInOnce(out);
    }
    return cutInOnce([...out, ...this.walk(view, nowMs)]);
  }

  /** Where the live soldier is: cues walked into, stayed in, and hurt in. */
  private walk(view: WorldView, nowMs: number): BtSay[] {
    const me = view.soldiers.find((s) => s.id === this.liveId);
    this.alive = !!me?.alive;
    if (!me?.alive) return [];
    if (this.standing?.until && this.done(view, this.standing.until)) this.standing = null;
    for (const c of this.cues)
      if ([c.until, c.light].some((id) => id && this.done(view, id))) this.over.add(c.id);
    const mine = (kind: 'shotFired' | 'grenadeThrown' | 'reloading') =>
      view.events.some(
        (e) => e.kind === kind && e.by === this.liveId && (e.kind !== 'reloading' || e.empty),
      );
    const fired = mine('shotFired');
    // Sent somewhere to wait for you with nothing to wait for: once you've left there, he comes along.
    const spot = this.standing;
    if (spot && !spot.until && !inRect(spot.rect, me) && this.inside.has(spot.id))
      this.standing = null;
    const out: BtSay[] = [];
    for (const c of this.cues) {
      const was = this.inside.has(c.id);
      const over = !!c.until && this.done(view, c.until);
      // Its turn hasn't come yet. (One that repeats counts your time in there all the same.)
      const early =
        !!c.of && !['event', 'stay', 'spray', 'shoot'].includes(c.on) && !this.done(view, c.of);
      if (
        over ||
        early ||
        !inRect(c.rect, me) ||
        (c.as && c.on !== 'saved' && c.as !== this.liveClass)
      ) {
        this.inside.delete(c.id);
        continue;
      }
      if (!was) this.inside.set(c.id, nowMs);
      switch (c.on) {
        case 'enter':
          if (!was) out.push(...this.fire(c, true));
          break;
        case 'hurt':
          if (me.hp < me.maxHp) out.push(...this.fire(c, false));
          break;
        case 'throw':
        case 'empty':
          if (mine(c.on === 'throw' ? 'grenadeThrown' : 'reloading') && !this.said.has(c.id))
            out.push(...this.fire(c, c.on === 'throw'));
          break;
        case 'stay': {
          const wait = (c.seconds ?? STAY_SECONDS) * 1000;
          const since = Math.max(this.inside.get(c.id)!, this.lastTalkMs);
          if (nowMs - since < wait || (c.of && !this.done(view, c.of))) break;
          this.reached.add(c.id);
          this.stand(c);
          this.unlock(c);
          const n = this.turn.get(c.id) ?? 0;
          this.turn.set(c.id, n + 1);
          if (c.say.length) out.push(this.line(c, c.say[n % c.say.length]!));
          this.lastTalkMs = nowMs;
          break;
        }
        case 'spray':
        case 'shoot': {
          const last = this.sprayedAt.get(c.id) ?? -Infinity;
          if (!fired || (c.on === 'spray' && me.steady)) break;
          if (nowMs - last < (c.seconds ?? SPRAY_SECONDS) * 1000) break;
          if (c.of && !this.done(view, c.of)) break;
          this.sprayedAt.set(c.id, nowMs);
          this.reached.add(c.id);
          this.stand(c);
          const n = this.turn.get(c.id) ?? 0;
          this.turn.set(c.id, n + 1);
          // Once he's lost his temper he doesn't start over politely.
          const len = c.say.length;
          const line = c.say[n < len ? n : 1 + ((n - 1) % Math.max(1, len - 1))] ?? c.say[0];
          if (line) out.push({ ...this.line(c, line), urgent: true });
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

  /** Counts a death or a respawn there: is it one of the times this cue is for? */
  private due(c: CourseCue): boolean {
    const n = (this.turn.get(c.id) ?? 0) + 1;
    this.turn.set(c.id, n);
    return n >= (c.from ?? 1) && n <= (c.to ?? Infinity);
  }

  /** Someone a `saved` cue has a word about: each soldier once. */
  private saved(): { cue: CourseCue; soldierId: string } | null {
    for (const cue of this.cues) {
      const n = this.turn.get(cue.id) ?? 0;
      if (cue.on !== 'saved' || !this.inside.has(cue.id)) continue;
      if (n < (cue.from ?? 0) || n > (cue.to ?? Infinity)) continue;
      const soldierId = this.resumable.find(
        (id) =>
          id !== this.liveId &&
          !this.resumed.has(id) &&
          (cue.as ? this.classes.get(id) === cue.as : this.diedIds.has(id)),
      );
      if (soldierId) return { cue, soldierId };
    }
    return null;
  }

  private event(view: WorldView, id: string): BtSay[] {
    return this.cues
      .filter(
        (c) =>
          c.on === 'event' &&
          this.happened(view, c.of, id) &&
          !(c.until && this.done(view, c.until)) &&
          (!c.as || c.as === this.liveClass),
      )
      .flatMap((c) => this.fire(c, true));
  }

  /** Runs a cue: where he stands and what it unlocks every time, its words once (a death: always). */
  private fire(c: CourseCue, urgent: boolean): BtSay[] {
    this.reached.add(c.id);
    this.stand(c);
    if (this.said.has(c.id) && c.on !== 'die') return [];
    this.said.add(c.id);
    this.unlock(c, c.on === 'die');
    return this.lines(c).map((s, i) => ({ ...s, ...(urgent && i === 0 ? { urgent } : {}) }));
  }

  private line(c: CourseCue, text: string): BtSay {
    return { id: c.id, text, ...(c.by ? { by: c.by } : {}) };
  }

  /** What a cue says: all of it, or one line of it. */
  private lines(c: CourseCue): BtSay[] {
    const say = c.one ? c.say.slice(Math.floor(this.random() * c.say.length)).slice(0, 1) : c.say;
    return say.map((text) => this.line(c, text));
  }

  private stand(c: CourseCue): void {
    if (c.stand) this.standing = c;
  }

  /** `again`: suggest it even if it's been open a while. */
  private unlock(c: CourseCue, again = false): void {
    if (!c.offer || !this.map.training) return;
    const role = kitId(startLoadout(c.offer));
    if (this.roles.includes(role) && !again) return;
    this.offered = role;
    if (!this.roles.includes(role)) {
      this.roles.push(role);
      this.applyRoles();
    }
    this.onSuggest(role);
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
    this.resumable = options.flatMap((o) => (o.kind === 'resume' ? [o.soldierId] : []));
    this.pointed ??= this.saved();
    if (this.pointed && this.resumable.includes(this.pointed.soldierId))
      return { kind: 'resume', soldierId: this.pointed.soldierId, text: 'bt.coach.resume' };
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
    if (this.pointed) this.resumed.add(this.pointed.soldierId);
    this.pointed = null;
    this.pointedSaid = false;
  }

  respawnGuide(): BtGuide | null {
    const r = this.respawn;
    return r ? { at: { x: r.spot.x - 50, y: r.spot.y - 40 }, face: 0 } : null;
  }

  respawnSays(): BtSay[] {
    if (!this.respawn) return [];
    const fresh = this.respawn.fresh;
    this.respawn.fresh = false;
    const respawns = fresh ? this.respawnLines() : [];
    // Someone to pick up again comes first, also when that turns out a moment later.
    if (!this.pointed || this.pointedSaid) return respawns;
    this.pointedSaid = true;
    const [first, ...rest] = this.lines(this.pointed.cue);
    return first ? [{ ...first, urgent: true }, ...rest] : [];
  }

  private respawnLines(): BtSay[] {
    return this.cues
      .filter((c) => c.on === 'respawn' && this.inside.has(c.id) && this.due(c))
      .flatMap((c) => this.lines(c));
  }

  /** `id` just happened: is that what the cue waits for, or the last of several? */
  private happened(view: WorldView, of: CourseCue['of'], id: string): boolean {
    if (typeof of !== 'object') return of === id;
    return of.includes(id) && of.every((x) => x === id || this.done(view, x));
  }

  /** Is that flag ours, gate open, target down, cover gone or squad dead (or all of them), as the world stands now? */
  private done(view: WorldView, id: string | readonly string[]): boolean {
    if (typeof id === 'object') return id.every((x) => this.done(view, x));
    const squad = this.squads.get(id);
    if (squad) return squad.every((m) => view.soldiers.some((s) => s.id === m && !s.alive));
    return (
      view.capturePoints.some((c) => c.id === id && c.stage === 'ours') ||
      view.gates.some((g) => g.id === id && g.open) ||
      view.objectives.some((o) => o.id === id && o.destroyed) ||
      !!view.coverDestroyed?.includes(id)
    );
  }
}

/** Several cues at once: the first cuts in, the rest wait their turn. */
function cutInOnce(says: BtSay[]): BtSay[] {
  const cut = says.some((s) => s.urgent);
  return says.map(({ urgent: _, ...s }, i) => {
    void _;
    return cut && i === 0 ? { ...s, urgent: true } : s;
  });
}

import type { Tuning } from '../../content/tuning';
import type { MissionState, RecordingSegment, RoleId, SpawnOption } from '../../contracts/mission';
import { addSegment, recordedTo, type LiveSpec } from '../../sim/attempt';
import type { AttemptParty } from '../../sim/attempt/attempt';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { TapeFrame } from '../../sim/tape/tape';
import type { MapDef } from '../../sim/world/map';
import { applyCaptureObservation } from '../../timeline/captures';
import { applyLossObservation } from '../../timeline/losses';
import { deriveSpawnOptions, spawnRules } from '../../timeline/spawn-options';
import { applyObservation } from '../../timeline/truth';
import { emptyMission } from '../game';
import type { ResolveRunner } from '../resolve-runner';
import type { Envelope } from './room';
import { decodeSegment, encodeSegment } from '../../persistence/codec/segment-codec';
import type { LocalBattleClock } from './local-clock';

const JOIN_MIN = TICKS_PER_SECOND * 0.75;
const JOIN_MAX = TICKS_PER_SECOND * 5;
const INPUT_INTERVAL = 4;
const INPUT_TIMEOUT = 30;
const MAX_TICK = TICKS_PER_SECOND * 60 * 40;
export const BATTLE_SEATS = ['host', 'guest', 'bot2', 'bot3'] as const;
export type BattleSeat = (typeof BATTLE_SEATS)[number];

interface Plan {
  id: number;
  branch: number;
  revision: number;
  seat: BattleSeat;
  option: SpawnOption;
  live: LiveSpec;
  group: number;
  together: boolean;
  join: boolean;
}

interface Sample {
  tick: number;
  input: SoldierInput;
}

interface Activity {
  plan: Plan;
  samples: Sample[];
  ready: boolean;
  end?: number;
}

interface SpawnPick {
  option: SpawnOption;
  role: RoleId;
}

export interface PartyDeployment {
  option: SpawnOption;
  live: LiveSpec;
  history: MissionState;
  simulation: AttemptParty;
  together: boolean;
  branch: number;
  seat: BattleSeat;
  localClock?: LocalBattleClock;
  canStart(): boolean;
  catchUpTo(): number | null;
  prepared(): void;
  input(tick: number, input: SoldierInput): void;
  finish(tick: number, segment: RecordingSegment | null): void;
}

export interface BattlePartyHooks {
  deploy(deployment: PartyDeployment): void;
  history(state: MissionState, frames?: TapeFrame[]): void;
}

export function spawnTick(o: SpawnOption): number {
  return o.kind === 'new' ? o.entryTick : o.resumeTick;
}

export function sameSpawn(a: SpawnOption, b: SpawnOption): boolean {
  return a.kind === 'new'
    ? b.kind === 'new' && a.spawnPointId === b.spawnPointId && a.entryTick === b.entryTick
    : b.kind === 'resume' && a.soldierId === b.soldierId && a.resumeTick === b.resumeTick;
}

export function canJoinRun(current: number, entry: number): boolean {
  const delta = entry - current;
  return delta >= JOIN_MIN && delta <= JOIN_MAX;
}

export function rebuildPartyHistory(
  resolver: ResolveRunner,
  map: MapDef,
  tuning: Tuning,
  prior: MissionState,
): Promise<{ state: MissionState; frames: TapeFrame[] }> {
  const tape: TapeFrame[] = [];
  return new Promise((resolve, reject) => {
    resolver.start(
      {
        mapId: map.id,
        map,
        tuning,
        soldiers: prior.soldiers,
        attempt: prior.attemptCount,
        from: null,
      },
      {
        onProgress: (_obs, _snaps, frames) => tape.push(...frames),
        onDone: (obs, _snaps, frames) => {
          const state: MissionState = {
            ...prior,
            lanes: applyObservation([], prior.soldiers, obs).lanes,
            captureTruth: applyCaptureObservation([], obs).captures,
            lossTruth: applyLossObservation(undefined, obs),
          };
          if (obs.missionComplete) {
            state.completed = {
              attempt: state.attemptCount,
              tick: obs.missionComplete.tick,
              bySoldierId: obs.missionComplete.bySoldierId,
            };
          }
          tape.push(...frames);
          resolve({ state, frames: tape });
        },
        onError: (error) => reject(new Error(error)),
      },
    );
  });
}

export interface BattleRoom {
  readonly seat: BattleSeat | undefined;
  readonly paired: boolean;
  readonly local?: boolean;
  readonly localClock?: LocalBattleClock;
  readonly members?: readonly BattleSeat[];
  watch(fn: () => void): () => void;
  subscribe(fn: (message: Envelope & { sender?: BattleSeat }) => void): () => void;
  connect(): void;
  send(scope: string, type: string, data?: unknown): void;
  sendLocalInput?(scope: string, data: unknown): void;
  sendPacked(scope: string, type: string, data: unknown): Promise<void>;
}

export class BattleParty {
  private state: MissionState;
  private histories = new Map<number, MissionState>();
  private picks = new Map<BattleSeat, SpawnPick>();
  private active = new Map<BattleSeat, Activity>();
  private activities = new Map<number, Activity>();
  private starts = new Map<number, number>();
  private serial = 0;
  private soldier = new Map<BattleSeat, number>();
  private hostBusy = false;
  private present = new Set<BattleSeat>();
  private helloSent = false;
  private commits = Promise.resolve();
  private unsubscribe: () => void;
  private unwatch: () => void;
  private localPick = false;
  private hooks?: BattlePartyHooks;

  constructor(
    readonly room: BattleRoom,
    private readonly scope: string,
    private readonly map: MapDef,
    private readonly tuning: Tuning,
    private readonly resolver: ResolveRunner,
  ) {
    this.state = emptyMission(map.id, map.rev);
    this.histories.set(0, this.state);
    this.unsubscribe = room.subscribe((msg) => {
      if (msg.scope === scope)
        this.receive(msg.type, msg.data, msg.sender ?? (this.seat === 'host' ? 'guest' : 'host'));
    });
    this.unwatch = room.watch(() => this.presence());
    room.connect();
  }

  attach(hooks: BattlePartyHooks): void {
    this.hooks = hooks;
    hooks.history(this.state);
    this.presence();
  }

  dispose(): void {
    this.room.localClock?.unregister(this.seat);
    this.unsubscribe();
    this.unwatch();
    this.hooks = undefined;
  }

  get seat(): BattleSeat {
    return this.room.seat!;
  }
  get local(): boolean {
    return this.room.local === true;
  }
  private get members(): readonly BattleSeat[] {
    return this.room.members ?? BATTLE_SEATS.slice(0, 2);
  }
  get waiting(): boolean {
    return this.localPick;
  }
  get ready(): boolean {
    return (
      this.room.paired &&
      (this.seat === 'host'
        ? this.members.every((seat) => seat === 'host' || this.present.has(seat))
        : this.present.has('host'))
    );
  }

  get teammateTick(): number | null {
    const peer = [...this.active.values()].find((activity) => activity.plan.seat !== this.seat);
    return peer?.samples.at(-1)?.tick ?? null;
  }

  owns(id: string, seat = this.seat): boolean {
    const n = Number(id.slice(1));
    return (n - 1) % this.members.length === this.members.indexOf(seat);
  }

  choose(option: SpawnOption, role: RoleId): void {
    if (this.localPick || this.active.has(this.seat) || !this.ready) return;
    this.localPick = true;
    const pick = { option, role };
    if (this.seat === 'host') this.select('host', pick);
    else this.room.send(this.scope, 'pick', pick);
  }

  private presence(): void {
    if (!this.room.paired) {
      this.present.clear();
      this.helloSent = false;
      this.localPick = false;
      this.picks.clear();
    } else if (this.hooks && !this.helloSent) {
      this.helloSent = true;
      this.room.send(this.scope, 'hello');
    }
  }

  private receive(type: string, data: unknown, sender: BattleSeat): void {
    if (!this.members.includes(sender) || sender === this.seat) return;
    switch (type) {
      case 'hello':
        this.present.add(sender);
        this.room.send(this.scope, 'welcome');
        break;
      case 'welcome':
        this.present.add(sender);
        break;
      case 'pick':
        if (this.seat === 'host') this.select(sender, data as SpawnPick);
        break;
      case 'grant':
        if (this.seat !== 'host' && sender === 'host') this.grant(data as Plan[]);
        break;
      case 'prepared':
        if (this.seat === 'host') this.prepared(sender, Number(data));
        break;
      case 'start':
        if (this.seat !== 'host' && sender === 'host') this.start(Number(data));
        break;
      case 'input': {
        const packet = data as { id: number; sample: Sample };
        this.sample(sender, packet.id, packet.sample);
        break;
      }
      case 'finish':
        if (this.seat === 'host') this.finish(sender, data as Finished);
        break;
      case 'end':
        if (this.seat !== 'host' && sender === 'host') {
          const end = data as Finished;
          const activity = this.activities.get(end.id);
          if (activity) this.markEnded(activity, end.tick);
        }
        break;
      case 'history':
        if (this.seat !== 'host' && sender === 'host') this.acceptHistory(data as MissionState);
        break;
      case 'repick':
        if (this.seat !== 'host' && sender === 'host' && (!data || data === this.seat))
          this.repick();
        break;
    }
  }

  private options(state: MissionState): SpawnOption[] {
    return deriveSpawnOptions(
      this.map,
      state.soldiers,
      state.lanes,
      spawnRules(this.tuning),
      state.captureTruth ?? [],
      state.lossTruth,
    );
  }

  private select(seat: BattleSeat, pick: SpawnPick): void {
    if (this.active.has(seat) || !pick?.option) return;
    this.picks.set(seat, pick);
    this.schedule();
  }

  private schedule(): void {
    if (!this.room.paired || this.hostBusy || this.state.completed) return;
    const ready = this.members.filter((seat) => this.picks.has(seat));
    if (!ready.length || (!this.active.size && ready.length !== this.members.length)) return;

    const options = this.options(this.state);
    for (const seat of ready) {
      const pick = this.picks.get(seat)!;
      const option = pick.option;
      if (
        !options.some((allowed) => sameSpawn(option, allowed)) ||
        (option.kind === 'resume' && !this.owns(option.soldierId, seat))
      ) {
        this.picks.delete(seat);
        if (seat === 'host') this.repick();
        else this.room.send(this.scope, 'repick', seat);
        return;
      }
    }

    const group = ++this.serial;
    const together = ready.length > 1;
    const common =
      together &&
      ready.every(
        (seat) =>
          spawnTick(this.picks.get(seat)!.option) === spawnTick(this.picks.get(ready[0]!)!.option),
      );
    const plans = ready.map((seat): Plan => {
      const pick = this.picks.get(seat)!;
      this.picks.delete(seat);
      const other = [...this.active.values()].find(
        ({ plan, samples }) =>
          plan.seat !== seat &&
          samples.length &&
          canJoinRun(samples.at(-1)!.tick, spawnTick(pick.option)),
      );
      const base = other && this.histories.get(other.plan.revision);
      const at = other?.samples.at(-1)?.tick;
      const join =
        !!base &&
        at !== undefined &&
        canJoinRun(at, spawnTick(pick.option)) &&
        this.options(base).some(
          (o) =>
            sameSpawn(o, pick.option) ||
            (o.kind === 'new' &&
              pick.option.kind === 'new' &&
              o.spawnPointId === pick.option.spawnPointId &&
              o.entryTick <= pick.option.entryTick),
        );
      const id = ++this.serial;
      const option = pick.option;
      const live: LiveSpec =
        option.kind === 'new'
          ? {
              mode: 'new',
              soldierId: this.allocateSoldier(seat),
              spawnPointId: option.spawnPointId,
              entryTick: option.entryTick,
              roleId: pick.role,
            }
          : { mode: 'resume', soldierId: option.soldierId, controlFromTick: option.resumeTick };
      return {
        id,
        group,
        seat,
        option,
        live,
        together,
        join,
        branch: join ? other!.plan.branch : common ? group : id,
        revision: join ? other!.plan.revision : this.state.attemptCount,
      };
    });
    this.room.send(this.scope, 'grant', plans);
    this.grant(plans);
  }

  private allocateSoldier(seat: BattleSeat): string {
    const id = this.soldier.get(seat) ?? this.members.indexOf(seat) + 1;
    this.soldier.set(seat, id + this.members.length);
    return `S${id}`;
  }

  private grant(plans: Plan[]): void {
    for (const plan of plans) {
      const activity = { plan, samples: [], ready: false };
      this.active.set(plan.seat, activity);
      this.activities.set(plan.id, activity);
    }
    const own = plans.find((plan) => plan.seat === this.seat);
    if (!own) return;
    const history = this.histories.get(own.revision);
    if (!history) {
      // A compressed history packet is sent before any grant that depends on it.
      throw new Error('Missing shared history for deployment');
    }
    this.localPick = false;
    let last: Sample | undefined;
    this.hooks?.deploy({
      option: own.option,
      live: own.live,
      history,
      together: own.together,
      branch: own.branch,
      seat: own.seat,
      localClock: this.room.localClock,
      simulation: {
        companions: () =>
          this.othersOnBranch(own).map(({ plan, end }) => ({ live: plan.live, until: end })),
        input: (id, tick) => {
          const activity = this.othersOnBranch(own).find(
            (item) =>
              item.plan.live.soldierId === id &&
              spawnTick(item.plan.option) <= tick &&
              (item.end === undefined || tick < item.end),
          );
          return activity && inputAt(activity.samples, tick);
        },
      },
      canStart: () => performance.now() >= (this.starts.get(own.group) ?? Infinity),
      catchUpTo: () => {
        if (!own.join) return null;
        const tick = this.othersOnBranch(own)
          .find((item) => item.end === undefined)
          ?.samples.at(-1)?.tick;
        return tick === undefined ? null : Math.min(tick, spawnTick(own.option));
      },
      prepared: () => {
        if (this.seat === 'host') this.prepared('host', own.id);
        else this.room.send(this.scope, 'prepared', own.id);
      },
      input: (tick, input) => {
        if (this.room.sendLocalInput) {
          const sample = { tick, input };
          this.sample(this.seat, own.id, sample);
          this.room.sendLocalInput(this.scope, { id: own.id, sample });
        }
        if (
          last &&
          tick - last.tick < INPUT_INTERVAL &&
          !input.emote &&
          input.fire === last.input.fire &&
          input.interact === last.input.interact &&
          input.stance === last.input.stance &&
          input.swap === last.input.swap
        )
          return;
        last = { tick, input };
        this.sample(this.seat, own.id, last);
        this.room.send(this.scope, 'input', { id: own.id, sample: last });
      },
      finish: (tick, segment) => {
        this.room.localClock?.unregister(own.seat);
        const msg: Finished = {
          id: own.id,
          tick,
          segment: segment ? encodeSegment(segment) : null,
        };
        if (this.seat === 'host') this.finish('host', msg);
        else {
          const activity = this.activities.get(own.id);
          if (activity) this.markEnded(activity, tick);
          void this.room.sendPacked(this.scope, 'finish', msg);
        }
      },
    });
  }

  private othersOnBranch(own: Plan): Activity[] {
    return [...this.activities.values()].filter(
      ({ plan }) => plan.branch === own.branch && plan.seat !== own.seat,
    );
  }

  private sample(seat: BattleSeat, id: number, sample: Sample): void {
    const activity = this.activities.get(id);
    if (
      !activity ||
      activity.plan.seat !== seat ||
      activity.end !== undefined ||
      !sample?.input ||
      !Number.isSafeInteger(sample.tick) ||
      sample.tick > MAX_TICK ||
      sample.tick < spawnTick(activity.plan.option) ||
      sample.tick <= (activity.samples.at(-1)?.tick ?? -1)
    )
      return;
    const { input } = sample;
    if (
      !input.move ||
      !Number.isFinite(input.move.x) ||
      !Number.isFinite(input.move.y) ||
      !Number.isFinite(input.aim)
    )
      return;
    activity.samples.push(sample);
  }

  private prepared(seat: BattleSeat, id: number): void {
    const activity = this.active.get(seat);
    if (!activity || activity.plan.id !== id) return;
    activity.ready = true;
    const group = activity.plan.group;
    const members = [...this.active.values()].filter((item) => item.plan.group === group);
    if (!members.every((item) => item.ready) || this.starts.has(group)) return;
    this.room.send(this.scope, 'start', group);
    this.start(group);
  }

  private start(group: number): void {
    this.starts.set(group, performance.now() + 220);
  }

  private finish(seat: BattleSeat, msg: Finished): void {
    const activity = this.active.get(seat);
    if (
      !activity ||
      !msg ||
      activity.plan.id !== msg.id ||
      !Number.isSafeInteger(msg.tick) ||
      msg.tick > MAX_TICK
    )
      return;
    this.markEnded(activity, msg.tick);
    const remaining = [...this.active.values()].find(
      (item) => item.plan.group === activity.plan.group,
    );
    if (remaining?.ready) this.prepared(remaining.plan.seat, remaining.plan.id);
    this.room.send(this.scope, 'end', { id: msg.id, tick: msg.tick });
    if (!msg.segment) {
      this.schedule();
      return;
    }
    this.hostBusy = true;
    const { live } = activity.plan;
    this.commits = this.commits
      .then(async () => {
        if (this.state.completed) return;
        const segment = decodeSegment(msg.segment!);
        const expectedStart =
          live.mode === 'new'
            ? live.entryTick
            : recordedTo(this.state.soldiers.find((item) => item.id === live.soldierId)!) + 1;
        if (
          segment.startTick !== expectedStart ||
          segment.endTick > msg.tick ||
          segment.endTick > MAX_TICK
        )
          return;
        const state = {
          ...this.state,
          attemptCount: this.state.attemptCount + 1,
          soldiers: addSegment(this.state.soldiers, live, segment),
        };
        const resolved = await rebuildPartyHistory(this.resolver, this.map, this.tuning, state);
        await this.room.sendPacked(this.scope, 'history', resolved.state);
        this.acceptHistory(resolved.state, resolved.frames);
      })
      .catch((error) => console.error('Shared history could not be resolved', error));
    const pending = this.commits;
    void pending.then(() => {
      if (pending === this.commits) {
        this.hostBusy = false;
        this.schedule();
      }
    });
  }

  private markEnded(activity: Activity, tick: number): void {
    activity.end = tick;
    if (this.active.get(activity.plan.seat) === activity) this.active.delete(activity.plan.seat);
  }

  private acceptHistory(state: MissionState, frames?: TapeFrame[]): void {
    if (state?.missionId !== this.map.id || state.attemptCount <= this.state.attemptCount) return;
    this.state = state;
    this.histories.set(state.attemptCount, state);
    const branches = new Set([...this.active.values()].map(({ plan }) => plan.branch));
    const revisions = new Set([
      state.attemptCount,
      ...[...this.active.values()].map(({ plan }) => plan.revision),
    ]);
    for (const key of this.histories.keys()) if (!revisions.has(key)) this.histories.delete(key);
    for (const [key, { plan }] of this.activities)
      if (!branches.has(plan.branch)) {
        this.activities.delete(key);
        this.starts.delete(plan.group);
      }
    this.hooks?.history(state, frames);
  }

  private repick(): void {
    this.localPick = false;
  }
}

interface Finished {
  id: number;
  tick: number;
  segment: string | null;
}

export function inputAt(samples: readonly Sample[], tick: number): SoldierInput | undefined {
  let lo = 0;
  let hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid]!.tick <= tick) lo = mid + 1;
    else hi = mid;
  }
  const sample = samples[lo - 1];
  if (!sample || tick - sample.tick > INPUT_TIMEOUT) return undefined;
  return sample.tick === tick ? sample.input : { ...sample.input, emote: undefined };
}

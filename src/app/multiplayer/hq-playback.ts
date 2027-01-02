import { hasLightCannon } from '../../content/gun-stats';
import { HUB_H, HUB_W } from '../../content/hub';
import { isRoleId } from '../../content/roles';
import type { EmoteId, ShotWeapon } from '../../contracts/mission';
import { fireGun } from '../../sim/combat/guns';
import { sprayFlame } from '../../sim/combat/flame';
import { lerp, wrapAngle } from '../../sim/core/vec';
import { throwGrenade } from '../../sim/entities/grenade';
import { launchRocket } from '../../sim/entities/rocket';
import { emit, type World } from '../../sim/state';
import type { SoldierView, WorldView } from '../../sim/view';

export const HQ_TEAMMATE_ID = 'party-hq-teammate';
export const HQ_SAMPLE_TICKS = 6; // 10 poses per second in a 60 Hz sim.
const PLAYBACK_DELAY_MS = 140; // One sample interval plus room for ordinary jitter.
const MAX_CONTINUOUS_STEP = 180; // A teleport or respawn is a cut.
const MAX_BUFFERED_SAMPLES = 32;
const MAX_ACTION_AGE_MS = 250; // Skip old effects when a background tab wakes.
const MAX_ACTIONS = 48;
const EMOTE_IDS: ReadonlySet<string> = new Set<EmoteId>([
  'countdown',
  'cover',
  'hold',
  'medic',
  'move',
  'ready',
]);
const WEAPONS: readonly ShotWeapon[] = [
  'rifle',
  'mg',
  'pistol',
  'sniper',
  'shotgun',
  'rocket',
  'shell',
  'flame',
];

type Pose = Pick<
  SoldierView,
  'x' | 'y' | 'facing' | 'alive' | 'hp' | 'maxHp' | 'roleId' | 'turret' | 'deathDirection' | 'climb'
>;

export type HqAction =
  | { kind: 'shot'; x: number; y: number; angle: number; weapon: ShotWeapon }
  | { kind: 'throw'; x: number; y: number; angle: number; distance: number; molotov?: true }
  | { kind: 'emote'; emote: EmoteId };

interface Sample {
  pose: Pose;
  actions: HqAction[];
}

export function hqSample(view: WorldView, own: SoldierView): Sample {
  const { x, y, facing, alive, hp, maxHp, roleId, turret, deathDirection, climb } = own;
  const actions: HqAction[] = [];
  for (const event of view.events) {
    if (!('by' in event) || event.by !== own.id) continue;
    if (event.kind === 'shotFired' || event.kind === 'rocketLaunched') {
      actions.push({
        kind: 'shot',
        x: event.fromX,
        y: event.fromY,
        angle: event.angle,
        weapon:
          event.kind === 'shotFired' ? (event.weapon ?? 'rifle') : event.shell ? 'shell' : 'rocket',
      });
    } else if (event.kind === 'flameSprayed') {
      const { fromX, fromY, angle } = event;
      actions.push({ kind: 'shot', x: fromX, y: fromY, angle, weapon: 'flame' });
    } else if (event.kind === 'grenadeThrown') {
      actions.push({
        kind: 'throw',
        x: event.fromX,
        y: event.fromY,
        angle: event.angle,
        distance: event.distance,
        ...(event.molotov ? { molotov: true as const } : {}),
      });
    } else if (event.kind === 'emote') {
      actions.push({ kind: 'emote', emote: event.emote });
    }
  }
  return {
    pose: { x, y, facing, alive, hp, maxHp, roleId, turret, deathDirection, climb },
    actions: actions.slice(0, MAX_ACTIONS),
  };
}

function inHq(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= HUB_W && y >= 0 && y <= HUB_H;
}

function isAction(data: unknown): data is HqAction {
  if (data === null || typeof data !== 'object') return false;
  const action = data as HqAction;
  if (action.kind === 'emote') {
    return typeof action.emote === 'string' && EMOTE_IDS.has(action.emote);
  }
  if (action.kind !== 'shot' && action.kind !== 'throw') return false;
  if (!inHq(action.x, action.y) || !Number.isFinite(action.angle)) return false;
  if (action.kind === 'shot') return WEAPONS.includes(action.weapon);
  return Number.isFinite(action.distance) && action.distance >= 0 && action.distance <= HUB_W;
}

function readSample(data: unknown): Sample | undefined {
  if (data === null || typeof data !== 'object') return;
  const { pose, actions } = data as Sample;
  if (
    !pose ||
    !inHq(pose.x, pose.y) ||
    !Number.isFinite(pose.facing) ||
    typeof pose.alive !== 'boolean' ||
    !Number.isFinite(pose.hp) ||
    !Number.isFinite(pose.maxHp) ||
    pose.maxHp <= 0 ||
    (pose.roleId !== undefined && !isRoleId(pose.roleId)) ||
    (pose.turret !== undefined && !Number.isFinite(pose.turret)) ||
    (pose.deathDirection !== undefined && !Number.isFinite(pose.deathDirection)) ||
    (pose.climb !== undefined && (!Number.isFinite(pose.climb) || pose.climb < 0 || pose.climb > 1))
  )
    return;
  const { x, y, facing, alive, hp, maxHp, roleId, turret, deathDirection, climb } = pose;
  return {
    pose: { x, y, facing, alive, hp, maxHp, roleId, turret, deathDirection, climb },
    actions: Array.isArray(actions) ? actions.slice(0, MAX_ACTIONS).filter(isAction) : [],
  };
}

interface Received extends Sample {
  at: number;
}

/** A short interpolation buffer for an HQ teammate. It never predicts motion through walls. */
export class HqPlayback {
  private readonly queue: Received[] = [];
  private current?: Received;

  clear(): void {
    this.queue.length = 0;
    this.current = undefined;
  }

  receive(data: unknown, now: number): void {
    const sample = readSample(data);
    if (!sample) return;
    this.queue.push({ ...sample, at: now });
    if (this.queue.length > MAX_BUFFERED_SAMPLES) this.queue.shift();
  }

  step(now: number): { soldier: SoldierView | null; actions: HqAction[] } {
    const time = now - PLAYBACK_DELAY_MS;
    const actions: HqAction[] = [];
    while (this.queue[0] && this.queue[0].at <= time) {
      this.current = this.queue.shift()!;
      if (time - this.current.at <= MAX_ACTION_AGE_MS) actions.push(...this.current.actions);
    }
    const first = this.current ?? this.queue[0];
    if (!first) return { soldier: null, actions };
    const { pose } = first;
    const next = this.queue[0];
    let interpolated = pose;
    if (
      next &&
      time > first.at &&
      pose.alive &&
      next.pose.alive &&
      Math.hypot(next.pose.x - pose.x, next.pose.y - pose.y) < MAX_CONTINUOUS_STEP
    ) {
      const ratio = (time - first.at) / (next.at - first.at);
      const angle = (from: number, to: number) => from + wrapAngle(to - from) * ratio;
      interpolated = {
        ...pose,
        ...lerp(pose, next.pose, ratio),
        facing: angle(pose.facing, next.pose.facing),
        ...(pose.turret !== undefined && next.pose.turret !== undefined
          ? { turret: angle(pose.turret, next.pose.turret) }
          : {}),
      };
    }
    return {
      soldier: {
        ...interpolated,
        kind: 'soldier',
        id: HQ_TEAMMATE_ID,
        ordinal: 0,
        role: 'echo',
        teammate: true,
        leadIn: false,
      },
      actions,
    };
  }
}

/** Re-create the teammate's shots in this copy of the range using the normal combat sim. */
export function playHqActions(world: World, actions: readonly HqAction[]): void {
  let pellet = 0;
  for (const action of actions) {
    if (action.kind === 'emote') {
      emit(world, {
        kind: 'emote',
        tick: world.state.tick,
        by: HQ_TEAMMATE_ID,
        emote: action.emote,
      });
    } else if (action.kind === 'throw') {
      const kind = action.molotov === true ? 'molotov' : 'grenade';
      throwGrenade(world, HQ_TEAMMATE_ID, action, action.angle, action.distance, kind);
    } else if (action.weapon === 'flame') {
      const mate = world.state.soldiers.find((s) => s.id === HQ_TEAMMATE_ID);
      if (mate) sprayFlame(world, mate, action.angle);
    } else if (action.weapon === 'rocket' || action.weapon === 'shell') {
      const mate = world.state.soldiers.find((s) => s.id === HQ_TEAMMATE_ID);
      launchRocket(
        world,
        HQ_TEAMMATE_ID,
        action,
        action.angle,
        'player',
        action.weapon,
        hasLightCannon(mate?.roleId) ? 'light' : undefined,
      );
    } else {
      fireGun(
        world,
        HQ_TEAMMATE_ID,
        action,
        action.angle,
        action.weapon,
        'player',
        action.weapon === 'shotgun' ? pellet++ : undefined,
        world.state.soldiers.find((s) => s.id === HQ_TEAMMATE_ID),
      );
    }
  }
}

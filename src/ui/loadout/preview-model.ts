/**
 * The soldier or vehicle on show in the loadout screen: a private little battle with only him in it, so what
 * he does with his guns (rate of fire, spread, reloading, settling in) is what they do in the
 * game. Pure: `soldier-preview.ts` draws it.
 */
import { baseRole, roleDef } from '../../content/roles';
import type { StringKey } from '../../content/strings';
import type { Tuning } from '../../content/tuning';
import { parseKit, vehicleOf, weaponDef } from '../../content/loadouts';
import type { RoleId } from '../../contracts/mission';
import { secondsToTicks } from '../../sim/core/time';
import type { SimEvent } from '../../sim/events';
import { createWorld, getSoldier, getView, spawnSoldier, step } from '../../sim/sim';
import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import type { SoldierView, WorldView } from '../../sim/view';
import type { MapDef } from '../../sim/world/map';

export type Hand = 'gun' | 'sidearm';
export type ActId = 'stand' | 'move' | 'sprint' | 'prone' | 'crawl' | 'setUp' | 'park' | 'drive';
export interface Act {
  id: ActId;
  hand: Hand;
}

export const ACT_NAME: Record<ActId, StringKey> = {
  stand: 'kit.act.stand',
  move: 'kit.act.move',
  sprint: 'kit.act.sprint',
  prone: 'kit.act.prone',
  crawl: 'kit.act.crawl',
  setUp: 'kit.act.setUp',
  park: 'kit.act.park',
  drive: 'kit.act.drive',
};

const START_X = 1000;
/** He is put back this far before he runs out of field. A whole number of ground stripes. */
export const LAP = 2640;
const FIELD: MapDef = {
  id: 'loadout-preview',
  nameKey: 'kit.title',
  width: 6000,
  height: 1200,
  walls: [],
  water: [],
  spawnPoints: [
    {
      id: 'here',
      nameKey: 'kit.title',
      position: { x: START_X, y: 600 },
      facing: 0,
      kind: 'initial',
    },
  ],
};

/** He shoots in bursts, and changes magazines after a few if the gun hasn't run dry by then. */
const BURST_SECONDS = 1; // TUNE
const PAUSE_SECONDS = 0.7; // TUNE
const BURSTS = 3; // TUNE
/** How far a vehicle's gun swings either way, in radians. */
const SWEEP = 0.5; // TUNE

/** What this soldier can really do, in the order taps go through it. */
export function actsOf(roleId: RoleId, hand: Hand): Act[] {
  const kit = parseKit(roleId);
  const weapon = roleDef(roleId).weapon;
  const sidearm = !!kit?.sidearm && !!weaponDef(kit.weapon).sidearm && kit.weapon !== 'shield';
  const on = (of: Hand, ...ids: ActId[]): Act[] => ids.map((id) => ({ id, hand: of }));
  if (vehicleOf(roleId)) return on('gun', 'park', 'drive');
  // A Mortar is only for lobbing: on the move he has the sidearm out.
  if (baseRole(roleId) === 'mortar')
    return [...on('gun', 'setUp'), ...on('sidearm', 'stand', 'move', 'sprint')];
  if (weapon === 'sniper')
    return on(sidearm ? hand : 'gun', 'stand', 'move', 'sprint', 'prone', 'crawl');
  if (weapon === 'mg') return on('gun', 'stand', 'move', 'sprint', 'setUp');
  return on('gun', 'stand', 'move', 'sprint');
}

export class PreviewModel {
  private world;
  private readonly id;
  private acts: Act[];
  private at = 0;
  /** Ticks since the act began. */
  private ticks = 0;
  private bursts = 0;
  view: WorldView;
  previous: WorldView;

  constructor(
    readonly roleId: RoleId,
    tuning: Tuning,
    start?: Act,
  ) {
    this.world = createWorld(FIELD, tuning);
    this.id = spawnSoldier(this.world, 'here', { roleId, controllable: true });
    this.acts = actsOf(roleId, start?.hand ?? 'gun');
    this.at = Math.max(
      0,
      this.acts.findIndex((a) => a.id === start?.id && a.hand === start.hand),
    );
    this.view = this.previous = getView(this.world);
  }

  get act(): Act {
    return this.acts[this.at]!;
  }

  get soldier(): SoldierView {
    return this.view.soldiers[0]!;
  }

  next(): void {
    this.go((this.at + 1) % this.acts.length);
  }

  /** Show this gun, still doing the same thing if he can with it. */
  hold(hand: Hand): void {
    const now = this.act;
    if (now.hand === hand) return;
    this.acts = actsOf(this.roleId, hand);
    const same = this.acts.findIndex((a) => a.hand === hand && a.id === now.id);
    this.go(
      same >= 0
        ? same
        : Math.max(
            0,
            this.acts.findIndex((a) => a.hand === hand),
          ),
    );
  }

  private go(at: number): void {
    this.at = at;
    this.ticks = 0;
    this.bursts = 0;
  }

  /** One tick. Returns what happened, for flashes and his arms. */
  step(): readonly SimEvent[] {
    const s = getSoldier(this.world, this.id)!;
    // This world is ours alone, so he can be carried back to run the same stretch again.
    if (s.x > START_X + LAP) {
      s.x -= LAP;
      for (const b of this.world.state.bullets ?? []) b.x -= LAP;
      this.view = getView(this.world);
    }
    this.previous = this.view;
    const events = step(this.world, new Map([[this.id, this.input()]])).slice();
    this.view = getView(this.world);
    this.ticks++;
    return events;
  }

  private input(): SoldierInput {
    const { id, hand } = this.act;
    const s = getSoldier(this.world, this.id)!;
    const manual = { ...IDLE_INPUT, autoStance: false, autoWeapon: false, aimDistance: 400 };
    // Buttons count when pressed, so press on even ticks only.
    const press = this.world.state.tick % 2 === 0;

    const lies = id === 'prone' || id === 'crawl';
    const wants = lies || id === 'setUp';
    if (wants !== (s.stance !== undefined)) return { ...manual, stance: press };
    if (wants && s.settled === undefined) return manual;
    const swaps = roleDef(this.roleId).weapon === 'sniper';
    if (swaps && !!s.sidearm !== (hand === 'sidearm')) return { ...manual, swap: press };

    const moves = id === 'move' || id === 'sprint' || id === 'crawl' || id === 'drive';
    const cycle = secondsToTicks(BURST_SECONDS + PAUSE_SECONDS);
    const pause = secondsToTicks(PAUSE_SECONDS);
    const now = this.ticks % cycle;
    // Crawling and shooting don't go together to look at: he stops for it.
    const shoots = id !== 'sprint' && now >= pause && s.reload === undefined;
    if (now === cycle - 1) this.bursts++;
    const reload = this.bursts >= BURSTS;
    if (reload && press) this.bursts = 0;
    return {
      ...manual,
      // A vehicle's gun looks around: that it turns on its own is half the point.
      ...(vehicleOf(this.roleId) ? { aim: Math.sin(this.ticks / 75) * SWEEP } : {}),
      move: moves && !(id === 'crawl' && shoots) ? { x: 1, y: 0 } : IDLE_INPUT.move,
      sprint: id === 'sprint',
      fire: shoots && !reload,
      reload: reload && press,
    };
  }
}

/**
 * [D256] An HQ area you walk around (Mission Command, Records, the R&D Lab): its map is an editor
 * scenario (`content/hq/`), you are a basic Rifleman at its spawn, and you get back up where you
 * started. In Mission Command, picking a mission or the campaign opens the door to the truck;
 * climbing into its bed starts a countdown (everyone in a party must be in), stepping out resets
 * it, and when it runs out you're on board.
 *
 * No Phaser here: the battle scene drives it as a SessionDriver, tests drive it headless.
 */
import { MISSION_DOOR_ID } from '../content/hq-stations';
import { withTuning, type Tuning } from '../content/tuning';
import { secondsToTicks } from '../sim/core/time';
import type { Vec2 } from '../sim/core/vec';
import {
  createWorld,
  getSoldier,
  getView,
  resetSoldier,
  setGateOpen,
  spawnSoldier,
  step,
  type SoldierId,
  type SoldierInput,
  type World,
} from '../sim/sim';
import type { WorldView } from '../sim/view';
import type { MapDef, Rect } from '../sim/world/map';
import type { SessionDriver } from '../render/phaser/services';
import { playHqActions, type HqAction } from './multiplayer/hq-playback';

/** Seconds before you get back up. */
export const AREA_RESPAWN_S = 1; // TUNE
/** The truck ride: how far north it drives (world units) and how long that takes. */
export const TRUCK_DRIVE = { distance: 1400, seconds: 2.2 }; // TUNE
/** Seconds everyone must be in the truck's bed before it goes. */
export const TRUCK_BOARD_S = 5; // TUNE

/** A party's side of the truck: tell teammates you're in, and how many of them are. */
export interface TruckCrew {
  inBed(on: boolean): void;
  teammates(): { ready: number; total: number };
}

/** What the truck shows: who's in, and the seconds left once everyone is. */
export interface TruckStatus {
  ready: number;
  total: number;
  /** Whole seconds left, counting down; null while someone is missing. */
  seconds: number | null;
}

/** HQ areas run without the AI and without money. */
export function areaTuning(base: Tuning): Tuning {
  return withTuning(base, {
    ai: { enabled: false },
    economy: { enabled: false },
    vision: { enabled: false }, // no fog of war at home
  });
}

/** The truck's bed: where you climb in (its station rect). */
export function truckRect(map: MapDef): Rect | null {
  return map.stations?.find((s) => s.station === 'truck')?.rect ?? null;
}

export class AreaDriver implements SessionDriver {
  readonly world: World;
  readonly liveId: SoldierId;
  cameraHome: Vec2;
  ended = false;
  /** In the truck's bed: no input; you ride along when it drives off. */
  boarded = false;
  /** How far north the truck has driven (world units). */
  truckOffset = 0;
  private driving: { tick: number; done: () => void } | null = null;
  /** In the bed (not yet on board), and for how long everyone has been. */
  inBed = false;
  private bedTicks = 0;
  doorOpen = false;
  private current: WorldView;
  private readonly home: { position: Vec2; facing: number };

  constructor(
    readonly map: MapDef,
    base: Tuning,
    private readonly onBoard: () => void,
    private readonly canBoard: () => boolean = () => true,
    private readonly crew: TruckCrew | null = null,
    /** [D257] Walked in from a neighbouring area: start here instead of the spawn. */
    start?: Vec2,
  ) {
    this.world = createWorld(map, areaTuning(base));
    const sp = map.spawnPoints.find((s) => s.kind === 'initial') ?? map.spawnPoints[0]!;
    this.home = { position: { ...sp.position }, facing: sp.facing };
    this.cameraHome = { ...sp.position };
    this.liveId = spawnSoldier(this.world, sp.id, { roleId: 'rifleman' });
    if (start) {
      resetSoldier(this.world, this.liveId, { position: { ...start }, facing: sp.facing });
      this.cameraHome = { ...start };
    }
    this.current = getView(this.world);
  }

  get willHonorInput(): boolean {
    return !this.boarded && !this.ended;
  }

  /** A mission or the campaign was picked: the door to the truck opens. */
  openDoor(): void {
    if (this.doorOpen) return;
    this.doorOpen = true;
    if ((this.map.gates ?? []).some((g) => g.id === MISSION_DOOR_ID)) {
      setGateOpen(this.world, MISSION_DOOR_ID, true);
    }
  }

  step(input: SoldierInput, teammateActions: readonly HqAction[] = []): boolean {
    if (this.ended) return false;
    const w = this.world;
    step(
      w,
      new Map([
        [this.liveId, this.boarded ? { ...input, move: { x: 0, y: 0 }, fire: false } : input],
      ]),
      teammateActions.length
        ? { afterMovement: () => playHqActions(w, teammateActions) }
        : undefined,
    );
    const me = getSoldier(w, this.liveId)!;
    if (!me.alive && me.deathTick !== null) {
      if (w.state.tick - me.deathTick >= secondsToTicks(AREA_RESPAWN_S)) {
        resetSoldier(w, this.liveId, { ...this.home });
      }
    }
    const bed = truckRect(this.map);
    if (this.boarded && bed) {
      // Riding in the bed: the truck carries you (and the camera) north.
      if (this.driving) {
        const t = Math.min(
          1,
          (w.state.tick - this.driving.tick) / secondsToTicks(TRUCK_DRIVE.seconds),
        );
        this.truckOffset = TRUCK_DRIVE.distance * t * t;
        if (t >= 1) {
          const done = this.driving.done;
          this.driving = null;
          this.ended = true;
          done();
        }
      }
      resetSoldier(w, this.liveId, {
        position: { x: bed.x + bed.w / 2, y: bed.y + bed.h * 0.65 - this.truckOffset },
        facing: -Math.PI / 2,
      });
    } else {
      const inside =
        me.alive &&
        this.doorOpen &&
        this.canBoard() &&
        !!bed &&
        me.x >= bed.x &&
        me.x <= bed.x + bed.w &&
        me.y >= bed.y &&
        me.y <= bed.y + bed.h;
      if (inside !== this.inBed) {
        this.inBed = inside;
        this.crew?.inBed(inside);
      }
      const status = this.truckStatus();
      this.bedTicks = status && status.ready === status.total ? this.bedTicks + 1 : 0;
      if (this.bedTicks >= secondsToTicks(TRUCK_BOARD_S)) {
        this.boarded = true;
        this.onBoard();
      }
    }
    this.current = getView(w);
    return true;
  }

  /** The truck drives off north with you in it; `done` when it's out of sight. */
  drive(done: () => void): void {
    this.boarded = true;
    if (!this.driving) this.driving = { tick: this.world.state.tick, done };
  }

  /** Who's in the truck and the countdown, while you're in its bed; null otherwise. */
  truckStatus(): TruckStatus | null {
    if (!this.inBed || this.boarded) return null;
    const mates = this.crew?.teammates() ?? { ready: 0, total: 0 };
    const ready = 1 + mates.ready;
    const total = 1 + mates.total;
    const left = secondsToTicks(TRUCK_BOARD_S) - this.bedTicks;
    return {
      ready,
      total,
      seconds: ready === total ? Math.max(1, Math.ceil(left / secondsToTicks(1))) : null,
    };
  }

  view(): WorldView {
    return this.current;
  }

  countdown(): number | null {
    return null;
  }
}

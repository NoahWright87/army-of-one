import { DEFAULT_TUNING } from '../../content/tuning';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import type { SimEvent } from '../../sim/events';
import { createWorld, getSoldier, getView, spawnSoldier, step } from '../../sim/sim';
import type { WorldView } from '../../sim/view';
import { isSpawnPointOpen } from '../../sim/world/spawn-points';
import { BATTLE_MAP } from '../battle-setup';

export type Seat = 'host' | 'guest';

export interface Life {
  id: string;
  seat: Seat;
  start: number;
  spawnId: string;
  death?: number;
}

export interface Frame {
  kind: 'frame';
  view: WorldView;
  lives: Life[];
}

export const LIFE_LIMIT = 20;

export class SharedBattle {
  readonly world = createWorld(BATTLE_MAP, DEFAULT_TUNING);
  private readonly lives: Life[] = [];
  private readonly active = new Map<Seat, Life>();
  private readonly inputs = new Map<Seat, { tick: number; value: SoldierInput }>();
  private events: SimEvent[] = [];

  deploy(seat: Seat, spawnId: string): boolean {
    const current = this.active.get(seat);
    const tick = this.world.state.tick;
    if (
      this.world.state.missionComplete ||
      (current && current.death === undefined) ||
      this.lives.filter((life) => life.seat === seat).length >= LIFE_LIMIT ||
      !isSpawnPointOpen(this.world, spawnId, tick)
    )
      return false;
    const life = { id: spawnSoldier(this.world, spawnId), seat, spawnId, start: tick };
    this.active.set(seat, life);
    this.lives.push(life);
    this.inputs.delete(seat);
    return true;
  }

  input(seat: Seat, id: string, input: SoldierInput | undefined) {
    const life = this.active.get(seat);
    if (
      !life ||
      life.id !== id ||
      life.death !== undefined ||
      !input?.move ||
      !Number.isFinite(input.move.x) ||
      !Number.isFinite(input.move.y) ||
      !Number.isFinite(input.aim)
    )
      return;

    const previous = this.inputs.get(seat);
    const tick = this.world.state.tick;
    const emote = input.emote ?? previous?.value.emote;
    this.inputs.set(seat, {
      tick,
      value: {
        move: {
          x: Math.max(-1, Math.min(1, input.move.x)),
          y: Math.max(-1, Math.min(1, input.move.y)),
        },
        aim: input.aim % (2 * Math.PI),
        aimDistance: Number.isFinite(input.aimDistance)
          ? Math.max(0, Math.min(100_000, input.aimDistance!))
          : undefined,
        fire: input.fire === true,
        interact: input.interact === true || (previous?.tick === tick && previous.value.interact),
        sprint: input.sprint === true,
        stance: input.stance === true || (previous?.tick === tick && previous.value.stance),
        swap: input.swap === true || (previous?.tick === tick && previous.value.swap),
        autoStance: input.autoStance === true,
        autoWeapon: input.autoWeapon === true,
        emote: emote === 'ready' || emote === 'hold' || emote === 'countdown' ? emote : undefined,
      },
    });
  }

  step(): boolean {
    if (this.active.size < 2 || this.world.state.missionComplete) return false;
    const inputs = new Map<string, SoldierInput>();
    for (const [seat, life] of this.active) {
      if (life.death !== undefined) continue;
      const input = this.inputs.get(seat);
      if (input && this.world.state.tick - input.tick < TICKS_PER_SECOND / 2) {
        inputs.set(life.id, input.value);
        if (input.value.emote) input.value = { ...input.value, emote: undefined };
      } else {
        inputs.set(life.id, { ...IDLE_INPUT, aim: getSoldier(this.world, life.id)!.facing });
      }
    }
    this.events.push(...step(this.world, inputs));
    for (const life of this.active.values()) {
      if (life.death === undefined && !getSoldier(this.world, life.id)?.alive) {
        life.death = this.world.state.tick;
        this.inputs.delete(life.seat);
      }
    }
    return true;
  }

  frame(seat: Seat): Frame {
    const ownId = this.active.get(seat)?.id;
    const view = getView(this.world, ownId ?? '');
    for (const soldier of view.soldiers) {
      if (soldier.id !== ownId && soldier.role === 'live') soldier.role = 'echo';
    }
    return {
      kind: 'frame',
      view: { ...view, events: this.events },
      lives: this.lives.map((life) => ({ ...life })),
    };
  }

  clearEvents() {
    this.events = [];
  }
}

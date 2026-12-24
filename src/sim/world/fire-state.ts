import type { World } from '../state';
import { fireScape, type FireScape, type FireView } from './fire-view';

/** (PHASE26) One burning cell. */
export interface FireCell {
  heat: number;
  /** Who set it (credited for what it does). */
  by?: string;
}

/** `state.fire`: plain data. Integer keys, so they iterate in ascending order. */
export interface FireState {
  /** Bumped by every change. */
  v: number;
  cells: Record<number, FireCell>;
  /** Seconds of full blaze each bush cell has fed so far. */
  fuel: Record<number, number>;
  /** Bush cells burnt away, ascending. */
  burnt: number[];
}

const views = new WeakMap<FireState, { v: number; view: FireView }>();

/** The fire as plain numbers for drawing and sight; the same object until something changes. */
export function fireView(world: World): FireView | undefined {
  const fire = world.state.fire;
  if (!fire) return undefined;
  const hit = views.get(fire);
  if (hit && hit.v === fire.v) return hit.view;
  const { cell, maxHeat, light } = world.tuning.fire;
  const heat: number[] = [];
  for (const k in fire.cells) heat.push(Number(k), Math.round(fire.cells[k]!.heat));
  const view: FireView = {
    cell,
    cols: Math.ceil(world.map.width / cell),
    max: maxHeat,
    heat,
    burnt: fire.burnt,
    light,
  };
  views.set(fire, { v: fire.v, view });
  return view;
}

export function fireScapeOf(world: World): FireScape | undefined {
  return fireScape(fireView(world));
}

/**
 * The guns of a battery firing over our heads (`ObjectiveDef.salvo`): a flash and a boom, in turn,
 * until each is destroyed. Worked out from the battle's clock and not simulated, so it's the same in
 * every replay and nobody in the battle hears it: it must not mask or cause anything.
 */
import { BATTERY } from '../content/tuning';
import { explosionVariation } from '../content/explosions';
import type { WorldView } from '../sim/view';
import type { MapDef } from '../sim/world/map';
import type { Cue } from './event-cues';
import { JUMP_TICKS } from './distant-sounds';

const EVERY = BATTERY.everySeconds * 60;
const TURN = BATTERY.turnSeconds * 60;

export function batteryCues(map: MapDef, prev: WorldView, cur: WorldView): Cue[] {
  if (cur.tick <= prev.tick || cur.tick - prev.tick > JUMP_TICKS) return [];
  const round = (tick: number, turn: number) => Math.floor((tick - (turn + 1) * TURN) / EVERY);
  return (map.objectives ?? []).flatMap((gun): Cue[] => {
    if (gun.salvo === undefined) return [];
    if (round(cur.tick, gun.salvo) === round(prev.tick, gun.salvo)) return [];
    if (cur.objectives.find((o) => o.id === gun.id)?.destroyed !== false) return [];
    const facing = gun.facing ?? Math.PI / 2;
    const x = gun.position.x + Math.cos(facing) * BATTERY.muzzle;
    const y = gun.position.y + Math.sin(facing) * BATTERY.muzzle;
    return [
      {
        type: 'explosion',
        size: 'small',
        variation: explosionVariation(gun.id, cur.tick, 'small'),
        x,
        y,
        radius: BATTERY.flashRadius,
      },
      { type: 'sound', key: 'sfx_explosion', x, y, gain: BATTERY.gain, far: 'shell' },
    ];
  });
}

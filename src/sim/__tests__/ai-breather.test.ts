/** ([D299]) Nobody chases a foe they saw die; the last one down means a breather. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createWaypointDriver } from '../ai/brain';
import { damageSoldier } from '../combat/damage';
import { distance } from '../core/vec';
import type { SoldierInput } from '../entities/soldier';
import { createWorld, getSoldier, spawnSoldier } from '../sim';
import type { World } from '../state';
import type { SquadDef } from '../world/map';
import { arena, idle, run } from './helpers';

const guard = (x: number, y: number, facing: number): SquadDef => ({
  id: `g${x}-${y}`,
  order: { kind: 'guard' },
  members: [{ position: { x, y }, facing }],
});
const kill = (world: World, id: string) => {
  const s = getSoldier(world, id)!;
  damageSoldier(world, s, s.hp + 1, undefined, 'test');
};

describe('after a kill', () => {
  it('the autopilot leaves the body alone, rests, then moves on', () => {
    const world = createWorld(arena({ squads: [guard(500, 500, Math.PI)] }), DEFAULT_TUNING);
    const id = spawnSoldier(world, 'a');
    const goal = { x: 900, y: 500 };
    const drive = createWaypointDriver();
    const step = (): SoldierInput => {
      const input = { ...drive(world, getSoldier(world, id)!, goal), fire: false };
      run(world, 1, { [id]: input });
      return input;
    };
    for (let i = 0; i < 40; i++) step();
    expect(drive.sees().map((s) => s.id)).toEqual(['E1']);
    kill(world, 'E1');
    let walked = 0;
    let last = { ...getSoldier(world, id)! };
    const resting = DEFAULT_TUNING.ai.breather.seconds * 60;
    for (let i = 0; i < resting; i++) {
      step();
      const s = getSoldier(world, id)!;
      walked += distance(last, s);
      last = { ...s };
    }
    expect(walked).toBeLessThan(60);
    // Straight on to the objective, no laps.
    for (let i = 0; i < 360; i++) {
      step();
      const s = getSoldier(world, id)!;
      walked += distance(last, s);
      last = { ...s };
    }
    expect(last.x).toBeGreaterThan(700);
    expect(walked).toBeLessThan(900);
  });

  it('an enemy that sees its target die forgets it too', () => {
    const world = createWorld(arena({ squads: [guard(400, 500, Math.PI)] }), DEFAULT_TUNING);
    const id = spawnSoldier(world, 'a');
    getSoldier(world, id)!.hp = 1e6;
    for (let i = 0; i < 600 && !getSoldier(world, 'E1')!.ai!.targetId; i++)
      run(world, 1, { [id]: idle(0) });
    expect(getSoldier(world, 'E1')!.ai!.targetId).toBe(id);
    kill(world, id);
    run(world, 60, {});
    const ai = getSoldier(world, 'E1')!.ai!;
    expect(ai.targetId).toBeNull();
    expect(ai.lastSeen).toBeNull();
    expect(ai.felled?.id).toBe(id);
  });

  it('still looks for one that died out of its sight', () => {
    const world = createWorld(
      arena({
        squads: [guard(400, 500, Math.PI)],
        walls: [{ x: 300, y: 300, w: 20, h: 400 }],
      }),
      DEFAULT_TUNING,
    );
    const id = spawnSoldier(world, 'a');
    const s = getSoldier(world, id)!;
    const ai = getSoldier(world, 'E1')!.ai!;
    ai.awake = true;
    ai.lastSeen = { x: s.x, y: s.y, tick: world.state.tick, id };
    kill(world, id);
    run(world, 30, {});
    expect(ai.lastSeen).not.toBeNull();
  });
});

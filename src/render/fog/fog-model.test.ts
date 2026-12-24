import { describe, expect, it } from 'vitest';
import { getView, type World } from '../../sim/sim';
import { arena, soldierAt, world } from '../../sim/__tests__/helpers';
import { eyeOf, FogModel } from './fog-model';

const EAST = 0;
const WEST = Math.PI;

function see(w: World, model: FogModel, liveId: string) {
  const view = getView(w);
  const live = view.soldiers.find((s) => s.id === liveId);
  model.update(view, live ? eyeOf(w.tuning, live) : null, liveId);
  return (id: string) => model.seen.get(id) ?? null;
}

describe('the fog of war ([D219])', () => {
  it('shows enemies in front, dimly at the side, and none behind you or a wall', () => {
    const walls = [{ x: 600, y: 380, w: 20, h: 60 }];
    const w = world(arena({ walls }));
    const me = soldierAt(w, { x: 400, y: 500 }, { facing: EAST });
    const foe = (x: number, y: number) => soldierAt(w, { x, y }, { team: 'enemy' });
    const front = foe(600, 500);
    const side = foe(550, 620);
    const back = foe(200, 500);
    const walled = foe(740, 370);
    const seen = see(w, new FogModel(w.map, w.tuning), me);
    expect([front, side, back, walled].map(seen)).toEqual(['clear', 'dim', null, null]);
  });

  it('shows what an ally sees, dimly', () => {
    const w = world(arena());
    const me = soldierAt(w, { x: 500, y: 500 }, { facing: EAST });
    const foe = soldierAt(w, { x: 200, y: 500 }, { team: 'enemy' });
    const model = new FogModel(w.map, w.tuning);
    expect(see(w, model, me)(foe)).toBeNull();
    expect(model.inSight({ x: 200, y: 500 })).toBe(false);
    soldierAt(w, { x: 450, y: 500 }, { controllable: false, facing: WEST });
    expect(see(w, model, me)(foe)).toBe('dim');
    expect(model.inSight({ x: 200, y: 500 })).toBe(true);
  });

  it('remembers a building once seen', () => {
    const w = world(arena({ roofs: [{ id: 'r', x: 600, y: 440, w: 100, h: 120 }] as never }));
    const me = soldierAt(w, { x: 400, y: 500 }, { facing: WEST });
    const model = new FogModel(w.map, w.tuning);
    see(w, model, me);
    expect(model.roofs).toEqual(['unseen']);
    const s = w.state.soldiers.find((x) => x.id === me)!;
    s.facing = EAST;
    see(w, model, me);
    expect(model.roofs).toEqual(['clear']);
    s.facing = WEST;
    see(w, model, me);
    expect(model.roofs).toEqual(['remembered']);
    model.forget(); // the mission starts over
    see(w, model, me);
    expect(model.roofs).toEqual(['unseen']);
  });

  it('looks into a building through its door, not through its walls ([D253])', () => {
    // A room with a door in its west wall.
    const w = world(
      arena({
        roofs: [{ x: 600, y: 400, w: 200, h: 200 }],
        walls: [
          { x: 600, y: 400, w: 16, h: 70 },
          { x: 600, y: 530, w: 16, h: 70 },
        ],
      }),
    );
    const me = soldierAt(w, { x: 450, y: 500 }, { facing: EAST });
    const across = soldierAt(w, { x: 720, y: 500 }, { team: 'enemy' });
    const corner = soldierAt(w, { x: 640, y: 420 }, { team: 'enemy' });
    const model = new FogModel(w.map, w.tuning);
    const seen = see(w, model, me);
    expect(seen(across)).toBe('clear');
    expect(seen(corner)).toBeNull();
    expect(model.inSight({ x: 720, y: 500 })).toBe(true);
    expect(model.inSight({ x: 640, y: 420 })).toBe(false);
  });

  it('gives every ally a turn, a few per frame', () => {
    const w = world(arena());
    const me = soldierAt(w, { x: 500, y: 500 });
    for (let i = 0; i < 30; i++) soldierAt(w, { x: 100 + i * 25, y: 200 }, { controllable: false });
    const model = new FogModel(w.map, w.tuning);
    for (let i = 0; i < 3; i++) see(w, model, me);
    expect(model.allyFans()).toHaveLength(30);
  });

  it('tells ground only smoke hides from ground behind a wall ([D242])', () => {
    const walls = [{ x: 600, y: 300, w: 20, h: 100 }];
    const w = world(arena({ walls }));
    const me = soldierAt(w, { x: 400, y: 500 }, { facing: EAST });
    const view = getView(w);
    const eye = eyeOf(
      w.tuning,
      view.soldiers.find((s) => s.id === me)!,
    );
    const model = new FogModel(w.map, w.tuning);
    model.update(view, eye, me);
    const plain = model.live!;
    expect(plain.unsmoked).toBeUndefined();
    const smoke = [{ x: 550, y: 500, radius: 70, density: 1 }] as never;
    model.update({ ...view, smoke }, eye, me);
    const fan = model.live!;
    const mid = (fan.edge.length - 1) / 2;
    expect(fan.edge[mid]).toBeLessThan(plain.edge[mid]! - 50);
    // The same as without the smoke, along every ray: walls still stop it.
    fan.unsmoked!.forEach((d, i) => expect(d).toBeCloseTo(plain.edge[i]!, 0));
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { damageObjective } from '../combat/damage';
import { createWorld, getView, step } from '../sim';
import type { MapDef } from '../world/map';
import { HQ_DOCS } from '../../content/hq';
import { scenarioContent } from '../../gen/scenario';

const rangeMap = scenarioContent(HQ_DOCS.range, 'hq-range');
const map = (regen: boolean): MapDef => ({
  ...rangeMap,
  objectives: [
    {
      id: 't',
      position: { x: 400, y: 200 },
      radius: 20,
      maxHp: 100,
      target: true,
      ...(regen ? { regen: true as const } : {}),
    },
  ],
});

const run = (w: ReturnType<typeof createWorld>, seconds: number) => {
  for (let t = 0; t < seconds * 60; t++) step(w, new Map());
};

describe('regenerating practice targets', () => {
  it('rest 2 s, fill over 5 s, then full again (even after being shot down)', () => {
    const w = createWorld(map(true), DEFAULT_TUNING);
    damageObjective(w, 0, 100, 'S1', 'rifle');
    expect(w.state.objectives[0]!.destroyed).toBe(true);
    run(w, 1.9);
    expect(getView(w).objectives[0]!.regen).toBeUndefined();
    run(w, 2.6);
    expect(getView(w).objectives[0]!.regen).toBeCloseTo(0.5, 1);
    run(w, 3);
    expect(w.state.objectives[0]).toMatchObject({ hp: 100, destroyed: false });
    // Wounded but standing: a hit while it fills starts the rest over.
    damageObjective(w, 0, 40, 'S1', 'rifle');
    run(w, 4.5);
    damageObjective(w, 0, 10, 'S1', 'rifle');
    expect(getView(w).objectives[0]!.regen).toBeUndefined();
    expect(w.state.objectives[0]!.hp).toBe(50);
    run(w, 7.1);
    expect(w.state.objectives[0]).toMatchObject({ hp: 100, destroyed: false });
    expect(getView(w).objectives[0]!.regen).toBeUndefined();
  });

  it('ordinary targets stay down', () => {
    const w = createWorld(map(false), DEFAULT_TUNING);
    damageObjective(w, 0, 100, 'S1', 'rifle');
    run(w, 10);
    expect(w.state.objectives[0]!.destroyed).toBe(true);
  });
});

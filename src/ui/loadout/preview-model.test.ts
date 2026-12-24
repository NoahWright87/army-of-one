import { describe, expect, it } from 'vitest';
import {
  VEHICLES,
  kitId,
  legalLoadout,
  rigId,
  startLoadout,
  startRig,
  type Loadout,
} from '../../content/loadouts';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { ClassId } from '../../contracts/mission';
import { LAP, PreviewModel, actsOf } from './preview-model';

const kit = (classId: ClassId, more: Partial<Loadout> = {}) =>
  kitId(legalLoadout({ ...startLoadout(classId), ...more }));
const recon = kit('recon');

function run(model: PreviewModel, seconds: number) {
  const kinds: string[] = [];
  for (let i = 0; i < seconds * 60; i++) kinds.push(...model.step().map((e) => e.kind));
  return kinds;
}

describe('the loadout preview', () => {
  it('only offers what a class can do in the game', () => {
    const ids = (id: ClassId) => actsOf(kit(id), 'gun').map((a) => a.id);
    expect(ids('infantry')).toEqual(['stand', 'move', 'sprint']);
    expect(ids('heavy')).toContain('setUp');
    expect(ids('recon')).toEqual(['stand', 'move', 'sprint', 'prone', 'crawl']);
  });

  it('shoots and reloads with every class and weapon', () => {
    for (const [id, weapon] of [
      ['infantry', 'rifle'],
      ['infantry', 'smg'],
      ['heavy', 'mg'],
      ['heavy', 'lmg'],
      ['support', 'shield'],
      ['engineer', 'shotgun'],
      ['recon', 'sniper'],
      ['recon', 'antiTankRifle'],
    ] as const) {
      const kinds = run(new PreviewModel(kit(id, { weapon }), DEFAULT_TUNING), 14);
      expect(kinds, weapon).toContain('shotFired');
      expect(kinds, weapon).toContain('reloading');
    }
    expect(run(new PreviewModel(kit('demolitions'), DEFAULT_TUNING), 6)).toContain(
      'rocketLaunched',
    );
    const flames = kit('heavy', { weapon: 'flamethrower' });
    expect(run(new PreviewModel(flames, DEFAULT_TUNING), 4)).toContain('flameSprayed');
  });

  it('sets a mortar up to lob, and shows the sidearm on foot', () => {
    const model = new PreviewModel(kit('demolitions', { weapon: 'mortar' }), DEFAULT_TUNING);
    expect(run(model, 6)).toContain('grenadeThrown');
    expect(model.soldier.sidearm).toBeUndefined();
    model.next();
    run(model, 2);
    expect(model.act).toEqual({ id: 'stand', hand: 'sidearm' });
    expect(model.soldier.sidearm).toBe(true);
  });

  it('goes prone, crawls, and gets up again', () => {
    const model = new PreviewModel(recon, DEFAULT_TUNING, { id: 'prone', hand: 'gun' });
    run(model, 1);
    expect(model.soldier.prone).toBe(true);
    model.next();
    const from = model.soldier.x;
    run(model, 3);
    expect(model.act.id).toBe('crawl');
    expect(model.soldier.prone).toBe(true);
    expect(model.soldier.x).toBeGreaterThan(from + 20);
    model.next();
    run(model, 1);
    expect(model.soldier.prone).toBeUndefined();
  });

  it('swaps to the sidearm and back, keeping the act when it can', () => {
    const model = new PreviewModel(recon, DEFAULT_TUNING, { id: 'move', hand: 'gun' });
    model.hold('sidearm');
    run(model, 2);
    expect(model.act).toEqual({ id: 'move', hand: 'sidearm' });
    expect(model.soldier.sidearm).toBe(true);
    model.hold('gun');
    run(model, 2);
    expect(model.soldier.sidearm).toBeUndefined();
  });

  it('never runs out of field', () => {
    const model = new PreviewModel(recon, DEFAULT_TUNING, { id: 'sprint', hand: 'gun' });
    run(model, 25);
    expect(model.soldier.x).toBeLessThan(1000 + LAP + 20);
  });
});

describe('vehicles in the preview', () => {
  it.each(VEHICLES.flatMap((v) => v.weapons.map((weapon) => ({ ...startRig(v.id), weapon }))))(
    '$vehicle with $weapon parks, drives, swings its gun and fires',
    (rig) => {
      const model = new PreviewModel(rigId(rig), DEFAULT_TUNING);
      const run = () => {
        const start = model.soldier.x;
        let shots = 0;
        let most = 0;
        for (let i = 0; i < 600; i++) {
          for (const e of model.step())
            if (e.kind === 'shotFired' || e.kind === 'rocketLaunched') shots++;
          most = Math.max(most, Math.abs(model.soldier.turret ?? 0));
        }
        return { moved: model.soldier.x - start, shots, most };
      };
      const parked = run();
      expect(parked.moved).toBe(0);
      expect(parked.shots).toBeGreaterThan(1);
      expect(parked.most).toBeGreaterThan(0.2);
      model.next();
      expect(model.act.id).toBe('drive');
      expect(Math.abs(run().moved)).toBeGreaterThan(200);
    },
  );
});

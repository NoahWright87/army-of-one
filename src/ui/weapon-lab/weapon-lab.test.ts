import { describe, expect, it } from 'vitest';
import { HubDriver } from '../../app/hub';
import { gunStats } from '../../content/gun-stats';
import { SIDEARMS, WEAPONS } from '../../content/loadouts';
import { isDeployable } from '../../content/roles';
import { hasString } from '../../content/strings';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { gunOf } from '../../sim/combat/guns';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { getSoldier } from '../../sim/sim';
import {
  changedStats,
  cleanChanges,
  DamageMeter,
  exportStats,
  fromShown,
  gunSummary,
  importStats,
  LAB_ITEMS,
  LAB_PATHS,
  readPath,
  splitPaths,
  statKey,
  stepOf,
  toShown,
  withStats,
} from './weapon-lab-model';

const item = (id: string) => LAB_ITEMS.find((i) => i.id === id)!;

describe('weapon lab ([D238])', () => {
  it('has every weapon, sidearm and throwable, each one something you can hold', () => {
    const ids = LAB_ITEMS.map((i) => i.id);
    for (const w of [...WEAPONS, ...SIDEARMS]) expect(ids).toContain(w.id);
    expect(ids).toEqual(
      expect.arrayContaining(['frag', 'molotov', 'tankGun', 'lightCannon', 'vehicleLmg']),
    );
    for (const i of LAB_ITEMS) {
      expect(isDeployable(i.roleId), i.id).toBe(true);
      expect(splitPaths(i).own.length, i.id).toBeGreaterThan(3);
    }
  });

  it('every number exists, has a name, and survives being shown and typed back', () => {
    for (const p of LAB_PATHS) {
      const v = readPath(T, p)!;
      expect(v, p).toBeTypeOf('number');
      expect(fromShown(p, toShown(p, v)), p).toBe(v);
      expect(stepOf(p), p).toBeGreaterThan(0);
    }
    const unnamed = [...LAB_PATHS].filter((p) => !hasString(`lab.stat.${statKey(p)}`));
    // The grenade's bounce fine print keeps its tuning name.
    expect(unnamed).toEqual([
      'grenade.minBounceSpeed',
      'grenade.rollDeceleration',
      'grenade.groundedHeight',
    ]);
  });

  it("a variant's numbers are its own; what it takes from the basic gun is marked shared", () => {
    const lmg = splitPaths(item('lmg'));
    expect(lmg.own).toContain('loadout.variants.lmg.damage');
    expect(lmg.own).not.toContain('mg.damage');
    expect(lmg.shared).toContain('bullets.speed.mg');
    expect(lmg.others.map((o) => o.id)).toEqual(['mg', 'vehicleLmg']);
    const t = withStats(T, { 'loadout.variants.lmg.damage': 99 });
    expect(gunStats(t, 'mg', item('lmg').roleId).damage).toBe(99);
    expect(gunStats(t, 'mg', item('mg').roleId).damage).toBe(T.mg.damage);
  });

  it('types metres and degrees, keeps the tuning units', () => {
    expect(fromShown('rifle.range', 10)).toBe(440);
    expect(fromShown('rifle.movingSpread', 180)).toBeCloseTo(Math.PI, 4);
    expect(fromShown('shotgun.pellets', 6.4)).toBe(6);
    expect(fromShown('magazine.guns.rifle.rounds', 0)).toBe(1);
    expect(fromShown('rifle.damage', -5)).toBeNull();
    expect(fromShown('rifle.damage', NaN)).toBeNull();
  });

  it('copies the changes with the official numbers, and loads them back', () => {
    const changes = { 'rifle.damage': 30, 'loadout.variants.revolver.rounds': 5 };
    const t = withStats(T, changes);
    expect(changedStats(t)).toEqual(changes);
    expect(changedStats(T)).toEqual({});
    const json = exportStats(changedStats(t), 'x');
    expect(JSON.parse(json).changes['rifle.damage']).toEqual({ was: T.rifle.damage, now: 30 });
    expect(importStats(json)).toEqual({ changes, skipped: 0 });
  });

  it('refuses other text and skips what it does not know', () => {
    expect(importStats('hello')).toBeNull();
    expect(importStats('{"changes":{}}')).toBeNull();
    const text = exportStats({ 'rifle.damage': 30, 'soldier.speed': 9 }, 'x');
    expect(importStats(text)).toEqual({ changes: { 'rifle.damage': 30 }, skipped: 1 });
    expect(cleanChanges({ __proto__: 1, 'rifle.damage': 'x', 'rifle.range': -1 })).toEqual({});
  });

  it('adds up what a gun does', () => {
    const s = gunSummary(withStats(T, { 'rifle.damage': 50 }), item('rifle'))!;
    expect(s.shotsToKill).toBe(2);
    expect(s.secondsToKill).toBeCloseTo(1 / s.shotsPerSecond);
    // One round at a time: the reload is the wait.
    const one = withStats(T, { 'rifle.damage': 50, 'magazine.guns.rifle.rounds': 1 });
    expect(gunSummary(one, item('rifle'))!.secondsToKill).toBe(T.magazine.guns.rifle.reloadSeconds);
    expect(gunSummary(T, item('bazooka'))).toBeNull();
  });

  it('the meter starts over after a pause', () => {
    const m = new DamageMeter();
    m.hit(10, 0);
    m.hit(10, 60);
    expect([m.damage, m.hits, m.seconds]).toEqual([20, 2, 1]);
    m.hit(5, 1000);
    expect([m.damage, m.hits, m.seconds]).toEqual([5, 1, 0]);
  });

  it('on the range: the weapon is in your hands and a changed number counts from the next shot', () => {
    const d = new HubDriver(T, () => {});
    d.goToLab();
    d.setTargets('tank');
    for (const i of LAB_ITEMS) {
      d.tryWeapon(i.roleId, i.sidearm);
      d.step({ ...IDLE_INPUT, autoStance: false, autoWeapon: false });
      const me = getSoldier(d.world, d.liveId)!;
      expect(me.roleId).toBe(i.roleId);
      if (i.gun) expect(gunOf(me, d.world.tuning), i.id).toBe(i.gun);
    }
    expect(getSoldier(d.world, d.targets[0]!.id)!.roleId).toBe('tank');
    d.setTargets('soldier');
    d.tryWeapon(item('rifle').roleId);
    d.step(IDLE_INPUT);
    const me = getSoldier(d.world, d.liveId)!;
    // The nearest target dead ahead.
    const foe = getSoldier(d.world, d.targets[1]!.id)!;
    const aim = Math.atan2(foe.y - me.y, foe.x - me.x);
    const hit = (): number => {
      for (let n = 0; n < 120; n++) {
        d.step({ ...IDLE_INPUT, aim, fire: n === 0 });
        const e = d.view().events.find((x) => x.kind === 'damaged' && x.by === d.liveId);
        if (e?.kind === 'damaged') return e.amount;
      }
      return 0;
    };
    // Dead centre.
    expect(hit()).toBe(T.rifle.damage * T.critical.damageMultiplier);
    d.retune(withStats(T, { 'rifle.damage': 7 }));
    expect(hit()).toBe(7 * T.critical.damageMultiplier);
    expect(d.world.tuning.ai.enabled).toBe(false);
  });
});

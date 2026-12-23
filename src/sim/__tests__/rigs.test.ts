/** ([D239]) Vehicle loadouts: the start ones are the plain vehicles, the others do what they say. */
import { describe, expect, it } from 'vitest';
import { hasLightCannon, shellStats } from '../../content/gun-stats';
import {
  BODIES,
  defaultLoadouts,
  isLegalKit,
  kitsOf,
  parseKit,
  parseLoadouts,
  parseRig,
  rigId,
  rosterKey,
  startRig,
  VEHICLES,
  vehicleOf,
  type Rig,
} from '../../content/loadouts';
import { baseRole, isDeployable, isRoleId, lookRole, roleDef, rosterOf } from '../../content/roles';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import type { VehicleRoleId } from '../../contracts/mission';
import { Attempt } from '../attempt/attempt';
import { roleArmor } from '../combat/armor';
import { damageSoldier } from '../combat/damage';
import { secondsToTicks } from '../core/time';
import { driveOf, isVehicleRole } from '../entities/soldier';
import { addSegment } from '../recording/records';
import { getSoldier, getView } from '../sim';
import { canArriveAs } from '../world/arrivals';
import { arena, idle, ofKind, run, soldierAt, walk, world } from './helpers';

const rig = (vehicle: VehicleRoleId, over: Partial<Rig> = {}) =>
  rigId({ ...startRig(vehicle), ...over });
const everyRig = VEHICLES.flatMap((v) =>
  v.weapons.flatMap((weapon) => BODIES.map((b) => ({ vehicle: v.id, weapon, body: b.id }))),
);
const fire = { ...idle(0), fire: true };

describe('vehicle loadout ids', () => {
  it('each vehicle has two weapons and two bodies, all deployable, read back as themselves', () => {
    expect(everyRig).toHaveLength(12);
    for (const r of everyRig) {
      const id = rigId(r);
      expect(parseRig(id)).toEqual(r);
      expect([parseKit(id), isLegalKit(id)]).toEqual([null, false]); // not a soldier's
      expect([isRoleId(id), isDeployable(id), isVehicleRole(id)]).toEqual([true, true, true]);
      expect([vehicleOf(id), baseRole(id), lookRole(id), rosterKey(id)]).toEqual(
        Array(4).fill(r.vehicle),
      );
      const plain = roleDef(r.vehicle);
      expect(roleDef(id)).toEqual({ ...plain, id }); // name, price, AI
    }
    for (const bad of ['kit:tank/mg/light', 'kit:truck/lmg/medium', 'kit:truck/lmg', 'kit:tank'])
      expect([parseRig(bad), isRoleId(bad), isDeployable(bad)]).toEqual([null, false, false]);
  });

  it('are stored with the classes; loadouts saved before them get the vehicles as they come', () => {
    const set = defaultLoadouts();
    set.tank = { vehicle: 'tank', weapon: 'lightCannon', body: 'light' };
    const ids = kitsOf(set);
    expect(parseLoadouts(JSON.parse(JSON.stringify(ids)))).toEqual(set);
    expect(rosterOf(set)).toContain('kit:tank/lightCannon/light');
    expect(parseLoadouts(ids.slice(0, 6))).toEqual(defaultLoadouts());
  });

  it('arrive where their vehicle may', () => {
    const beach = {
      id: 'b',
      position: { x: 0, y: 0 },
      facing: 0,
      arrival: { kind: 'beach' as const },
    } as Parameters<typeof canArriveAs>[0];
    expect(canArriveAs(beach, rig('tank'))).toBe(canArriveAs(beach, 'tank'));
    expect(canArriveAs(beach, rig('tank'))).toBe(false);
    expect(canArriveAs(beach, rig('truck'))).toBe(true);
  });
});

describe('what a vehicle loadout does', () => {
  it('as it comes, it is exactly the plain vehicle', () => {
    for (const { id } of VEHICLES) {
      expect(driveOf(T, rig(id))).toEqual(driveOf(T, id));
      expect(roleArmor(T, rig(id))).toEqual(roleArmor(T, id));
      const play = (roleId: ReturnType<typeof rig> | typeof id) => {
        const w = world(arena());
        const s = soldierAt(w, { x: 200, y: 500 }, { roleId });
        soldierAt(w, { x: 700, y: 520 }, { team: 'enemy' });
        const ev = run(w, 300, { [s]: { ...walk(1, 0), fire: true, aim: 0 } });
        const { x, y, hp } = getSoldier(w, s)!;
        return { x, y, hp, shots: ofKind(ev, 'shotFired'), blasts: ofKind(ev, 'rocketExploded') };
      };
      expect(play(rig(id))).toEqual(play(id));
    }
  });

  it('Light is faster, Heavy takes less from a hit', () => {
    const { bodies } = T.loadout.vehicles;
    for (const { id } of VEHICLES) {
      expect(bodies[id].light.speed).toBeGreaterThan(bodies[id].heavy.speed);
      const far = (body: Rig['body']) => {
        const w = world(arena());
        const s = soldierAt(w, { x: 100, y: 500 }, { roleId: rig(id, { body }) });
        run(w, 150, { [s]: walk(1, 0) });
        return getSoldier(w, s)!.x;
      };
      expect(far('light'), id).toBeGreaterThan(far('heavy') + 20);
      for (const cause of ['rifle', 'rocket'] as const) {
        const lost = (body: Rig['body']) => {
          const w = world(arena());
          const s = getSoldier(w, soldierAt(w, { x: 500, y: 500 }, { roleId: rig(id, { body }) }))!;
          const hp = s.hp;
          damageSoldier(w, s, 100, undefined, cause, { x: 900, y: 500 });
          return hp - s.hp;
        };
        // A rocket goes through a truck's or bike's armor either way.
        if (cause === 'rocket' && id !== 'tank') continue;
        expect(lost('light'), `${id} ${cause}`).toBeGreaterThan(lost('heavy'));
      }
    }
  });

  it('the LMG does less damage a second and shoots straighter than the machine gun', () => {
    for (const id of ['truck', 'sidecar'] as const) {
      const shoot = (weapon: Rig['weapon']) => {
        const w = world(arena());
        const s = soldierAt(w, { x: 200, y: 500 }, { roleId: rig(id, { weapon }) });
        const shots = ofKind(run(w, 180, { [s]: fire }), 'shotFired');
        const view = getView(w, s).soldiers[0]!;
        return {
          n: shots.length,
          stray: Math.max(...shots.map((e) => Math.abs(e.angle))),
          kind: shots[0]!.weapon,
          variant: view.loadout!.variant,
          rounds: view.loadout!.rounds,
        };
      };
      const [mg, lmg] = [shoot('mg'), shoot('lmg')];
      const { lmg: g } = T.loadout.vehicles;
      expect(lmg.n * g.damage).toBeLessThan(mg.n * T.mg.damage * 0.8);
      expect(lmg.stray).toBeLessThan(mg.stray / 2);
      expect([lmg.kind, lmg.variant, lmg.rounds]).toEqual(['mg', 'lmg', undefined]); // no reloads
      expect(mg.variant).toBeUndefined();
    }
  });

  it('the light cannon fires faster, for a smaller blast that hurts less', () => {
    const shoot = (weapon: Rig['weapon']) => {
      const role = rig('tank', { weapon });
      const w = world(arena());
      const s = soldierAt(w, { x: 200, y: 500 }, { roleId: role });
      const foe = soldierAt(w, { x: 600, y: 500 }, { roleId: 'tank', team: 'enemy' });
      const hp = getSoldier(w, foe)!.hp;
      const ev = run(w, secondsToTicks(10), { [s]: fire });
      const blasts = ofKind(ev, 'rocketExploded');
      const launches = ofKind(ev, 'rocketLaunched');
      return {
        gap: launches[1]!.tick - launches[0]!.tick,
        radius: blasts[0]!.radius,
        each: (hp - getSoldier(w, foe)!.hp) / blasts.length,
      };
    };
    const [big, light] = [shoot('cannon'), shoot('lightCannon')];
    expect(big.gap).toBe(secondsToTicks(T.shell.cooldownSeconds));
    expect(light.gap).toBe(
      secondsToTicks(shellStats(T, rig('tank', { weapon: 'lightCannon' })).cooldownSeconds),
    );
    expect(light.gap).toBeLessThan(big.gap * 0.7);
    expect(light.radius).toBeLessThan(big.radius);
    expect(light.each).toBeLessThan(big.each * 0.7);
    expect(hasLightCannon('tank')).toBe(false);
  });
});

describe('echoes of a customized vehicle', () => {
  it('drive the same way and fire the same light cannon', () => {
    const role = rig('tank', { weapon: 'lightCannon', body: 'light' });
    const options = { map: arena(), tuning: T, from: { kind: 'start' } as const };
    const a = new Attempt({
      ...options,
      soldiers: [],
      attempt: 1,
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0, roleId: role },
    });
    const seen = (events: readonly { kind: string }[]) =>
      ofKind(events as never, 'rocketExploded').map((e) => [
        e.radius,
        Math.round(e.x),
        Math.round(e.y),
      ]);
    const live = [];
    while (a.leadInTicksLeft() > 0) a.step();
    for (let i = 0; i < 600; i++) live.push(...a.step({ ...walk(1, 0), fire: true }).events);
    const end = a.tick;
    const at = getSoldier(a.world, 'S1')!;
    const records = addSegment(
      [],
      { soldierId: 'S1', spawnPointId: 'a', roleId: role },
      a.finish('stepOut').liveSegment!,
    );
    const b = new Attempt({ ...options, soldiers: records, attempt: 2, live: null });
    const echo = [];
    while (b.tick < end) echo.push(...b.step().events);
    expect(seen(live).length).toBeGreaterThan(2);
    expect(seen(live)[0]![0]).toBe(T.loadout.vehicles.lightCannon.blastRadius);
    expect(seen(echo)).toEqual(seen(live));
    expect(ofKind(echo, 'echoDivergence')).toEqual([]);
    const s = getSoldier(b.world, 'S1')!;
    expect(s.roleId).toBe(role);
    expect(Math.hypot(s.x - at.x, s.y - at.y)).toBeLessThan(5);
  });
});

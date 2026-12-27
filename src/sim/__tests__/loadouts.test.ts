/** (PHASE27) What loadouts do in a fight: stats, magazines ([D231]), gear, echoes. */
import { describe, expect, it } from 'vitest';
import {
  kitId,
  legalLoadout,
  startLoadout,
  type GearId,
  type Loadout,
} from '../../content/loadouts';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import type { ClassId, KitId, RoleId } from '../../contracts/mission';
import { Attempt } from '../attempt/attempt';
import { outcomeHash } from '../attempt/outcome-hash';
import { roleArmor } from '../combat/armor';
import { hashState } from '../core/hash';
import { secondsToTicks } from '../core/time';
import { sightShare, soldierMaxHp, soldierSpeed, type SoldierInput } from '../entities/soldier';
import { addSegment } from '../recording/records';
import { getSoldier, getView } from '../sim';
import { soldierVisibility } from '../world/concealment';
import { decodeSegment, encodeSegment } from '../../persistence/codec/segment-codec';
import { arena, idle, ofKind, run, soldierAt, walk, world } from './helpers';

const kit = (classId: ClassId, over: Partial<Loadout> = {}): KitId =>
  kitId(legalLoadout({ ...startLoadout(classId), gear: [], ...over }));
const fire = (extra: Partial<SoldierInput> = {}): SoldierInput => ({
  ...idle(0),
  fire: true,
  ...extra,
});
const loadoutOf = (w: ReturnType<typeof world>, id: string) =>
  getView(w, id).soldiers.find((s) => s.id === id)!.loadout!;

describe('stats', () => {
  it('armor trades speed for protection, and stacks behind a riot shield', () => {
    const [light, medium, heavy] = (['light', 'medium', 'heavy'] as const).map((armor) =>
      kit('infantry', { armor }),
    ) as [KitId, KitId, KitId];
    expect(soldierSpeed(T, light)).toBeGreaterThan(soldierSpeed(T, medium));
    expect(soldierSpeed(T, medium)).toBeGreaterThan(soldierSpeed(T, heavy));
    expect(roleArmor(T, light).front).toBe(0);
    expect(roleArmor(T, heavy).rear).toBeCloseTo(T.loadout.armor.heavy.armor);
    const shield = roleArmor(T, kit('support', { weapon: 'shield', armor: 'heavy' }));
    expect(shield.front).toBeGreaterThan(T.armor.roles.shield.front);
    expect(shield.front).toBeLessThanOrEqual(1);
    expect(shield.rear).toBeCloseTo(T.loadout.armor.heavy.armor);
  });

  it('boots are quicker, classes differ, and the numbers reach the world', () => {
    expect(soldierSpeed(T, kit('infantry', { gear: ['boots'] }))).toBeGreaterThan(
      soldierSpeed(T, kit('infantry')),
    );
    expect(soldierMaxHp(T, kit('heavy'))).toBeGreaterThan(soldierMaxHp(T, kit('recon')));
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('heavy') });
    expect(getSoldier(w, id)!.hp).toBe(soldierMaxHp(T, kit('heavy')));
    run(w, 60, { [id]: walk(1, 0) });
    expect(getSoldier(w, id)!.x - 200).toBeCloseTo(soldierSpeed(T, kit('heavy')), -1);
  });

  it('a ghillie suit hides, binoculars see further', () => {
    const w = world(arena());
    const seen = (roleId: RoleId, y: number) =>
      soldierVisibility(w, getSoldier(w, soldierAt(w, { x: 200, y }, { roleId }))!);
    expect(seen(kit('recon', { armor: 'ghillie' }), 300)).toBeCloseTo(
      seen(kit('recon', { armor: 'light' }), 700) * T.loadout.armor.ghillie.visibility,
    );
    expect(sightShare(T, kit('demolitions', { gear: ['binoculars'] }))).toBeGreaterThan(
      sightShare(T, kit('demolitions')),
    );
  });
});

describe('magazines ([D231])', () => {
  const rifle = T.magazine.guns.rifle;
  const emptyIn = rifle.rounds * secondsToTicks(T.rifle.cooldownSeconds) + 5;

  it('hold fire: a magazine, a reload, then the next one; enemies too', () => {
    for (const team of ['player', 'enemy'] as const) {
      const w = world(arena());
      const id = soldierAt(w, { x: 200, y: 500 }, { team });
      const first = ofKind(run(w, emptyIn, { [id]: fire() }), 'shotFired');
      expect(first).toHaveLength(rifle.rounds);
      expect(getSoldier(w, id)!.reload).toBeDefined();
      const next = ofKind(
        run(w, secondsToTicks(rifle.reloadSeconds) + 2, { [id]: fire() }),
        'shotFired',
      );
      expect(next.length).toBeGreaterThanOrEqual(1);
      expect(next[0]!.tick - first.at(-1)!.tick).toBe(secondsToTicks(rifle.reloadSeconds));
    }
  });

  it('the reload button tops up; a pause does too for the AI, not a player ([D260]); a bandolier is quicker', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('infantry') });
    run(w, 1, { [id]: fire() });
    expect(loadoutOf(w, id).rounds).toEqual({ left: rifle.rounds - 1, size: rifle.rounds });
    run(w, 1, { [id]: { ...idle(0), reload: true } });
    expect(loadoutOf(w, id).reloading).toBeDefined();
    run(w, secondsToTicks(rifle.reloadSeconds) + 1, { [id]: idle(0) });
    expect(loadoutOf(w, id)).toMatchObject({ rounds: { left: rifle.rounds } });
    expect(loadoutOf(w, id).reloading).toBeUndefined();

    run(w, 1, { [id]: fire() });
    const pause = secondsToTicks(T.magazine.idleReloadSeconds + rifle.reloadSeconds) + 5;
    run(w, pause, { [id]: { ...idle(0), autoReload: false } });
    expect(loadoutOf(w, id).rounds!.left).toBe(rifle.rounds - 1);
    run(w, pause, { [id]: idle(0) });
    expect(loadoutOf(w, id).rounds!.left).toBe(rifle.rounds);

    const quick = soldierAt(
      w,
      { x: 200, y: 200 },
      { roleId: kit('infantry', { gear: ['bandolier'] }) },
    );
    run(w, emptyIn, { [quick]: fire() });
    const q = getSoldier(w, quick)!.reload!;
    expect(q.until - getSoldier(w, quick)!.shotTick!).toBe(
      secondsToTicks(rifle.reloadSeconds * T.loadout.gear.bandolier.reloadMultiplier),
    );
  });

  it('the Infantry’s SMG has a drum; a swap gives up a reload; vehicles never run dry', () => {
    const w = world(arena());
    const drum = soldierAt(w, { x: 200, y: 200 }, { roleId: kit('infantry', { weapon: 'smg' }) });
    const plain = soldierAt(w, { x: 200, y: 300 }, { roleId: kit('support', { weapon: 'smg' }) });
    expect(loadoutOf(w, drum).rounds!.size).toBe(T.magazine.drumRounds);
    expect(loadoutOf(w, plain).rounds!.size).toBe(T.magazine.guns.smg.rounds);

    const sniper = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('recon') });
    const manual = { ...idle(0), autoStance: false, autoWeapon: false };
    run(w, 1, { [sniper]: manual });
    run(w, 1, { [sniper]: { ...manual, fire: true } });
    run(w, 1, { [sniper]: { ...manual, reload: true } });
    expect(getSoldier(w, sniper)!.reload?.gun).toBe('sniper');
    run(w, 1, { [sniper]: { ...manual, swap: true } });
    expect(getSoldier(w, sniper)!.reload).toBeUndefined();
    expect(getSoldier(w, sniper)!.rounds!.sniper).toBe(T.magazine.guns.sniper.rounds - 1);

    const truck = soldierAt(w, { x: 500, y: 700 }, { roleId: 'truck' });
    expect(loadoutOf(w, truck).rounds).toBeUndefined();
    const shots = ofKind(
      run(w, 600, { [truck]: { ...idle(getSoldier(w, truck)!.drive!.turret), fire: true } }),
      'shotFired',
    );
    expect(shots.filter((s) => s.by === truck).length).toBeGreaterThan(
      T.magazine.guns.mg.rounds * 0.9,
    );
  });
});

describe('gear', () => {
  it('frag: thrown to the aim point on its own cooldown', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('infantry', { gear: ['frag'] }) });
    const ev = run(w, 5, { [id]: fire({ frag: true, aimDistance: 200 }) });
    const thrown = ofKind(ev, 'grenadeThrown');
    expect(thrown).toHaveLength(1);
    expect(thrown[0]!.distance).toBeCloseTo(200);
    expect(loadoutOf(w, id).frag).toBeGreaterThan(0.9);
    const cd = secondsToTicks(T.loadout.gear.frag.cooldownSeconds);
    const more = run(w, cd, { [id]: { ...idle(0), frag: true } });
    expect(ofKind(more, 'grenadeThrown')).toHaveLength(1);
  });

  it('throwing and shooting are one or the other ([D261])', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('infantry', { gear: ['frag'] }) });
    const shots = (n: number, extra = {}) =>
      ofKind(run(w, n, { [id]: fire(extra) }), 'shotFired').length;
    expect(shots(60, { aimingThrow: true })).toBe(0);
    expect(shots(1)).toBe(1); // let go of the throw: the gun works again
    // The throw itself, and right after it.
    const pause = secondsToTicks(T.loadout.gear.throwSeconds);
    expect(shots(1, { frag: true })).toBe(0);
    expect(shots(pause - 1)).toBe(0);
    expect(shots(1)).toBe(1);
    // A throw that can't happen (still cooling down) doesn't hold up the gun.
    expect(shots(60, { frag: true })).toBeGreaterThan(1);
  });

  it('does nothing without the gear', () => {
    const w = world(arena());
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('infantry') });
    expect(ofKind(run(w, 5, { [id]: { ...idle(0), frag: true } }), 'grenadeThrown')).toEqual([]);
    expect(loadoutOf(w, id).frag).toBeUndefined();
  });

  it('sandbags and medkits work on whoever carries them', () => {
    const w = world(arena());
    const eng = soldierAt(
      w,
      { x: 200, y: 500 },
      { roleId: kit('engineer', { gear: ['sandbags'] }) },
    );
    run(w, 1, { [eng]: { ...idle(0), autoWeapon: false, swap: true } });
    run(w, secondsToTicks(T.stance.swapSeconds) + 2, { [eng]: { ...idle(0), autoWeapon: false } });
    const ev = run(w, 1, { [eng]: { ...fire(), autoWeapon: false } });
    expect(ofKind(ev, 'coverBuilt')).toHaveLength(1);

    const healed = (gear: GearId[]) => {
      const v = world(arena());
      soldierAt(v, { x: 200, y: 500 }, { roleId: kit('support', { gear }) });
      const hurt = soldierAt(v, { x: 230, y: 500 });
      getSoldier(v, hurt)!.hp = 20;
      run(v, 120);
      return getSoldier(v, hurt)!.hp;
    };
    expect(healed(['medkit'])).toBeGreaterThan(healed([]));
  });
});

describe('echoes ([D228])', () => {
  /** One life of moving, shooting through a reload, and throwing. */
  function live(role: KitId, soldiers: ReturnType<typeof addSegment> = []) {
    const a = new Attempt({
      map: arena(),
      tuning: T,
      soldiers,
      attempt: soldiers.length + 1,
      from: { kind: 'start' },
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0, roleId: role },
    });
    while (a.leadInTicksLeft() > 0) a.step();
    const lead = a.tick;
    for (let i = 0; i < 400; i++) {
      a.step({
        ...idle(Math.sin(i / 40)),
        move: { x: i < 90 ? 0.6 : 0, y: 0 },
        fire: i > 20 && i < 320,
        aimDistance: 260,
        ...(i === 40 || i === 300 ? { frag: true } : {}),
      });
    }
    const hash = outcomeHash(a.world.state);
    const res = a.finish('stepOut');
    const segment = decodeSegment(encodeSegment(res.liveSegment!)); // through the save format
    return {
      hash,
      lead,
      tick: a.tick,
      pose: a.world.state.soldiers.map((s) => ({ x: s.x, y: s.y, hp: s.hp, roleId: s.roleId })),
      records: addSegment([], { soldierId: 'S1', spawnPointId: 'a', roleId: role }, segment),
    };
  }

  const role = kit('infantry', { weapon: 'smg', armor: 'light', gear: ['frag', 'boots'] });

  it('the same inputs give the same life', () => {
    expect(live(role).hash).toBe(live(role).hash);
  });

  it('an echo keeps its loadout and does exactly what was recorded, twice', () => {
    const first = live(role);
    const recorded = first.records[0]!.segments[0]!.actions;
    const shots = recorded.filter((x) => x.kind === 'shot').length;
    expect(recorded.filter((x) => x.kind === 'throw')).toHaveLength(1); // the 2nd was cooling down
    expect(shots).toBeGreaterThan(20);
    expect(first.records[0]!.roleId).toBe(role);
    const replay = () => {
      const a = new Attempt({
        map: arena(),
        tuning: T,
        soldiers: first.records,
        attempt: 2,
        from: { kind: 'start' },
        live: null,
      });
      let fired = 0;
      let thrown = 0;
      while (a.tick < first.tick) {
        for (const e of a.step().events) {
          if (e.kind === 'shotFired') fired++;
          if (e.kind === 'grenadeThrown') thrown++;
          expect(e.kind).not.toBe('echoDivergence');
        }
      }
      expect([fired, thrown]).toEqual([shots, 1]);
      return a.world.state;
    };
    const one = replay();
    expect(one.soldiers.map((s) => ({ x: s.x, y: s.y, hp: s.hp, roleId: s.roleId }))).toEqual(
      first.pose,
    );
    expect(hashState(replay())).toBe(hashState(one));
  });

  it('resuming a soldier starts with a full magazine and the same kit', () => {
    const first = live(role);
    const a = new Attempt({
      map: arena(),
      tuning: T,
      soldiers: first.records,
      attempt: 2,
      from: { kind: 'start' },
      live: { mode: 'resume', soldierId: 'S1', controlFromTick: first.tick },
    });
    while (!a.inControl && !a.isOver() && a.tick < first.tick + 5) a.step();
    a.step();
    expect(a.inControl).toBe(true);
    expect(a.liveSoldier()!.roleId).toBe(role);
    const lo = a.view().soldiers.find((s) => s.id === 'S1')!.loadout!;
    expect(lo.rounds).toEqual({ left: T.magazine.drumRounds, size: T.magazine.drumRounds });
  });
});

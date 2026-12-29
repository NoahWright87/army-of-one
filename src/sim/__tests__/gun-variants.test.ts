/** ([D233], [D234], [D235]) Guns that are a basic gun with other numbers, thrown Molotovs, reload events. */
import { describe, expect, it } from 'vitest';
import {
  kitId,
  legalLoadout,
  SIDEARMS,
  startLoadout,
  WEAPONS,
  type Loadout,
} from '../../content/loadouts';
import { gunStats } from '../../content/gun-stats';
import { roleDef } from '../../content/roles';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import type { ClassId, KitId } from '../../contracts/mission';
import { cellIndex, dangerAt, fieldOf, stepField } from '../ai/field';
import { soundsOf } from '../ai/senses';
import type { SquadDef } from '../world/map';
import { soldierVisibility } from '../world/concealment';
import { damageShare } from '../combat/armor';
import { attackKind, fireGun } from '../combat/guns';
import { Attempt } from '../attempt/attempt';
import { secondsToTicks } from '../core/time';
import type { SoldierInput } from '../entities/soldier';
import { addSegment } from '../recording/records';
import { getSoldier, getView } from '../sim';
import { visionRange } from '../world/vision';
import { arena, idle, ofKind, run, soldierAt, world } from './helpers';

const kit = (classId: ClassId, over: Partial<Loadout> = {}): KitId =>
  kitId(legalLoadout({ ...startLoadout(classId), gear: [], ...over }));
const fire = (extra: Partial<SoldierInput> = {}): SoldierInput => ({
  ...idle(0),
  fire: true,
  ...extra,
});
const V = T.loadout.variants;
const squad: SquadDef = {
  id: 'red',
  members: [{ position: { x: 900, y: 900 } }],
  order: { kind: 'guard' },
};

describe('gun variants ([D233])', () => {
  it('each has numbers, a basic gun behind it, and one place in the catalog', () => {
    const used = [...WEAPONS, ...SIDEARMS].flatMap((w) => (w.variant ? [w.variant] : []));
    expect([...used].sort()).toEqual(Object.keys(V).sort());
    for (const w of WEAPONS) {
      if (w.variant) expect(['rifle', 'mg', 'sniper'], w.id).toContain(roleDef(w.role).weapon);
    }
  });

  it('fires its own magazine at its own pace; the plain gun is untouched', () => {
    for (const [role, variant] of [
      [kit('heavy', { weapon: 'lmg' }), 'lmg'],
      [kit('infantry', { weapon: 'assaultRifle' }), 'assaultRifle'],
      [kit('support', { weapon: 'carbine' }), 'carbine'],
      [kit('support', { weapon: 'shield', sidearm: 'revolver' }), 'revolver'],
    ] as const) {
      const w = world(arena());
      const id = soldierAt(w, { x: 200, y: 500 }, { roleId: role });
      const v = V[variant];
      const every = secondsToTicks(v.cooldownSeconds);
      const shots = ofKind(run(w, v.rounds * every + 5, { [id]: fire() }), 'shotFired');
      expect(shots, variant).toHaveLength(v.rounds);
      expect(shots[1]!.tick - shots[0]!.tick, variant).toBe(every);
      expect(getView(w, id).soldiers[0]!.loadout!.variant).toBe(variant);
    }
    expect(gunStats(T, 'mg', kit('heavy')).damage).toBe(T.mg.damage);
    expect(gunStats(T, 'mg', 'gunner').damage).toBe(T.mg.damage);
  });

  it('a Recon’s sidearm and rifle are separate guns', () => {
    const role = kit('recon', { weapon: 'antiTankRifle', sidearm: 'silencedPistol' });
    expect(gunStats(T, 'pistol', role)).toBe(V.silencedPistol);
    expect(gunStats(T, 'sniper', role)).toBe(V.antiTankRifle);
    expect(visionRange(T, role)).toBeGreaterThanOrEqual(V.antiTankRifle.range);
  });

  it('the anti-tank rifle hurts a tank a sniper rifle barely scratches', () => {
    const hit = (weapon: Loadout['weapon']) => {
      const w = world(arena());
      const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('recon', { weapon }) });
      const tank = soldierAt(w, { x: 500, y: 500 }, { roleId: 'tank', team: 'enemy' });
      const before = getSoldier(w, tank)!.hp;
      const s = getSoldier(w, id)!;
      fireGun(w, id, s, 0, 'sniper', 'player', undefined, s);
      run(w, 60);
      return { lost: before - getSoldier(w, tank)!.hp, kind: attackKind(s, T) };
    };
    const [at, sniper] = [hit('antiTankRifle'), hit('sniper')];
    expect(at.lost).toBeGreaterThan(sniper.lost * 5);
    // Auto-aim and the AI know it's worth shooting at one.
    expect(damageShare(T, at.kind, 'tank')).toBeGreaterThan(damageShare(T, sniper.kind, 'tank'));
  });

  it('and gets through cover that stops other bullets', () => {
    const through = (weapon: Loadout['weapon']) => {
      let hits = 0;
      for (let i = 0; i < 60; i++) {
        const w = world(
          arena({
            cover: [{ id: 'c', material: 'sandbags', rect: { x: 400, y: 400, w: 20, h: 200 } }],
          }),
        );
        w.state.tick = 100 + i * 7; // another cover roll each time
        const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('recon', { weapon }) });
        const foe = soldierAt(w, { x: 600, y: 500 }, { team: 'enemy' });
        const s = getSoldier(w, id)!;
        const hp = getSoldier(w, foe)!.hp;
        // An enemy sniper's shot: ours hit whoever they're aimed at ([D304]).
        s.ai = {} as NonNullable<typeof s.ai>;
        fireGun(w, id, s, 0, 'sniper', 'player', undefined, s);
        delete s.ai;
        run(w, 40);
        if (getSoldier(w, foe)!.hp < hp) hits++;
      }
      return hits;
    };
    const [at, sniper] = [through('antiTankRifle'), through('sniper')];
    expect(sniper).toBeLessThan(60);
    expect(at).toBeGreaterThan(sniper + 5);
  });

  it('silenced guns are heard from much closer', () => {
    const heard = (sidearm: Loadout['sidearm']) => {
      const w = world(arena());
      const role = kit('recon', { sidearm });
      const id = soldierAt(w, { x: 200, y: 500 }, { roleId: role });
      getSoldier(w, id)!.sidearm = true;
      const ev = run(w, 1, { [id]: fire({ autoWeapon: false, autoStance: false }) });
      expect(ofKind(ev, 'shotFired')).toHaveLength(1);
      return soundsOf(w, ev).find((s) => s.kind === 'pistol')!.loud ?? 1;
    };
    expect(heard('pistol')).toBe(1);
    expect(heard('silencedPistol')).toBe(V.silencedPistol.silencer!.loudness);
  });

  it('and have no flash to give the shooter away, and less alarming bullets ([D237])', () => {
    const shoot = (weapon: Loadout['weapon']) => {
      const w = world(arena({ squads: [squad] }), {
        ai: { tactics: { enabled: true } },
        bullets: { enabled: true },
      });
      const id = soldierAt(w, { x: 200, y: 500 }, { roleId: kit('recon', { weapon }) });
      const s = getSoldier(w, id)!;
      const hidden = soldierVisibility(w, s);
      const res = fireGun(w, id, s, 0, 'sniper', 'player', undefined, s);
      expect(res).toBeTruthy();
      expect(s.lastFiredTick).toBe(w.state.tick); // it did fire, as far as its own AI knows
      const b = w.state.bullets![0]!;
      // The bullet alone, the same damage for both, flown a bit from its shooter.
      b.shot.damage = 50;
      b.x += 100;
      b.travelled = 100;
      const seen = soldierVisibility(w, s) - hidden;
      w.state.soldiers = w.state.soldiers.filter((x) => x.id !== id);
      stepField(w);
      const f = fieldOf(w, 'enemy')!;
      const danger = dangerAt(f, cellIndex(f, { x: b.x, y: b.y }));
      const stopped = ofKind(run(w, 300), 'bulletStopped');
      return {
        seen,
        danger,
        impact: soundsOf(w, stopped).find((x) => x.kind === 'impact')!.loud ?? 1,
      };
    };
    const at = shoot('silencedSniper');
    const plain = shoot('sniper');
    const share = V.silencedSniper.silencer!.danger;
    expect(plain.seen).toBeGreaterThan(0);
    expect(at.seen).toBe(0);
    expect(plain.danger).toBeGreaterThan(0);
    expect(at.danger).toBeCloseTo(plain.danger * share);
    expect([plain.impact, at.impact]).toEqual([1, share]);
  });
});

describe('Molotovs as gear ([D234])', () => {
  it('and frags each have their own cooldown; the gun waits ([D261])', () => {
    const w = world(arena());
    const id = soldierAt(
      w,
      { x: 200, y: 500 },
      { roleId: kit('infantry', { gear: ['frag', 'molotov'] }) },
    );
    const both = run(w, 3, { [id]: fire({ frag: true, molotov: true, aimDistance: 200 }) });
    expect(ofKind(both, 'grenadeThrown').map((e) => !!e.molotov)).toEqual([false, true]);
    expect(ofKind(both, 'shotFired')).toHaveLength(0);
    const lo = getView(w, id).soldiers[0]!.loadout!;
    expect(lo.frag).toBeGreaterThan(0.9);
    expect(lo.molotov).toBeGreaterThan(0.9);
    run(w, secondsToTicks(T.loadout.gear.frag.cooldownSeconds));
    const next = getView(w, id).soldiers[0]!.loadout!;
    expect(next.frag).toBe(0);
    expect(next.molotov).toBeGreaterThan(0); // the longer one
  });

  it('a flamethrower kit sprays fire', () => {
    const w = world(arena());
    const role = kit('demolitions', { weapon: 'flamethrower' });
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId: role });
    expect(ofKind(run(w, 30, { [id]: fire() }), 'flameSprayed').length).toBeGreaterThan(2);
  });
});

describe('echoes of the new kit', () => {
  const role = kit('heavy', { weapon: 'lmg', gear: ['frag', 'molotov'] });
  const options = { map: arena(), tuning: T, from: { kind: 'start' } as const };

  it('fire the same bullets, throw both, and call the reload', () => {
    const a = new Attempt({
      ...options,
      soldiers: [],
      attempt: 1,
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0, roleId: role },
    });
    const seen = (events: readonly { kind: string }[]) => ({
      shots: ofKind(events as never, 'shotFired').length,
      thrown: ofKind(events as never, 'grenadeThrown').map((e) => !!e.molotov),
      empty: ofKind(events as never, 'reloading').filter((e) => e.empty).length,
    });
    const live = [];
    const damage = new Set<number>();
    while (a.leadInTicksLeft() > 0) a.step();
    for (let i = 0; i < 500; i++) {
      live.push(...a.step(fire({ aimDistance: 220, frag: i === 30, molotov: i === 60 })).events);
      for (const b of a.world.state.bullets ?? []) damage.add(b.shot.damage);
    }
    expect([...damage]).toEqual([V.lmg.damage]);
    expect(seen(live).thrown).toEqual([false, true]);
    expect(seen(live).empty).toBeGreaterThanOrEqual(1);
    const end = a.tick;
    const records = addSegment(
      [],
      { soldierId: 'S1', spawnPointId: 'a', roleId: role },
      a.finish('stepOut').liveSegment!,
    );
    const b = new Attempt({ ...options, soldiers: records, attempt: 2, live: null });
    const echo = [];
    const echoDamage = new Set<number>();
    while (b.tick < end) {
      echo.push(...b.step().events);
      for (const x of b.world.state.bullets ?? []) echoDamage.add(x.shot.damage);
    }
    expect(seen(echo)).toEqual(seen(live));
    expect([...echoDamage]).toEqual([V.lmg.damage]);
    expect(ofKind(echo, 'echoDivergence')).toEqual([]);
  });
});

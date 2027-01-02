import { describe, expect, it } from 'vitest';
import { kitId, rigId, startLoadout, startRig, veteranOf } from '../../content/loadouts';
import { freeRole, isDeployable } from '../../content/roles';
import { soldierIdentity } from '../../content/soldier-names';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { KitId, LaneTruth, MissionState, RoleId } from '../../contracts/mission';
import { reloadScale } from '../../sim/combat/guns';
import { driveOf, sightShare, soldierMaxHp, soldierSpeed } from '../../sim/entities/soldier';
import type { SimEvent } from '../../sim/events';
import type { TapeFrame } from '../../sim/tape/tape';
import { afterBattle, EMPTY_ROSTER, levelAt, parseRoster, veteranRole } from '../veterans';
import { cooldownLeft } from '../cooldowns';
import { MISSION_03 } from '../../content/maps/mission-03';

const T = DEFAULT_TUNING.veterans;
const RIFLE = kitId(startLoadout('infantry'));
const SHIELD = kitId(startLoadout('support'));
const TANK = rigId(startRig('tank'));
const WIN = 600;

const hit = (
  by: string | undefined,
  target: string,
  amount: number,
  stopped?: number,
): SimEvent => ({
  kind: 'damaged',
  tick: 10,
  target,
  amount,
  ...(by ? { by } : {}),
  ...(stopped ? { stopped } : {}),
});
const frames = (events: SimEvent[], tick = 10) =>
  [{ tick, view: { events, soldiers: [] } }] as unknown as TapeFrame[];

type End = LaneTruth['end'];
const O: End = { kind: 'open', tick: 300 };
const X: End = { kind: 'death', tick: 300 };
function battle(...who: [RoleId, End][]): MissionState {
  return {
    schemaVersion: 1,
    missionId: 'omaha',
    attemptCount: 1,
    soldiers: who.map(([roleId], i) => ({
      id: `S${i + 1}`,
      ordinal: i + 1,
      spawnPointId: 'a',
      spawnTick: 0,
      roleId,
      segments: [],
    })),
    lanes: who.map(([, end], i) => ({
      soldierId: `S${i + 1}`,
      recordedFrom: 0,
      recordedTo: 300,
      spans: [],
      end,
      markers: [],
    })),
    completed: { attempt: 1, tick: WIN, bySoldierId: 'S1' },
  };
}

describe('who becomes a veteran', () => {
  it('everyone alive at the win, O’s too, under the name they had in the battle', () => {
    const m = battle(
      [RIFLE, O],
      [SHIELD, X],
      [TANK, { kind: 'death', tick: WIN + 1 }],
      [RIFLE, { kind: 'neverSpawned' }],
    );
    const { roster, rows } = afterBattle(EMPTY_ROSTER, m, [], T)!;
    expect(roster.soldiers.map((v) => v.kit)).toEqual([RIFLE, TANK]);
    expect(rows.map((r) => r.fallen)).toEqual([false, false, true]);
    expect(soldierIdentity('', veteranRole(roster.soldiers[0]!, T))).toEqual(
      soldierIdentity('S1', RIFLE, 'omaha'),
    );
  });

  it('is nobody while it isn’t won', () => {
    const { completed: _, ...m } = battle([RIFLE, O]);
    expect(afterBattle(EMPTY_ROSTER, m, [], T)).toBeNull();
  });

  it('a veteran sent again keeps their place, or is gone for good', () => {
    const one = afterBattle(EMPTY_ROSTER, battle([RIFLE, O]), frames([hit('S1', 'E1', 350)]), T)!;
    const vet = veteranRole(one.roster.soldiers[0]!, T);
    const again = afterBattle(one.roster, battle([vet, O]), frames([hit('S1', 'E1', 300)]), T)!;
    expect(again.roster.soldiers).toEqual([{ ...one.roster.soldiers[0]!, xp: 650 }]);
    const dead = afterBattle(one.roster, battle([vet, X], [RIFLE, O]), [], T)!;
    expect(dead.roster.soldiers.map((v) => v.serial)).toEqual([2]);
    // Another battle left halfway still has them in it: that doesn't bring them back.
    expect(afterBattle(dead.roster, battle([vet, O]), [], T)!.roster).toEqual(dead.roster);
  });
});

describe('experience', () => {
  const xp = (events: SimEvent[], tick?: number) =>
    afterBattle(EMPTY_ROSTER, battle([SHIELD, O], [RIFLE, O]), frames(events, tick), T)!.roster
      .soldiers[0]!.xp;

  it('a Shield who only soaks up bullets still levels up', () => {
    const got = xp(Array.from({ length: 20 }, () => hit('E1', 'S1', 2, 18)));
    expect(got).toBe(200);
    expect(levelAt(got, T).level).toBe(2);
  });

  it('is for what the two sides do to each other, before the win', () => {
    expect(xp([hit('S1', 'E1', 40)])).toBe(40);
    expect(xp([hit('S1', 'S1', 40), hit('S2', 'S1', 40), hit('S1', 'S2', 40)])).toBe(0);
    expect(xp([hit(undefined, 'S1', 40)])).toBe(0);
    expect(xp([hit('S1', 'E1', 40)], WIN + 1)).toBe(0);
  });

  it('fills up the levels to the top one', () => {
    expect(levelAt(0, T)).toEqual({ level: 1, share: 0 });
    expect(levelAt(200, T)).toEqual({ level: 2, share: 0.5 });
    expect(levelAt(1e9, T)).toEqual({ level: T.levels.length + 1, share: 1 });
  });
});

describe('sending one', () => {
  const at = (kit: KitId, xp: number) => veteranRole({ serial: 4, kit, name: 2, rank: 0, xp }, T);

  it('is a little better at everything but damage, and no better at level 1', () => {
    const t = DEFAULT_TUNING;
    const stats = (r: RoleId) =>
      [soldierMaxHp(t, r), soldierSpeed(t, r), sightShare(t, r), 1 / reloadScale(t, r)] as const;
    expect(stats(at(RIFLE, 0))).toEqual(stats(RIFLE));
    const top = stats(at(RIFLE, 1e6));
    stats(RIFLE).forEach((n, i) => expect(top[i]).toBeGreaterThan(n));
    expect(soldierMaxHp(t, at(TANK, 1e6))).toBeGreaterThan(soldierMaxHp(t, TANK));
    expect(driveOf(t, at(TANK, 1e6))!.maxSpeed).toBeGreaterThan(driveOf(t, TANK)!.maxSpeed);
  });

  it('needs no cooldown, but counts as their class', () => {
    const left = (sent: RoleId[], role: RoleId) =>
      cooldownLeft(
        MISSION_03,
        'west',
        sent.map((roleId, i) => ({ id: `S${i + 1}`, spawnPointId: 'west', roleId })),
        DEFAULT_TUNING.cooldowns,
        role,
        undefined,
      );
    expect(left([], TANK)).toBe(7);
    expect(left([], at(TANK, 0))).toBe(0);
    expect(left([at(TANK, 0)], TANK)).toBe(14);
  });

  it('can’t come from a friend, who would say themselves how good theirs is', () => {
    expect(isDeployable(at(RIFLE, 1e6))).toBe(false);
    expect(isDeployable(at(TANK, 1e6))).toBe(false);
    expect(veteranOf(`${RIFLE}@nonsense` as KitId)).toBeNull();
    expect(freeRole([RIFLE])).toBe(RIFLE);
  });
});

it('reads a saved roster, leaving out what it can’t read', () => {
  const { roster } = afterBattle(EMPTY_ROSTER, battle([RIFLE, O], [TANK, O]), [], T)!;
  expect(parseRoster(JSON.parse(JSON.stringify(roster)))).toEqual(roster);
  expect(parseRoster({ next: 1, soldiers: [null, { kit: 'x' }, roster.soldiers[1]] })).toEqual({
    next: 3,
    soldiers: [roster.soldiers[1]],
  });
  expect(parseRoster(undefined)).toEqual(EMPTY_ROSTER);
});

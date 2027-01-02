import { expect, it } from 'vitest';
import type { RoleId } from '../contracts/mission';
import { defaultLoadouts, vehicleOf } from '../content/loadouts';
import { findMap } from '../content/maps';
import { baseRole, rosterOf } from '../content/roles';
import { cooldownOf } from '../content/cooldowns';
import { CAMPAIGN_AUTOPILOT, DEFAULT_TUNING } from '../content/tuning';
import type { SoldierPerformance } from '../sim/tape/soldier-performance';
import { arena } from '../sim/__tests__/helpers';
import { heavyTargets, isForHeavy, openGround } from './autopilot-roles';
import { chooseAutopilotRole } from './campaign-autopilot';

const cooldown = (r: RoleId) => cooldownOf(r, DEFAULT_TUNING.cooldowns);

const life = (id: string, role: RoleId): SoldierPerformance => ({
  id,
  role,
  team: 'player',
  damageDone: 60,
  damageTaken: 0,
  shots: 0,
  resolvedShots: 0,
  hits: 0,
  distance: 0,
  kills: 0,
  interactions: 0,
});

it('sends rifles more than shotguns across open ground, and mixes its classes', () => {
  const map = findMap('pegasus')!;
  const rows: SoldierPerformance[] = [];
  const picks: string[] = [];
  let longest = 0;
  let run = 0;
  for (let i = 0; i < 200; i++) {
    const role = chooseAutopilotRole(
      `open:${i}`,
      // Ready in turn, as their cooldowns have it: now and then only the rifle is.
      (r) => vehicleOf(r) === null && (i % 3 === 0 || cooldown(r) === 0),
      rows,
      cooldown,
      undefined,
      rosterOf(defaultLoadouts()),
      { map, tuning: DEFAULT_TUNING },
      rows.map((row) => row.role),
    );
    rows.push(life(`S${i + 1}`, role));
    run = picks.at(-1) === baseRole(role) ? run + 1 : 1;
    longest = Math.max(longest, run);
    picks.push(baseRole(role));
  }
  const count = (r: string) => picks.filter((p) => p === r).length;
  expect(count('rifleman')).toBeGreaterThan(count('shotgun') * 1.5);
  expect(count('shotgun')).toBeGreaterThan(0);
  expect(longest).toBeLessThan(12);
});

it('tells open fields from close quarters', () => {
  const cap = CAMPAIGN_AUTOPILOT.roleOpenGround;
  const squads = [
    { id: 'q', order: { kind: 'guard' as const }, members: [{ position: { x: 500, y: 500 } }] },
  ];
  const room = [
    { x: 400, y: 400, w: 200, h: 20 },
    { x: 400, y: 580, w: 200, h: 20 },
    { x: 400, y: 400, w: 20, h: 200 },
    { x: 580, y: 400, w: 20, h: 200 },
  ];
  expect(openGround(arena({ squads, walls: [] }), cap)).toBeGreaterThan(cap * 0.9);
  expect(openGround(arena({ squads, walls: room }), cap)).toBeLessThan(cap / 3);
});

it('sends demolitions only when something needs blowing up', () => {
  const none = { viewAt: () => null };
  const guard = (role?: 'tank') => ({
    squads: [
      {
        id: 'q',
        order: { kind: 'guard' as const },
        members: [{ position: { x: 500, y: 500 }, ...(role ? { role } : {}) }],
      },
    ],
  });
  expect(heavyTargets(arena(guard()), none, 0)).toBe(false);
  expect(heavyTargets(arena(guard('tank')), none, 0)).toBe(true);
  // On tape: a tank that only turns up later counts, one that's already dead doesn't.
  const tank = (alive: (t: number) => boolean) => ({
    viewAt: (t: number) =>
      t > 600
        ? null
        : ({
            soldiers: [{ role: 'enemy', roleId: 'tank', alive: alive(t) }],
            turrets: [],
            objectives: [],
          } as never),
  });
  expect(
    heavyTargets(
      arena(guard()),
      tank((t) => t >= 300),
      0,
    ),
  ).toBe(true);
  expect(
    heavyTargets(
      arena(guard('tank')),
      tank((t) => t < 300),
      360,
    ),
  ).toBe(false);

  const roles = rosterOf(defaultLoadouts());
  const picks = (heavy: boolean) =>
    Array.from({ length: 200 }, (_, i) =>
      chooseAutopilotRole(
        `h${i}`,
        () => true,
        [],
        cooldown,
        undefined,
        roles,
        undefined,
        [],
        heavy,
      ),
    );
  expect(picks(false).some(isForHeavy)).toBe(false);
  expect(picks(true).some(isForHeavy)).toBe(true);
});

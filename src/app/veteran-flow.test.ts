import { expect, it } from 'vitest';
import { kitId, startLoadout, veteranOf } from '../content/loadouts';
import { MISSION_03 } from '../content/maps/mission-03';
import { loadMission } from '../persistence/mission-store';
import { getSoldier } from '../sim/sim';
import { soldierMaxHp } from '../sim/entities/soldier';
import { veteranRole } from '../timeline/veterans';
import { createHarness } from './test-harness';
import { DEFAULT_TUNING } from '../content/tuning';
import { roleReadiness } from '../ui/respawn/respawn-model';

const RIFLE = kitId(startLoadout('infantry'));
const HEAVY = kitId(startLoadout('heavy'));
const VET = veteranRole(
  { serial: 7, kit: HEAVY, name: 3, rank: 1, xp: 2000 },
  DEFAULT_TUNING.veterans,
);

it('a veteran comes at once, once, and their echo is as good as they were', async () => {
  const h = createHarness({
    map: { ...MISSION_03, roles: [RIFLE, HEAVY] },
    veterans: () => [VET],
  });
  await h.game.boot();
  await h.game.newMission();
  const { props } = h.ui.current!;
  expect(props.veterans).toEqual([VET]);
  const first = props.options[0]!;
  expect(roleReadiness(props, first, HEAVY).left).toBeGreaterThan(0);
  expect(roleReadiness(props, first, VET)).toMatchObject({ left: 0, blocked: null });

  props.onRole!(VET);
  await h.play('breach-capture');
  await h.settle();
  const s1 = h.game.mission.soldiers[0]!;
  expect(s1.roleId).toBe(VET);
  const saved = await loadMission(h.store, MISSION_03.id);
  expect(saved.ok && saved.state.soldiers[0]!.roleId).toBe(VET);

  // Once per battle; the same class is picked next, but it's on cooldown now.
  expect(h.ui.current!.props.veterans).toEqual([]);
  expect(h.ui.current!.props.roleId).toBe(HEAVY);
  const lived = h.game.tape.all().map((f) => f.view.soldiers.find((s) => s.id === 'S1'));

  await h.play('breach-win');
  const world = h.runs[1]!.run.attempt.world;
  const echo = getSoldier(world, 'S1')!;
  expect(veteranOf(echo.roleId)?.level).toBe(veteranOf(VET)!.level);
  expect(echo.hp).toBe(soldierMaxHp(h.game.tuning, VET));
  // Tick for tick where they walked.
  for (const [i, f] of h.game.tape.all().slice(0, 300).entries()) {
    const now = f.view.soldiers.find((s) => s.id === 'S1');
    expect([now?.x, now?.y]).toEqual([lived[i]?.x, lived[i]?.y]);
  }
  expect(h.game.mission.soldiers.some((s) => s.id !== 'S1' && veteranOf(s.roleId))).toBe(false);
});

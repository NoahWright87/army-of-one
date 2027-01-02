import { defaultLoadouts, kitsOf } from '../../content/loadouts';
import { rosterOf } from '../../content/roles';
import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { BLOCK_TUNING } from '../../content/tuning';
import {
  attackable,
  campaignBudget,
  campaignWon,
  enemyGrowth,
  finishLevel,
  hqLevel,
  levelGraph,
  levelSettings,
  levelTags,
  newCampaign,
  openRoles,
  parseCampaign,
  settingsFor,
  startLevel,
  takeLevel,
  loadoutsOpen,
  withLoadouts,
  difficultyOpen,
  withDifficulty,
  withBlockSet,
  blockSetWarnings,
  campaignBlocks,
  type CampaignState,
  type LevelResult,
} from '../campaign';
import { generateWorld } from '../world';
import { newBlock } from '../block';

const world = generateWorld(OFFICIAL_BLOCKS, { seed: 11 });
const MIN = 60 * 60; // ticks per minute

function result(level: number, over: Partial<LevelResult> = {}): LevelResult {
  return {
    level,
    battleTicks: 2 * MIN,
    spawned: 6,
    lost: 3,
    survivors: { infantry: 2, heavy: 1 },
    ...over,
  };
}

function start(c: CampaignState, level: number): CampaignState {
  return startLevel(world, c, levelSettings(world, c, level, `m-${level}`));
}

describe('campaign map', () => {
  it('starts with the levels the start edge leads into', () => {
    const c = newCampaign(11);
    const first = [...new Set(world.crossings.filter((x) => x.a === -1).map((x) => x.b))].sort(
      (p, q) => p - q,
    );
    expect(attackable(world, c)).toEqual(first);
  });

  it('taking a level opens the levels it has crossings to', () => {
    let c = newCampaign(11);
    const lv = attackable(world, c)[0]!;
    c = takeLevel(world, c, lv);
    const next = attackable(world, c);
    expect(next).not.toContain(lv);
    const linked = world.crossings
      .filter((x) => x.a === lv || x.b === lv)
      .map((x) => (x.a === lv ? x.b : x.a))
      .filter((o) => o >= 0 && o !== lv);
    for (const o of linked) expect(next).toContain(o);
  });

  it('is won by working through to the HQ', () => {
    let c = newCampaign(11);
    const hq = hqLevel(world);
    expect(world.levels[hq]!.kind).toBe('base');
    for (let i = 0; i < world.levels.length && !campaignWon(world, c); i++) {
      const opts = attackable(world, c);
      c = takeLevel(world, c, opts.includes(hq) ? hq : opts[0]!);
    }
    expect(campaignWon(world, c)).toBe(true);
    expect(attackable(world, c)).toEqual([]);
  });
});

describe('one level at a time', () => {
  /** A campaign with at least two levels to choose from. */
  function twoChoices(): CampaignState {
    let c = newCampaign(11);
    while (attackable(world, c).length < 2) c = takeLevel(world, c, attackable(world, c)[0]!);
    return c;
  }

  it('only the active level can be entered until it is won', () => {
    const c0 = twoChoices();
    const [a, b] = attackable(world, c0);
    const c1 = start(c0, a!);
    expect(attackable(world, c1)).toEqual([a]);
    expect(start(c1, b!)).toBe(c1); // another level can't be started
    expect(settingsFor(c1, `m-${a}`)?.level).toBe(a);
    const c2 = finishLevel(world, c1, result(a!));
    expect(c2.active).toBeNull();
    expect(attackable(world, c2)).toContain(b);
    // Its settings stay findable for its results and replay.
    expect(settingsFor(c2, `m-${a}`)?.level).toBe(a);
  });

  it("can't start a level that isn't next to held ground", () => {
    const c = newCampaign(11);
    const far = world.levels.find((l) => !attackable(world, c).includes(l.index))!;
    expect(start(c, far.index).active).toBeNull();
  });

  it('a result for another level changes nothing', () => {
    const c0 = twoChoices();
    const [a, b] = attackable(world, c0);
    const c1 = start(c0, a!);
    expect(finishLevel(world, c1, result(b!))).toBe(c1);
    expect(finishLevel(world, c0, result(a!))).toBe(c0);
  });
});

describe('carry-over', () => {
  it('battle time and the result, with who survived, carry over', () => {
    let c = newCampaign(11);
    const a = attackable(world, c)[0]!;
    c = finishLevel(world, start(c, a), result(a));
    expect(c.battleTicks).toBe(2 * MIN);
    expect(c.results).toHaveLength(1);
    expect(c.results[0]!.settings?.level).toBe(a);
    expect(c.results[0]!.survivors).toEqual({ infantry: 2, heavy: 1 });
  });

  it('every class and vehicle is open', () => {
    let c = newCampaign(11);
    expect(openRoles(c)).toEqual(rosterOf(defaultLoadouts()));
    c = takeLevel(world, c, attackable(world, c)[0]!);
    expect(openRoles(c)).toEqual(rosterOf(defaultLoadouts()));
  });

  it('loadouts are fixed once, and every level is played with them', () => {
    const mine = defaultLoadouts();
    mine.infantry = { ...mine.infantry, weapon: 'smg', armor: 'heavy', gear: ['boots'] };
    let c = newCampaign(11);
    expect(loadoutsOpen(c)).toBe(true);
    c = withLoadouts(c, mine);
    expect(loadoutsOpen(c)).toBe(false);
    expect(withLoadouts(c, defaultLoadouts())).toBe(c);
    c = start(c, attackable(world, c)[0]!);
    expect(c.active!.roles).toEqual(rosterOf(mine));
    const back = parseCampaign(JSON.parse(JSON.stringify(c)))!;
    expect(back.active!.roles).toEqual(rosterOf(mine));
    expect(back.loadouts).toEqual(kitsOf(mine));
  });

  it('a campaign saved before loadouts carries on: roles become classes', () => {
    const c = start(newCampaign(11), attackable(world, newCampaign(11))[0]!);
    const old = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
    const active = { ...(old.active as object), roles: ['rifleman', 'gunner'] };
    const back = parseCampaign({ ...old, unlocked: ['smg'], active })!;
    expect(back.active!.roles).toEqual(rosterOf(defaultLoadouts()));
    expect(loadoutsOpen(back)).toBe(false);
    // Saved with classes but plain vehicles: the vehicles as they come.
    const plain = rosterOf(defaultLoadouts()).map((id) =>
      /truck|tank|sidecar/.test(id) ? id.slice(4).split('/')[0] : id,
    );
    const later = parseCampaign({ ...old, active: { ...(old.active as object), roles: plain } })!;
    expect(later.active!.roles).toEqual(rosterOf(defaultLoadouts()));
    // Between levels, there's still a choice to make before the next attack.
    const idle = parseCampaign({ ...old, unlocked: ['smg'], active: null })!;
    expect(loadoutsOpen(idle)).toBe(true);
  });

  it('a campaign saved with money carries on without it', () => {
    let c = newCampaign(11);
    const a = attackable(world, c)[0]!;
    c = finishLevel(world, start(c, a), result(a));
    c = start(c, attackable(world, c)[0]!);
    const settings = { startMoney: 240, incomePerSecond: 1.5, reserves: { heavy: 1 } };
    const won = { startMoney: 100, endMoney: 240, earned: 300, spent: 160, reservesUsed: {} };
    const old = {
      ...c,
      money: 240,
      incomeBonus: 0.5,
      tech: 3,
      reserves: { heavy: 1 },
      active: { ...c.active!, ...settings },
      results: c.results.map((x) => ({
        ...x,
        ...won,
        techGained: 2,
        incomeGained: 0.5,
        settings: { ...x.settings!, ...settings },
      })),
    };
    expect(parseCampaign(JSON.parse(JSON.stringify(old)))).toEqual(
      parseCampaign(JSON.parse(JSON.stringify(c))),
    );
  });
});

describe('level tags', () => {
  const tags = levelTags(world);

  it('are deterministic', () => {
    expect(levelTags(generateWorld(OFFICIAL_BLOCKS, { seed: 11 }))).toEqual(tags);
  });

  it('dead ends off the way to the HQ are held by Elite enemies, the HQ by none', () => {
    const g = levelGraph(world);
    const ends = world.levels.filter(
      ({ index: lv }) => lv !== world.hq && !g.route.includes(lv) && g.degree[lv]! <= 1,
    );
    for (const { index } of ends) expect(tags[index]).toEqual([{ kind: 'elite' }]);
    expect(tags[world.hq]).toEqual([]);
  });
});

describe('enemy funds', () => {
  it('grow with battle time from each level’s own budget to full, × Elite', () => {
    const c0 = newCampaign(11);
    const tags = levelTags(world);
    const plain = world.levels.find(
      (l) =>
        l.index !== world.hq &&
        !tags[l.index]!.some((t) => t.kind === 'elite') &&
        l.budget < l.maxBudget,
    )!;
    expect(campaignBudget(world, c0, plain.index)).toBe(plain.budget);
    const half: CampaignState = {
      ...c0,
      battleTicks: (BLOCK_TUNING.campaign.minutesToFull / 2) * MIN,
    };
    expect(enemyGrowth(half)).toBeCloseTo(0.5);
    const mid = campaignBudget(world, half, plain.index);
    expect(mid).toBeGreaterThan(plain.budget);
    expect(mid).toBeLessThan(plain.maxBudget);
    const full: CampaignState = { ...c0, battleTicks: 999 * MIN };
    expect(campaignBudget(world, full, plain.index)).toBe(plain.maxBudget);

    const elite = world.levels.find((l) => tags[l.index]![0]?.kind === 'elite')!;
    const own = Math.min(elite.budget, elite.maxBudget);
    expect(campaignBudget(world, c0, elite.index)).toBe(
      Math.round(Math.min(elite.maxBudget, own * BLOCK_TUNING.campaign.eliteBudget)),
    );
  });
});

describe('saving', () => {
  it('round-trips through JSON and rejects junk and older versions', () => {
    let c = withLoadouts(newCampaign(11, [OFFICIAL_BLOCKS[0]!]), defaultLoadouts());
    const a = attackable(world, c)[0]!;
    c = finishLevel(world, start(c, a), result(a));
    c = start(c, attackable(world, c)[0]!);
    expect(parseCampaign(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(parseCampaign({ version: 2, seed: 1, includeMine: false, taken: [] })).toBeNull();
    expect(parseCampaign({ ...c, battleTicks: 'long' })).toBeNull();
    expect(parseCampaign(null)).toBeNull();
  });
});

describe('difficulty', () => {
  it('scales enemy budgets, and is fixed once a level is attacked', () => {
    const normal = newCampaign(11);
    const easy = withDifficulty(normal, 'easy');
    const hard = withDifficulty(normal, 'hard');
    const lv = world.levels.find((l) => l.index !== world.hq && l.budget * 2 < l.maxBudget)!;
    const b = (c: CampaignState) => campaignBudget(world, c, lv.index);
    expect(b(easy)).toBeLessThan(b(normal));
    expect(b(hard)).toBeGreaterThan(b(normal));

    const started = start(easy, attackable(world, easy)[0]!);
    expect(difficultyOpen(started)).toBe(false);
    expect(withDifficulty(started, 'hard')).toBe(started);
    // Saved before difficulty existed: Normal.
    const old = JSON.parse(JSON.stringify(normal));
    delete old.difficulty;
    expect(parseCampaign(old)?.difficulty).toBe('normal');
  });
});

describe('block sets', () => {
  const mine = [
    { ...newBlock('my-hq', 'HQ'), role: 'hq' as const },
    { ...newBlock('my-start', 'Start'), role: 'start' as const },
    newBlock('my-field', 'Field'),
  ];
  it('official, official + mine, only mine; chosen before the first attack only', () => {
    const c = newCampaign(7, mine, 'normal', 'mine');
    expect(campaignBlocks(c).map((b) => b.id)).toEqual(['my-hq', 'my-start', 'my-field']);
    const mixed = withBlockSet(c, 'mixed', mine);
    expect(campaignBlocks(mixed).length).toBe(OFFICIAL_BLOCKS.length + 3);
    const official = withBlockSet(c, 'official', mine);
    expect(official.blocks).toEqual([]);
    expect(campaignBlocks(official).length).toBe(OFFICIAL_BLOCKS.length);
    // Not without saved blocks, and not once a level has been taken.
    expect(withBlockSet(newCampaign(7), 'mine', []).blockSet).toBe('official');
    expect(withBlockSet({ ...c, taken: [0] }, 'official', mine).blockSet).toBe('mine');
  });

  it('warns what a set lacks', () => {
    expect(blockSetWarnings(mine)).toEqual(['campaign.blocks.few']);
    expect(blockSetWarnings([newBlock('x', 'x')])).toEqual([
      'campaign.blocks.noHq',
      'campaign.blocks.noStart',
      'campaign.blocks.few',
    ]);
  });

  it('old saves keep their blocks: includeMine became official + mine', () => {
    const c = newCampaign(7, mine, 'normal', 'mixed');
    const { blockSet: _b, ...rest } = c;
    void _b;
    expect(
      parseCampaign(JSON.parse(JSON.stringify({ ...rest, includeMine: true })))?.blockSet,
    ).toBe('mixed');
  });
});

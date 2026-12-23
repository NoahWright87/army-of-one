import { defaultLoadouts, kitsOf } from '../../content/loadouts';
import { rosterOf } from '../../content/roles';
import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { BLOCK_TUNING, DEFAULT_TUNING } from '../../content/tuning';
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
    startMoney: 100,
    endMoney: 240,
    earned: 300,
    spent: 160,
    spawned: 6,
    lost: 3,
    reservesUsed: {},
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

describe('one level at a time ([D122])', () => {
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

describe('carry-over ([D117], [D118], [D120])', () => {
  it('money, reserves, battle time and the result carry over', () => {
    let c = newCampaign(11);
    expect(c.money).toBe(DEFAULT_TUNING.economy.startMoney);
    const a = attackable(world, c)[0]!;
    c = start(c, a);
    c = finishLevel(world, c, result(a));
    expect(c.money).toBe(240);
    expect(c.reserves).toEqual({ infantry: 2, heavy: 1 });
    expect(c.battleTicks).toBe(2 * MIN);
    expect(c.results).toHaveLength(1);
    expect(c.results[0]!.settings?.level).toBe(a);

    // The next level starts with them; using a reserve and losing everyone leaves the rest.
    const b = attackable(world, c)[0]!;
    c = start(c, b);
    expect(c.active!.startMoney).toBe(240);
    expect(c.active!.reserves).toEqual({ infantry: 2, heavy: 1 });
    c = finishLevel(
      world,
      c,
      result(b, { endMoney: -30, reservesUsed: { heavy: 1 }, survivors: { tank: 1 } }),
    );
    expect(c.money).toBe(0); // debt doesn't carry
    expect(c.reserves).toEqual({ infantry: 2, tank: 1 });
  });

  it('every class and vehicle is open; tech points add up but buy nothing ([D230])', () => {
    let c = newCampaign(11);
    expect(openRoles(c)).toEqual(rosterOf(defaultLoadouts()));
    const lv = attackable(world, c)[0]!;
    c = takeLevel(world, c, lv);
    const earned = levelTags(world)[lv]!.reduce((n, t) => n + (t.kind === 'tech' ? t.n : 0), 0);
    expect(earned).toBeGreaterThanOrEqual(1);
    expect(c.tech).toBe(BLOCK_TUNING.campaign.techStart + earned);
    expect(openRoles(c)).toEqual(rosterOf(defaultLoadouts()));
  });

  it('loadouts are fixed once, and every level is played with them ([D232])', () => {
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

  it('a campaign saved before loadouts carries on: roles become classes ([D227])', () => {
    const c = start(newCampaign(11), attackable(world, newCampaign(11))[0]!);
    const old = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
    const reserves = { rifleman: 1, grenadier: 2, gunner: 1, engineer: 1, shotgun: 1, tank: 1 };
    const active = { ...(old.active as object), roles: ['rifleman', 'gunner'], reserves };
    const back = parseCampaign({ ...old, unlocked: ['smg'], reserves, active })!;
    const now = { infantry: 3, heavy: 1, engineer: 2, tank: 1 };
    expect(back.reserves).toEqual(now);
    expect(back.active!.reserves).toEqual(now);
    expect(back.active!.roles).toEqual(rosterOf(defaultLoadouts()));
    expect(loadoutsOpen(back)).toBe(false);
    // Saved with classes but plain vehicles ([D239]): the vehicles as they come.
    const plain = rosterOf(defaultLoadouts()).map((id) =>
      /truck|tank|sidecar/.test(id) ? id.slice(4).split('/')[0] : id,
    );
    const later = parseCampaign({ ...old, active: { ...(old.active as object), roles: plain } })!;
    expect(later.active!.roles).toEqual(rosterOf(defaultLoadouts()));
    // Between levels, there's still a choice to make before the next attack.
    const idle = parseCampaign({ ...old, unlocked: ['smg'], reserves, active: null })!;
    expect(loadoutsOpen(idle)).toBe(true);
  });

  it('Income+ levels raise the income for the rest of the campaign', () => {
    const tags = levelTags(world);
    let c = newCampaign(11);
    for (let i = 0; i < world.levels.length && !campaignWon(world, c); i++) {
      c = takeLevel(world, c, attackable(world, c)[0]!);
    }
    const incomes = c.taken.filter((lv) => tags[lv]!.some((t) => t.kind === 'income')).length;
    expect(c.incomeBonus).toBeCloseTo(incomes * BLOCK_TUNING.campaign.incomeBonus);
  });
});

describe('level tags ([D121])', () => {
  const tags = levelTags(world);

  it('are deterministic', () => {
    expect(levelTags(generateWorld(OFFICIAL_BLOCKS, { seed: 11 }))).toEqual(tags);
  });

  it('every reachable level gives tech points, dead ends and elite ones more', () => {
    const g = levelGraph(world);
    for (const lv of world.levels) {
      if (g.dist[lv.index]! < 0) continue;
      const t = tags[lv.index]!;
      const tech = t.find((x) => x.kind === 'tech');
      expect(tech, `level ${lv.index}`).toBeDefined();
      const elite = t.some((x) => x.kind === 'elite');
      if (elite) expect((tech as { n: number }).n).toBeGreaterThan(1);
    }
  });

  it('Elite levels hold the big rewards', () => {
    for (const t of tags) {
      if (t.some((x) => x.kind === 'income')) expect(t[0]).toEqual({ kind: 'elite' });
    }
    expect(tags.flat().filter((x) => x.kind === 'income').length).toBeLessThanOrEqual(
      BLOCK_TUNING.campaign.incomeLevels,
    );
  });
});

describe('enemy funds ([D119])', () => {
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
    expect(parseCampaign({ ...c, reserves: { wizard: 2 } })).toBeNull();
    expect(parseCampaign(null)).toBeNull();
  });
});

describe('difficulty (PHASE16, [D134])', () => {
  it('scales enemy budgets and starting money, and is fixed once a level is attacked', () => {
    const normal = newCampaign(11);
    const easy = withDifficulty(normal, 'easy');
    const hard = withDifficulty(normal, 'hard');
    expect(easy.money).toBe(150);
    const lv = world.levels.find((l) => l.index !== world.hq && l.budget * 2 < l.maxBudget)!;
    const b = (c: CampaignState) => campaignBudget(world, c, lv.index);
    expect(b(easy)).toBeLessThan(b(normal));
    expect(b(hard)).toBeGreaterThan(b(normal));

    const started = start(easy, attackable(world, easy)[0]!);
    expect(difficultyOpen(started)).toBe(false);
    expect(withDifficulty(started, 'hard')).toBe(started);
    // Saved before PHASE16 (no difficulty): Normal.
    const old = JSON.parse(JSON.stringify(normal));
    delete old.difficulty;
    expect(parseCampaign(old)?.difficulty).toBe('normal');
  });
});

describe('(PHASE23) block sets ([D177])', () => {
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

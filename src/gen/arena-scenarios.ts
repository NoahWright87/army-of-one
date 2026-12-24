/**
 * Arena scenarios ([D142]): set-ups where one side *should* win if each role does its job and the
 * AI plays it well. `npm run arena` plays each one headless and reports win rates against the
 * expectation; the arena's Scenario menu loads one to watch. A failing scenario is a finding (AI,
 * balance or level design), not a broken build. Pure data.
 */
import type { BaseRoleId } from '../contracts/mission';
import type { ArenaConfig, ArenaPreset } from './arena';

export type ArenaExpect =
  /**
   * This side wins at least this share of fights (default 0.7). `held`: a dug-in side that's
   * still standing when time runs out held its ground: draws count as its wins.
   */
  | { winner: 'left' | 'right'; atLeast?: number; held?: boolean }
  /** Neither side wins more than 65 % of fights. */
  | { winner: 'even' }
  /** Left's win rate here beats its rate in scenario `than` by at least `by` (default 0.15). */
  | { better: string; by?: number };

export interface ArenaScenario {
  id: string;
  /** What it tests, at a glance. */
  title: string;
  expect: ArenaExpect;
  cfg: ArenaConfig;
}

type Units = Partial<Record<BaseRoleId, number>>;

function fight(
  left: Units,
  right: Units,
  more: Partial<ArenaConfig> = {},
  presets: [ArenaPreset, ArenaPreset] = ['normal', 'normal'],
  dugIn: 'left' | 'right' | null = null,
): ArenaConfig {
  return {
    left: { preset: presets[0], units: left, ...(dugIn === 'left' ? { dugIn: true } : {}) },
    right: { preset: presets[1], units: right, ...(dugIn === 'right' ? { dugIn: true } : {}) },
    barriers: {},
    ...more,
  };
}

const MIXED: Units = {
  rifleman: 2,
  smg: 1,
  gunner: 1,
  sniper: 1,
  grenadier: 1,
  medic: 1,
  shotgun: 1,
};

export const ARENA_SCENARIOS: readonly ArenaScenario[] = [
  // Sanity.
  {
    id: 'mirror',
    title: '5 riflemen a side: a coin toss',
    expect: { winner: 'even' },
    cfg: fight({ rifleman: 5 }, { rifleman: 5 }),
  },
  {
    id: 'mirror-mixed-town',
    title: 'The same mixed squad a side, in town: a coin toss',
    expect: { winner: 'even' },
    cfg: fight(MIXED, MIXED, { terrain: 'town' }),
  },
  {
    id: 'hard-vs-normal',
    title: 'Hard beats Normal (5 riflemen each)',
    expect: { winner: 'left', atLeast: 0.65 },
    cfg: fight({ rifleman: 5 }, { rifleman: 5 }, {}, ['hard', 'normal']),
  },
  {
    id: 'normal-vs-easy',
    title: 'Normal beats Easy (5 riflemen each)',
    expect: { winner: 'left', atLeast: 0.65 },
    cfg: fight({ rifleman: 5 }, { rifleman: 5 }, {}, ['normal', 'easy']),
  },
  // Numbers and medics.
  {
    id: 'blob-vs-one',
    title: '9 riflemen + a Medic crush 1 rifleman',
    expect: { winner: 'left', atLeast: 0.95 },
    cfg: fight({ rifleman: 9, medic: 1 }, { rifleman: 1 }),
  },
  {
    id: 'medics-not-invincible',
    title: '6 Medics lose to 4 riflemen',
    expect: { winner: 'right' },
    cfg: fight({ medic: 6 }, { rifleman: 4 }),
  },
  {
    id: 'medic-helps',
    title: 'A Medic in a squad of 4 beats a 5th rifleman',
    expect: { better: 'medic-baseline', by: 0.1 },
    cfg: fight({ rifleman: 4, medic: 1 }, { rifleman: 5 }),
  },
  {
    id: 'medic-baseline',
    title: '(baseline) 4 riflemen vs 5',
    expect: { winner: 'right', atLeast: 0.5 },
    cfg: fight({ rifleman: 4 }, { rifleman: 5 }),
  },
  // Snipers and shotguns: ground decides.
  {
    id: 'snipers-open',
    title: '3 Snipers beat 3 Shotgunners in the open',
    expect: { winner: 'left' },
    cfg: fight({ sniper: 3 }, { shotgun: 3 }, { size: 'large' }),
  },
  {
    id: 'snipers-town',
    title: '3 Shotgunners beat 3 Snipers in town',
    expect: { winner: 'right' },
    cfg: fight({ sniper: 3 }, { shotgun: 3 }, { terrain: 'town' }),
  },
  {
    id: 'snipers-indoors',
    title: '3 Shotgunners beat 3 Snipers indoors',
    expect: { winner: 'right' },
    cfg: fight({ sniper: 3 }, { shotgun: 3 }, { terrain: 'indoors' }),
  },
  {
    id: 'snipers-fog',
    title: 'Fog helps 3 Shotgunners against 3 Snipers',
    expect: { better: 'snipers-open-small', by: 0.15 },
    cfg: fight({ shotgun: 3 }, { sniper: 3 }, { weather: 'fog' }),
  },
  {
    id: 'snipers-open-small',
    title: '(baseline) 3 Shotgunners vs 3 Snipers, open, clear',
    expect: { winner: 'right', atLeast: 0.5 },
    cfg: fight({ shotgun: 3 }, { sniper: 3 }),
  },
  {
    id: 'shotgun-vs-rifle-indoors',
    title: '4 Shotgunners beat 4 riflemen indoors',
    expect: { winner: 'left' },
    cfg: fight({ shotgun: 4 }, { rifleman: 4 }, { terrain: 'indoors' }),
  },
  {
    id: 'shotgun-vs-rifle-open',
    title: '4 riflemen beat 4 Shotgunners on a large open field',
    expect: { winner: 'right' },
    cfg: fight({ shotgun: 4 }, { rifleman: 4 }, { size: 'large' }),
  },
  // Armor.
  {
    id: 'tank-vs-rifles',
    title: 'A Tank beats 8 riflemen',
    expect: { winner: 'left' },
    cfg: fight({ tank: 1 }, { rifleman: 8 }),
  },
  {
    id: 'tank-vs-bazookas',
    title: '3 Bazookas + 2 riflemen kill a Tank',
    expect: { winner: 'right' },
    cfg: fight({ tank: 1 }, { bazooka: 3, rifleman: 2 }),
  },
  {
    id: 'bazookas-vs-rifles',
    title: '3 riflemen beat 3 Bazookas (rockets are for armor)',
    expect: { winner: 'right' },
    cfg: fight({ bazooka: 3 }, { rifleman: 3 }),
  },
  {
    id: 'truck-vs-rifles',
    title: 'A Gun truck beats 4 riflemen',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ truck: 1 }, { rifleman: 4 }),
  },
  // Mixed vs mono.
  {
    id: 'mixed-vs-rifles',
    title: 'A mixed 8 beats 8 riflemen',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight(MIXED, { rifleman: 8 }, { terrain: 'rubble' }),
  },
  {
    id: 'mixed-vs-shotguns',
    title: 'A mixed 8 beats 8 Shotgunners in the open',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight(MIXED, { shotgun: 8 }, { size: 'large' }),
  },
  {
    id: 'mixed-vs-mgs',
    title: 'A mixed 8 beats 8 Machine Gunners in rubble',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight(MIXED, { gunner: 8 }, { terrain: 'rubble' }),
  },
  // Grenadiers want cover to throw over.
  {
    id: 'grenadiers-rubble',
    title: 'Grenadiers do better among cover than in the open',
    expect: { better: 'grenadiers-open', by: 0.15 },
    cfg: fight({ grenadier: 4 }, { rifleman: 4 }, { terrain: 'rubble' }),
  },
  {
    id: 'grenadiers-open',
    title: '(baseline) 4 Grenadiers vs 4 riflemen, open',
    expect: { winner: 'right', atLeast: 0.5 },
    cfg: fight({ grenadier: 4 }, { rifleman: 4 }),
  },
  {
    id: 'grenadiers-trenches',
    title: '4 Grenadiers beat 4 riflemen in trenches',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ grenadier: 4 }, { rifleman: 4 }, { terrain: 'trenches' }),
  },
  {
    id: 'mortars-trenches',
    title: '2 Mortars + 3 riflemen beat 5 riflemen in trenches',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ mortar: 2, rifleman: 3 }, { rifleman: 5 }, { terrain: 'trenches' }),
  },
  // Machine guns and shields.
  {
    id: 'mg-dug-in',
    title: 'An MG + 2 riflemen dug in hold off 5 riflemen',
    expect: { winner: 'left', atLeast: 0.6, held: true },
    cfg: fight({ gunner: 1, rifleman: 2 }, { rifleman: 5 }, {}, undefined, 'left'),
  },
  {
    id: 'shield-wall',
    title: '2 Shields + 4 riflemen beat 6 riflemen',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ shield: 2, rifleman: 4 }, { rifleman: 6 }),
  },
  // Scouts in fog.
  {
    id: 'scout-fog',
    title: 'A Scout wins the fog: 4 riflemen + Scout beat 5 riflemen',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ rifleman: 4, scout: 1 }, { rifleman: 5 }, { weather: 'fog', terrain: 'woods' }),
  },
  {
    id: 'scout-clear',
    title: '(baseline) 4 riflemen + Scout vs 5 riflemen, woods, clear',
    expect: { winner: 'right', atLeast: 0.5 },
    cfg: fight({ rifleman: 4, scout: 1 }, { rifleman: 5 }, { terrain: 'woods' }),
  },
  // Mines (the attackers are on the left: only they set mines off).
  {
    id: 'mines-baseline',
    title: 'No mines: 8 riflemen overrun 3 dug in far more often…',
    expect: { better: 'mines-no-engineer', by: 0.3 },
    cfg: fight({ rifleman: 8 }, { rifleman: 3 }, {}, undefined, 'right'),
  },
  {
    id: 'mines-no-engineer',
    title: '(baseline) …than through a minefield',
    expect: { winner: 'right', atLeast: 0.6, held: true },
    cfg: fight({ rifleman: 8 }, { rifleman: 3 }, { mines: 'right' }, undefined, 'right'),
  },
  {
    id: 'mines-engineer',
    title: 'An Engineer gets the attackers through the minefield',
    expect: { better: 'mines-no-engineer', by: 0.15 },
    cfg: fight(
      { rifleman: 7, engineer: 1 },
      { rifleman: 3 },
      { mines: 'right' },
      undefined,
      'right',
    ),
  },
  // Humans.
  {
    id: 'human-vs-hard',
    title: 'HUMAN stats beat CPU HARD (3 riflemen each)',
    expect: { winner: 'left', atLeast: 0.6 },
    cfg: fight({ rifleman: 3 }, { rifleman: 3 }, {}, ['human', 'hard']),
  },
];

export function arenaScenario(id: string): ArenaScenario | undefined {
  return ARENA_SCENARIOS.find((s) => s.id === id);
}

/** Whether a scenario's result meets its expectation (`rates`: left's win rate per scenario). */
export function judgeScenario(
  s: ArenaScenario,
  left: number,
  right: number,
  rates: ReadonlyMap<string, number>,
): boolean | null {
  const e = s.expect;
  if ('better' in e) {
    const other = rates.get(e.better);
    return other === undefined ? null : left - other >= (e.by ?? 0.15);
  }
  if (e.winner === 'even') return left <= 0.65 && right <= 0.65;
  const draws = Math.max(0, 1 - left - right);
  const won = (e.winner === 'left' ? left : right) + (e.held ? draws : 0);
  return won >= (e.atLeast ?? 0.7) - 1e-9;
}

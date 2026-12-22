/**
 * Arena scenarios, headless ([D142]): plays each scenario in `src/gen/arena-scenarios.ts` a number
 * of times and prints win rates against what should happen, plus how each side fought (what it
 * did once in contact, how tightly it bunched, how it died).
 *
 *   npm run arena                          # every scenario, 20 fights each
 *   npm run arena -- --runs 40 --only snipers-town,snipers-open --stats
 *   npm run arena -- --left rifleman:5,medic:1 --right rifleman:6 --terrain town --size large
 *                    [--barriers sandbags,crate,halfWall]   # on both halves
 *                    --weather fog --presets normal,hard --mines right --dug right --stats
 *   npm run arena -- --tactics left        # squad tactics (the default AI, [D201]) only for: left | right | both | none
 *   npm run arena -- --ab                  # tactics AI vs the old AI, same squads, many grounds
 *                    [--squads rifles,mixed] [--grounds open,cover,town,indoors,rubble,woods,large]
 *   npm run arena -- --left rifleman:10 --right rifleman:10 --map my-map.json   # an arena map
 *                    from the editor (Download JSON), or the id of an official one ([D209])
 *   npm run arena -- --json out.json       # also write the results
 *   npm run arena -- --list
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { OFFICIAL_ARENAS } from '../src/content/arenas';
import { isArenaDoc, parseBlock, type BlockDef } from '../src/gen/block';
import {
  ARENA_PRESETS,
  ARENA_TERRAINS,
  ARENA_WEATHER,
  BARRIER_SIDES,
  emptyArenaStats,
  runArenaBatch,
  type ArenaConfig,
  type ArenaPreset,
  type ArenaSideStats,
  type ArenaStats,
  type BarrierSides,
} from '../src/gen/arena';
import { ARENA_SCENARIOS, judgeScenario, type ArenaScenario } from '../src/gen/arena-scenarios';
import type { BaseRoleId } from '../src/contracts/mission';
import { ROLES } from '../src/content/roles';
import { DEFAULT_TUNING } from '../src/content/tuning';

const args = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const flag = (name: string) => args.includes(`--${name}`);

if (flag('list')) {
  for (const s of ARENA_SCENARIOS) console.log(`${s.id.padEnd(26)} ${s.title}`);
  process.exit(0);
}

const runs = Number(arg('runs') ?? 20);
const firstSeed = Number(arg('seed') ?? 1);
const showStats = flag('stats');

function units(spec: string): Partial<Record<BaseRoleId, number>> {
  const out: Partial<Record<BaseRoleId, number>> = {};
  for (const part of spec.split(',')) {
    const [role, n] = part.split(':');
    if (!ROLES.some((r) => r.id === role)) throw new Error(`unknown role ${role}`);
    out[role as BaseRoleId] = Number(n ?? 1);
  }
  return out;
}

const tacticsFor = arg('tactics') ?? (arg('tac') ? 'both' : undefined);
// `--tac spacing=0,hunker=false`: tactics knobs to try (on the sides that have tactics).
// Dotted keys reach one level in: `--tac field.enabled=false,field.searchMeters=20`.
const tacTuning: Record<string, unknown> = {};
for (const kv of (arg('tac') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  const val = v === 'true' ? true : v === 'false' ? false : Number(v);
  const [head, sub] = k!.split('.');
  if (sub) {
    const base = (DEFAULT_TUNING.ai.tactics as unknown as Record<string, object>)[head!];
    const prev = (tacTuning[head!] as Record<string, unknown> | undefined) ?? { ...base };
    tacTuning[head!] = { ...prev, [sub]: val };
  } else tacTuning[head!] = val;
}
function withTactics(cfg: ArenaConfig, which: string): ArenaConfig {
  const on = (side: 'left' | 'right') => which === side || which === 'both';
  return {
    ...cfg,
    left: { ...cfg.left, tactics: on('left'), tacticsTuning: tacTuning },
    right: { ...cfg.right, tactics: on('right'), tacticsTuning: tacTuning },
  };
}

let scenarios: ArenaScenario[];
if (arg('left') || arg('right')) {
  const [lp, rp] = (arg('presets') ?? 'normal,normal').split(',') as [ArenaPreset, ArenaPreset];
  for (const p of [lp, rp]) if (!ARENA_PRESETS.includes(p)) throw new Error(`unknown preset ${p}`);
  const terrain = arg('terrain');
  if (terrain && !ARENA_TERRAINS.includes(terrain as never)) throw new Error(`terrain ${terrain}`);
  const weather = arg('weather');
  if (weather && !ARENA_WEATHER.includes(weather as never)) throw new Error(`weather ${weather}`);
  const mines = arg('mines') as BarrierSides | undefined;
  if (mines && !BARRIER_SIDES.includes(mines)) throw new Error(`mines ${mines}`);
  // `--map file.json | <official id>`: an arena map ([D209]).
  const mapArg = arg('map');
  let map: BlockDef | undefined;
  if (mapArg) {
    map = OFFICIAL_ARENAS.find((d) => d.id === mapArg);
    if (!map && existsSync(mapArg)) {
      const res = parseBlock(readFileSync(mapArg, 'utf8'));
      if (res.ok) map = res.block;
    }
    if (!map || !isArenaDoc(map)) throw new Error(`--map ${mapArg}: not an arena map`);
  }
  const cfg: ArenaConfig = {
    left: {
      preset: lp,
      units: units(arg('left') ?? 'rifleman:1'),
      ...(arg('dug') === 'left' ? { dugIn: true } : {}),
    },
    right: {
      preset: rp,
      units: units(arg('right') ?? 'rifleman:1'),
      ...(arg('dug') === 'right' ? { dugIn: true } : {}),
    },
    // `--barriers sandbags,crate,halfWall`: those barriers on both halves.
    barriers: Object.fromEntries(
      (arg('barriers') ?? '')
        .split(',')
        .filter(Boolean)
        .map((b) => [b, 'both']),
    ),
    ...(terrain ? { terrain: terrain as ArenaConfig['terrain'] } : {}),
    ...(weather ? { weather: weather as ArenaConfig['weather'] } : {}),
    ...(arg('size') === 'large' ? { size: 'large' as const } : {}),
    ...(mines ? { mines } : {}),
    ...(map ? { map } : {}),
  };
  scenarios = [{ id: 'custom', title: 'custom fight', expect: { winner: 'even' }, cfg }];
} else {
  const only = arg('only')?.split(',');
  scenarios = ARENA_SCENARIOS.filter((s) => !only || only.includes(s.id));
  // A comparison needs its baseline.
  for (const s of [...scenarios]) {
    if (
      'better' in s.expect &&
      !scenarios.some((o) => o.id === (s.expect as { better: string }).better)
    ) {
      const base = ARENA_SCENARIOS.find((o) => o.id === (s.expect as { better: string }).better);
      if (base) scenarios.push(base);
    }
  }
  // Baselines first, so comparisons can be judged as they come.
  scenarios.sort((a, b) => Number('better' in a.expect) - Number('better' in b.expect));
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`.padStart(4);
}

function mergeSides(a: ArenaSideStats, b: ArenaSideStats): ArenaSideStats {
  const out = { ...a, behavior: { ...a.behavior }, deathsByRole: { ...a.deathsByRole } };
  for (const k of Object.keys(b) as (keyof ArenaSideStats)[]) {
    const v = b[k];
    if (typeof v === 'number') (out[k] as number) = (a[k] as number) + v;
  }
  for (const [k, v] of Object.entries(b.behavior)) {
    const key = k as keyof typeof out.behavior;
    out.behavior[key] = (out.behavior[key] ?? 0) + (v ?? 0);
  }
  for (const [k, v] of Object.entries(b.deathsByRole))
    out.deathsByRole[k] = (out.deathsByRole[k] ?? 0) + (v ?? 0);
  return out;
}

function sideLine(name: string, s: ArenaSideStats): string {
  const total = Object.values(s.behavior).reduce((a, b) => a + (b ?? 0), 0) || 1;
  const beh = Object.entries(s.behavior)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 6)
    .map(([k, v]) => `${k} ${Math.round(((v ?? 0) / total) * 100)}%`)
    .join(', ');
  const spacing = s.spacingN ? (s.spacingSum / s.spacingN / 44).toFixed(1) : '-';
  const huddled = s.spacingN ? pct(s.huddled / s.spacingN).trim() : '-';
  const deaths = Object.entries(s.deathsByRole)
    .map(([r, n]) => `${r}×${n}`)
    .join(' ');
  return (
    `    ${name} ${beh}\n` +
    `       nearest ally ${spacing} m, huddled ${huddled}, deaths ${s.deaths} (${s.blastDeaths} blast, ` +
    `${s.multiKills} multi-kills) [${deaths}], damage ${Math.round(s.damage)}, shots ${s.shots}\n` +
    `       hit ${s.shots ? pct(s.hits / s.shots).trim() : '-'} of shots, blind ${s.shots ? pct(s.blindShots / s.shots).trim() : '-'}, ` +
    `in cover ${s.spacingN ? pct(s.covered / s.spacingN).trim() : '-'}`
  );
}

const rates = new Map<string, number>();
const results: unknown[] = [];
let passed = 0;
let judged = 0;
const t0 = Date.now();
if (flag('ab')) {
  // The tactics AI against the current one: the same squad on both sides, each AI on each side
  // half the time (no side bias), on every ground.
  const squads: Record<string, Partial<Record<BaseRoleId, number>>> = {
    rifles: { rifleman: 6 },
    rifles10: { rifleman: 10 },
    mg: { gunner: 1, rifleman: 3 },
    bazooka: { bazooka: 2, rifleman: 2 },
    mixed: { rifleman: 2, smg: 1, gunner: 1, sniper: 1, grenadier: 1, medic: 1, shotgun: 1 },
    shotguns: { shotgun: 4, rifleman: 2 },
    support: { rifleman: 3, shield: 1, medic: 1, gunner: 1 },
  };
  // 'cover': the open field with the sandbag, crate and brick barriers on both halves.
  const grounds: (Partial<ArenaConfig> & { name?: string })[] = [
    {},
    { name: 'cover', barriers: { sandbags: 'both', crate: 'both', halfWall: 'both' } },
    { terrain: 'rubble' },
    { terrain: 'town' },
    { terrain: 'woods', weather: 'fog' },
    { terrain: 'indoors' },
    { size: 'large' },
  ];
  const presets = (arg('presets') ?? 'normal').split(',') as ArenaPreset[];
  let total = 0;
  let newWins = 0;
  let oldWins = 0;
  for (const preset of presets) {
    const onlySquads = arg('squads')?.split(',');
    const onlyGrounds = arg('grounds')?.split(',');
    for (const [name, units] of Object.entries(squads)) {
      if (onlySquads && !onlySquads.includes(name)) continue;
      for (const g of grounds) {
        if (
          onlyGrounds &&
          !onlyGrounds.includes(g.name ?? g.terrain ?? (g.size ? 'large' : 'open'))
        )
          continue;
        const base: ArenaConfig = {
          left: { preset, units },
          right: { preset, units },
          barriers: {},
          ...g,
        };
        delete (base as { name?: string }).name;
        const half = Math.max(1, Math.round(runs / 2));
        const sa = emptyArenaStats();
        const sb = emptyArenaStats();
        const a = runArenaBatch(withTactics(base, 'left'), half, firstSeed, sa);
        const b = runArenaBatch(withTactics(base, 'right'), half, firstSeed, sb);
        const won = a.left + b.right;
        const lost = a.right + b.left;
        total += half * 2;
        newWins += won;
        oldWins += lost;
        const where = [g.name ?? g.terrain ?? 'open', g.size ?? '', g.weather ?? '']
          .filter(Boolean)
          .join(' ');
        console.log(
          `${preset.padEnd(7)} ${name.padEnd(9)} ${where.padEnd(14)} tactics ${won}–${lost} current` +
            ` (${half * 2 - won - lost} draws)`,
        );
        if (showStats) {
          console.log(sideLine('tactics', mergeSides(sa.left, sb.right)));
          console.log(sideLine('current', mergeSides(sa.right, sb.left)));
        }
      }
    }
  }
  console.log(
    `\ntactics AI won ${newWins}, current AI won ${oldWins}, of ${total} fights` +
      ` (${pct(newWins / total).trim()} vs ${pct(oldWins / total).trim()})`,
  );
  process.exit(0);
}

for (const s of scenarios) {
  const stats: ArenaStats = emptyArenaStats();
  const b = runArenaBatch(
    tacticsFor ? withTactics(s.cfg, tacticsFor) : s.cfg,
    runs,
    firstSeed,
    stats,
  );
  const left = b.left / runs;
  const right = b.right / runs;
  rates.set(s.id, left);
  const ok = judgeScenario(s, left, right, rates);
  if (ok !== null) {
    judged++;
    if (ok) passed++;
  }
  const e = s.expect;
  const want =
    'better' in e
      ? `L > ${e.better} +${Math.round((e.by ?? 0.15) * 100)}%`
      : e.winner === 'even'
        ? 'even'
        : `${e.winner === 'left' ? 'L' : 'R'} ≥ ${Math.round((e.atLeast ?? 0.7) * 100)}%`;
  const mark = ok === null ? '?' : ok ? '✓' : '✗';
  console.log(
    `${mark} ${s.id.padEnd(26)} L${pct(left)} R${pct(right)} D${pct(b.draws / runs)}  ` +
      `${b.meanSeconds.toFixed(0).padStart(4)}s  want ${want.padEnd(28)} ${s.title}`,
  );
  if (showStats) {
    console.log(sideLine('🟦', stats.left));
    console.log(sideLine('🟥', stats.right));
  }
  results.push({ id: s.id, title: s.title, expect: s.expect, ...b, pass: ok, stats });
}
console.log(
  `\n${passed}/${judged} scenarios as expected · ${runs} fights each · ${((Date.now() - t0) / 1000).toFixed(1)}s`,
);
const json = arg('json');
if (json) writeFileSync(json, JSON.stringify(results, null, 2));

/**
 * Builds a GameController on headless adapters (memory store, manual clock, recording UI,
 * inline resolve, scripted lives). Shared by the flow tests; also handy in a Node REPL.
 */
import { MISSION_03 } from '../content/maps/mission-03';
import { DEFAULT_TUNING, withTuning, type Tuning } from '../content/tuning';
import type { SpawnOption } from '../contracts/mission';
import type { MapDef } from '../sim/world/map';
import { MemoryStore } from '../persistence/storage';
import type { InputSource } from '../render/input/input-source';
import { findAutoLife, pickOption, type AutoLife } from './autoplay-lives';
import {
  GameController,
  type BattleHost,
  type GameAdapters,
  type GameEvent,
  type GameOptions,
} from './game';
import { HeadlessBattleHost, ManualClock, RecordingUi } from './headless';
import type { LiveRun } from './live-run';
import { createInlineResolveRunner } from './resolve-runner';
import { ScriptedInput } from './scripted-input';

export interface Harness {
  game: GameController;
  clock: ManualClock;
  ui: RecordingUi;
  store: MemoryStore;
  events: GameEvent[];
  /** What the controller logged (handoff drift, save problems…). */
  logs: string[];
  runs: { run: LiveRun; countdownAtStart: number | null }[];
  /** Lives the host will play, in order (each `start` takes the next). */
  lives: AutoLife[];
  /** Runs timers and microtasks until nothing is left (or `maxMs` of clock time passes). */
  settle(maxMs?: number): Promise<void>;
  /** Deploys the option `life` picks from the open respawn screen and queues its script. */
  play(name: string): Promise<SpawnOption>;
}

export interface HarnessOptions {
  store?: MemoryStore;
  tuning?: Tuning;
  /** Replace the headless host (e.g. to stop a life mid-way). */
  battle?: (clock: ManualClock, input: (run: LiveRun) => InputSource | null) => BattleHost;
  /** Inline resolve: ticks per slice (small = many progress reports). */
  resolveSlice?: number;
  /** Inline resolve: clock delay between slices (0 = a whole pass runs in one `advance`). */
  resolveDelayMs?: number;
  /** Map to play (default mission-03). */
  map?: MapDef;
  /** Extra game options (skip the empty respawn screen, spinner threshold, …). */
  options?: Partial<GameOptions>;
  /** Give the clock a `nowMs()` (the manual clock's time) for the spinner estimate. */
  clockNow?: boolean;
  localCompanions?: GameAdapters['localCompanions'];
  veterans?: GameAdapters['veterans'];
}

export function createHarness(o: HarnessOptions = {}): Harness {
  const clock = new ManualClock();
  const ui = new RecordingUi();
  const store = o.store ?? new MemoryStore();
  const events: GameEvent[] = [];
  const logs: string[] = [];
  const runs: Harness['runs'] = [];
  const lives: AutoLife[] = [];
  const input = (run: LiveRun): InputSource | null => {
    const life = lives.shift();
    return life ? new ScriptedInput(run, life.steps, life.end, life.name) : null;
  };
  const battle = o.battle ? o.battle(clock, input) : new HeadlessBattleHost(clock, input);
  const game = new GameController({
    map: o.map ?? MISSION_03,
    // The scripted Breach stories run without the enemy squads.
    tuning: () => o.tuning ?? withTuning(DEFAULT_TUNING, { ai: { enabled: false } }),
    store,
    ui,
    battle,
    clock: o.clockNow ? { after: (ms, fn) => clock.after(ms, fn), nowMs: () => clock.now } : clock,
    resolver: createInlineResolveRunner(
      (delay) => (run) => clock.after(o.resolveDelayMs ?? delay, run),
      o.resolveSlice ?? 600,
    ),
    options: { resolvePace: () => null, resumeOnReload: true, ...o.options },
    localCompanions: o.localCompanions,
    ...(o.veterans ? { veterans: o.veterans } : {}),
    log: (m) => logs.push(m),
    onEvent: (e) => {
      events.push(e);
      if (e.type === 'runStarted') runs.push({ run: e.run, countdownAtStart: e.run.countdown() });
    },
  });

  const settle = async (maxMs = 60_000) => {
    for (let guard = 0; guard < 100_000; guard++) {
      await Promise.resolve();
      await new Promise((r) => setImmediate(r));
      if (clock.pending === 0) {
        await game.flushSaves();
        if (clock.pending === 0) return;
      }
      if (clock.now >= maxMs) return;
      clock.advance(clock.pending ? 16 : 0);
    }
  };

  const play = async (name: string) => {
    const life = findAutoLife(name);
    if (!life) throw new Error(`no life ${name}`);
    const screen = ui.current;
    if (!screen) throw new Error(`no respawn screen open (flow: ${game.flow.kind})`);
    const option = pickOption(life, screen.latest.options);
    if (!option) throw new Error(`${name}: option not offered`);
    lives.push(life);
    await game.deploy(option);
    return option;
  };

  return { game, clock, ui, store, events, logs, runs, lives, settle, play };
}

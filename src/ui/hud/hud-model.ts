/** Pure HUD logic: turns a WorldView into the strings/numbers the HUD shows. */
import { str, strDynamic } from '../../content/strings';
import { parseWorldMissionId } from '../../gen/mission-id';
import { formatBattleTime } from '../../sim/core/time';
import { formatMoney } from '../../timeline/economy';
import type { CapturePointView, ObjectiveView, SoldierView, WorldView } from '../../sim/view';

export type HudStatus = 'alive' | 'leadIn' | 'dead' | 'none';

/** (PHASE17) An objective flag on the HUD ([D140]): ours, being taken (0..1), or theirs. */
export interface FlagIcon {
  state: 'ours' | 'taking' | 'theirs';
  progress: number;
  /** ([D255]) A thing to blow up, not a flag to take. */
  destroy?: true;
  /** ([D272]) ...and it's a vehicle (or a soldier) that has to die. */
  target?: 'vehicle' | 'soldier';
}

/** (PHASE17) Flag icons for the objective capture points ([D140]). */
export function flagIcons(points: readonly CapturePointView[]): FlagIcon[] {
  return points
    .filter((c) => c.objective)
    .map((c) =>
      c.stage === 'ours'
        ? { state: 'ours', progress: 1 }
        : c.progress > 0 || c.stage === 'neutral'
          ? {
              state: 'taking',
              progress: c.stage === 'neutral' ? 0.5 + c.progress / 2 : c.progress / 2,
            }
          : { state: 'theirs', progress: 0 },
    );
}

/** ([D255]) On a map with flags to take, the things to blow up get icons beside them. */
export function destroyIcons(objectives: readonly ObjectiveView[]): FlagIcon[] {
  return objectives
    .filter((o) => !o.target)
    .map((o) => ({ state: o.destroyed ? 'ours' : 'theirs', progress: 0, destroy: true }));
}

/** More targets than this and the dead ones' icons make room: a phone's top row is short. */
const TARGET_ICONS = 6;

/** ([D272]) Whoever has to die, from the moment they're on the map. */
export function targetIcons(targets: WorldView['targets'] = []): FlagIcon[] {
  let extra = targets.length - TARGET_ICONS;
  const shown = targets.filter((t) => !(t.dead && extra-- > 0));
  return shown.map((t) => ({
    state: t.dead ? 'ours' : 'theirs',
    progress: 0,
    destroy: true,
    target: t.vehicle ? 'vehicle' : 'soldier',
  }));
}

const withDestroyIcons = (flags: FlagIcon[], view: WorldView): FlagIcon[] =>
  flags.length > 0
    ? [...flags, ...destroyIcons(view.objectives), ...targetIcons(view.targets)]
    : flags;

/** (PHASE17) Enemy soldiers alive, or null if the map never had any ([D140]). */
export function enemiesLeft(view: WorldView): number | null {
  let any = false;
  let n = 0;
  for (const s of view.soldiers) {
    if (s.role !== 'enemy') continue;
    any = true;
    if (s.alive) n++;
  }
  return any ? n : null;
}

export interface HudModel {
  clock: string;
  status: HudStatus;
  objective: string;
  /**
   * (PHASE17) Objective flags as icons ([D140]): one per flag, in map order. Empty: the
   * objective text shows instead.
   */
  flags: FlagIcon[];
  /** (PHASE17) Enemy soldiers left, or null on a map without any ([D140]). */
  enemiesLeft: number | null;
  missionComplete: boolean;
  /** ([D296]) What help is on its way and when, or null. */
  countdown: { text: string; time: string; paused: boolean } | null;
  /** (PHASE11) "$120", or null with the economy off / no driver. */
  money: string | null;
  moneyRate?: string;
  moneyDebt?: boolean;
}

/** (PHASE11) The money at the current tick ([D51]). */
export interface HudMoney {
  balance: number;
  rate: number;
}

export function hpFraction(hp: number, maxHp: number): number {
  if (maxHp <= 0) return 0;
  return Math.max(0, Math.min(1, hp / maxHp));
}

/** ([D263]) Which level this is, for under the minimap: the campaign map's number, or its name. */
export function levelLabel(mission: { id: string; nameKey: string }): string {
  const w = parseWorldMissionId(mission.id);
  return w ? str('hud.level', { n: w.level + 1 }) : strDynamic(mission.nameKey);
}

export function objectiveText(
  objectives: readonly ObjectiveView[],
  complete: boolean,
  capturePoints: readonly CapturePointView[] = [],
): string {
  if (complete) return str('mission.complete');
  objectives = objectives.filter((o) => !o.target); // (PHASE18) practice targets
  // (05-a) Flag objectives ([D17]).
  const flags = capturePoints.filter((c) => c.objective);
  if (flags.length > 0) {
    if (objectives.length === 0 && flags.length === 1) {
      return str('objective.capture', { name: strDynamic(flags[0]!.nameKey) });
    }
    const done =
      objectives.filter((o) => o.destroyed).length + flags.filter((c) => c.stage === 'ours').length;
    return str('objective.mixed', { done, total: objectives.length + flags.length });
  }
  if (objectives.length === 0) return str('objective.none');
  if (objectives.length === 1) return str('objective.destroy');
  const done = objectives.filter((o) => o.destroyed).length;
  return str('objective.destroyMany', { done, total: objectives.length });
}

export function soldierStatus(s: SoldierView | undefined): HudStatus {
  if (!s) return 'none';
  if (!s.alive) return 'dead';
  return s.leadIn ? 'leadIn' : 'alive';
}

export function buildHudModel(
  view: WorldView,
  liveId: string | null,
  money: HudMoney | null = null,
): HudModel {
  const s = liveId ? view.soldiers.find((x) => x.id === liveId) : undefined;
  const complete = view.missionComplete !== null;
  return {
    clock: formatBattleTime(view.tick),
    status: soldierStatus(s),
    objective: objectiveText(view.objectives, complete, view.capturePoints),
    flags: withDestroyIcons(flagIcons(view.capturePoints), view),
    enemiesLeft: enemiesLeft(view),
    missionComplete: complete,
    countdown: view.countdown
      ? {
          text: strDynamic(view.countdown.key),
          // Rounded up, so that 0:00 is the moment they come.
          time: formatBattleTime(Math.ceil(view.countdown.ticks / 60) * 60),
          paused: view.countdown.paused,
        }
      : null,
    money: money ? formatMoney(money.balance) : null,
    ...(money
      ? {
          moneyRate: str('money.rate', { n: Math.round(money.rate * 10) / 10 }),
          moneyDebt: money.balance < 0,
        }
      : {}),
  };
}

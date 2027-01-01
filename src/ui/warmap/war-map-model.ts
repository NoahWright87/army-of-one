/** What the campaign map shows: battles, skirmishes and which mission is picked at first. Pure. */
import { BRIEFINGS } from '../../content/briefings';
import { SKIRMISHES, type CampaignDef } from '../../content/campaigns';
import { findMap } from '../../content/maps';
import { str, strDynamic } from '../../content/strings';
import { formatBattleTime, type Tick } from '../../sim/core/time';

export interface MissionEntry {
  id: string;
  name: string;
  date: string | null;
  /** In this campaign, or ever for a skirmish. */
  won: boolean;
  /** Your fastest win, or null. */
  best: string | null;
  /** There's a run to carry on with. */
  running: boolean;
}

export interface WarMapModel {
  battles: MissionEntry[];
  skirmishes: MissionEntry[];
  /** Where a newcomer (or someone coming back) is pointed first. */
  first: string;
}

export function warMapModel(
  campaign: CampaignDef,
  bestTicks: (missionId: string) => Tick | undefined,
  /** Missions with a saved run, the last one played first. */
  running: readonly string[],
  /** Battles won in this campaign. */
  won: readonly string[],
): WarMapModel {
  const entry = (id: string): MissionEntry => {
    const ticks = bestTicks(id);
    const briefing = BRIEFINGS[id];
    return {
      id,
      name: strDynamic(findMap(id)!.nameKey),
      date: briefing ? str(briefing.date) : null,
      best: ticks === undefined ? null : formatBattleTime(ticks),
      running: running.includes(id),
      won: campaign.missions.some((m) => m.id === id) ? won.includes(id) : ticks !== undefined,
    };
  };
  const battles = campaign.missions.map((m) => entry(m.id));
  const skirmishes = SKIRMISHES.map((m) => entry(m.id));
  const known = new Set([...battles, ...skirmishes].map((m) => m.id));
  const first =
    running.find((id) => known.has(id)) ?? (battles.find((p) => !p.won) ?? battles[0]!).id;
  return { battles, skirmishes, first };
}

/** What the campaign map shows: pins, skirmishes and which mission is picked at first. Pure. */
import { BRIEFINGS } from '../../content/briefings';
import { SKIRMISHES, type CampaignDef, type CampaignMission } from '../../content/campaigns';
import { findMap } from '../../content/maps';
import { str, strDynamic } from '../../content/strings';
import { formatBattleTime, type Tick } from '../../sim/core/time';

export interface MissionEntry {
  id: string;
  name: string;
  date: string | null;
  /** Your fastest win, or null. */
  best: string | null;
  /** There's a run to carry on with. */
  running: boolean;
}

export interface PinEntry extends MissionEntry {
  at: CampaignMission['at'];
  label: CampaignMission['label'];
}

export interface WarMapModel {
  pins: PinEntry[];
  skirmishes: MissionEntry[];
  /** Where a newcomer (or someone coming back) is pointed first. */
  first: string;
}

export function warMapModel(
  campaign: CampaignDef,
  bestTicks: (missionId: string) => Tick | undefined,
  /** Missions with a saved run, the last one played first. */
  running: readonly string[],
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
    };
  };
  const pins = campaign.missions.map((m) => ({ ...entry(m.id), at: m.at, label: m.label }));
  const skirmishes = SKIRMISHES.map((m) => entry(m.id));
  const known = new Set([...pins, ...skirmishes].map((m) => m.id));
  const first =
    running.find((id) => known.has(id)) ?? (pins.find((p) => p.best === null) ?? pins[0]!).id;
  return { pins, skirmishes, first };
}

/** The smallest box of the screen's shape that holds `box`, centered on it. */
export function fitBox(
  box: { x: number; y: number; w: number; h: number },
  aspect: number,
): { x: number; y: number; w: number; h: number } {
  const w = Math.max(box.w, box.h * aspect);
  const h = w / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

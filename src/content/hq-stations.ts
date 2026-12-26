/**
 * [D256] HQ stations: the furniture you use in the HQ areas (the campaign table, the mission
 * table, the projector, the records and stats desks, the lab's terminal, the truck). They are a
 * map piece (`kind: 'station'` in the editor's Props tab), so the areas' maps are laid out by hand.
 * Each one you walk up to opens like a sign; the app fills in its text and buttons.
 *
 * Plain data. Pictures are placeholders named for what they are (`projector`, `records_desk`…).
 */
import type { ImageKey } from './assets';
import type { SignKindId } from './sign-styles';
import type { StringKey } from './strings';

export type StationId =
  | 'campaign'
  | 'missions'
  | 'armory'
  | 'replays'
  | 'records'
  | 'stats'
  | 'tools'
  | 'build'
  | 'truck'
  | 'flag'
  | 'comms'
  | 'banner'
  | 'editor'
  | 'weapons'
  | 'arena'
  | 'soldierLab';

export interface StationDef {
  id: StationId;
  /** Its picture (and how it opens: the sign kind with that picture as its post). */
  image: ImageKey;
  /** null: not read like a sign (the truck: you climb in). */
  sign: SignKindId | null;
  /** Editor palette name. */
  labelKey: StringKey;
  /** Default size on the map, in tiles (w × h). */
  tiles: [number, number];
}

export const STATIONS: readonly StationDef[] = [
  {
    id: 'campaign',
    image: 'campaign_table',
    sign: 'campaignTable',
    labelKey: 'station.campaign',
    tiles: [3, 2],
  },
  {
    id: 'missions',
    image: 'mission_table',
    sign: 'missionTable',
    labelKey: 'station.missions',
    tiles: [2, 1.5],
  },
  {
    id: 'armory',
    image: 'armory_rack',
    sign: 'armory',
    labelKey: 'station.armory',
    tiles: [2, 1],
  },
  {
    id: 'replays',
    image: 'projector',
    sign: 'projector',
    labelKey: 'station.replays',
    tiles: [1, 1],
  },
  {
    id: 'records',
    image: 'records_desk',
    sign: 'recordsDesk',
    labelKey: 'station.records',
    tiles: [2, 1],
  },
  { id: 'stats', image: 'stats_desk', sign: 'statsDesk', labelKey: 'station.stats', tiles: [2, 1] },
  {
    id: 'tools',
    image: 'lab_terminal',
    sign: 'labTerminal',
    labelKey: 'station.tools',
    tiles: [2, 1],
  },
  // [D258] Mission Command.
  {
    id: 'flag',
    image: 'flag_stand',
    sign: 'flagStand',
    labelKey: 'station.flag',
    tiles: [1.5, 1.5],
  },
  { id: 'comms', image: 'comms_desk', sign: 'comms', labelKey: 'station.comms', tiles: [1, 3] },
  // The orders board: what the truck is taking you to, and the room (written on it, not opened).
  { id: 'banner', image: 'hub_banner', sign: null, labelKey: 'station.banner', tiles: [7, 1.5] },
  // [D259] R&D: one obvious station per tool.
  {
    id: 'editor',
    image: 'editor_table',
    sign: 'editorTable',
    labelKey: 'station.editor',
    tiles: [3, 2],
  },
  {
    id: 'weapons',
    image: 'weapon_bench',
    sign: 'weaponBench',
    labelKey: 'station.weapons',
    tiles: [3, 1],
  },
  {
    id: 'arena',
    image: 'arena_table',
    sign: 'arenaTable',
    labelKey: 'station.arena',
    tiles: [3, 2],
  },
  {
    id: 'soldierLab',
    image: 'mannequin',
    sign: 'mannequin',
    labelKey: 'station.soldierLab',
    tiles: [1, 1],
  },
  { id: 'build', image: 'sign_plate', sign: 'plate', labelKey: 'station.build', tiles: [1, 1] },
  { id: 'truck', image: 'hq_truck', sign: null, labelKey: 'station.truck', tiles: [2, 4] },
];

export const STATION_IDS: ReadonlySet<string> = new Set(STATIONS.map((s) => s.id));

export function stationDef(id: StationId): StationDef {
  return STATIONS.find((s) => s.id === id)!;
}

/** The gate a mission or campaign pick opens (Mission Command's door to the truck). */
export const MISSION_DOOR_ID = 'mission-door';

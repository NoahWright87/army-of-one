/**
 * The hand-made campaigns: real battles laid side by side on one board of their own tiles, with
 * made-up country in between that joins their roads, rivers and beaches. A new campaign, or a new
 * mission in one, is only data here. Every mission is open for now; what winning unlocks comes
 * later.
 *
 * Playable missions that no campaign claims are the skirmishes, so a new one always shows up
 * somewhere.
 */
import type { MapDef } from '../sim/world/map';
import type { GroundKind } from './ground';
import { MISSIONS } from './maps';
import type { StringKey } from './strings';

/** Board positions are in tiles of `BLOCK_TUNING.cellSize`. */
export type BoardPoint = readonly [x: number, y: number];

/** A road or river across the country between missions. */
export interface BoardStroke {
  ground: GroundKind;
  width: number;
  path: readonly BoardPoint[];
}

export interface CampaignDef {
  id: string;
  nameKey: StringKey;
  /** What must be on screen whatever its shape: x, y, width, height. */
  view: readonly [number, number, number, number];
  /** `at`: the tile of the mission's top left corner. Its date comes from its briefing. */
  missions: readonly { id: string; at: BoardPoint }[];
  /** The row where the sea starts; country above, a beach in between. */
  coast: number;
  strokes: readonly BoardStroke[];
  labels: readonly { nameKey: StringKey; at: BoardPoint }[];
}

/**
 * Seen from the sea, so south is up: the landings go up the screen, as in their missions. Left is
 * east. Places are in the right order, not at the right distances.
 */
export const WW2_CAMPAIGN: CampaignDef = {
  id: 'ww2',
  nameKey: 'warmap.ww2',
  view: [8, -6, 338, 274],
  // The first one you haven't won is picked when the map opens.
  missions: [
    { id: 'omaha', at: [110, 98] },
    { id: 'pegasus', at: [20, 60] },
    { id: 'brecourt', at: [248, 62] },
  ],
  coast: 241,
  strokes: [
    // The Caen canal and the Orne, past the two bridges and down to the sea.
    { ground: 'W', width: 7, path: [[-10, -200], [4, 106], [20, 118.5]] }, // prettier-ignore
    { ground: 'W', width: 7, path: [[84, 118.5], [95, 128], [99, 250]] }, // prettier-ignore
    { ground: 'W', width: 8, path: [[-40, -200], [-6, 158], [20, 170]] }, // prettier-ignore
    { ground: 'W', width: 8, path: [[84, 170], [89, 180], [88, 250]] }, // prettier-ignore
    // A causeway from Utah Beach through the flooded fields, which drain between the two beaches.
    { ground: 'D', width: 2, path: [[310, 166], [304, 200], [306, 226]] }, // prettier-ignore
    { ground: 'W', width: 16, path: [[238, 190], [400, 194]] }, // prettier-ignore
    { ground: 'W', width: 12, path: [[238, 172], [225, 190], [222, 250]] }, // prettier-ignore
    // Roads from one battle to the next.
    { ground: 'R', width: 3, path: [[-200, 60], [20, 70]] }, // prettier-ignore
    { ground: 'R', width: 3, path: [[84, 70], [98, 92], [110, 129]] }, // prettier-ignore
    { ground: 'R', width: 3, path: [[210, 129], [226, 104], [245, 84]] }, // prettier-ignore
    { ground: 'R', width: 3, path: [[52, 210], [56, 226]] }, // prettier-ignore
    { ground: 'D', width: 2, path: [[324, 84], [600, 60]] }, // prettier-ignore
  ],
  labels: [
    { nameKey: 'warmap.place.channel', at: [160, 260] },
    { nameKey: 'warmap.place.utah', at: [286, 230] },
  ],
};

export const CAMPAIGNS: readonly CampaignDef[] = [WW2_CAMPAIGN];

export const SKIRMISHES: readonly MapDef[] = MISSIONS.filter(
  (m) => !CAMPAIGNS.some((c) => c.missions.some((x) => x.id === m.id)),
);

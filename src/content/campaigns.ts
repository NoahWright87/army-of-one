/**
 * The hand-made campaigns: real battles, pinned where they happened. A new campaign, or a new
 * mission in one, is only data here. Every mission is open for now; what winning unlocks comes later.
 *
 * Playable missions that no campaign claims are the skirmishes, so a new one always shows up
 * somewhere.
 */
import type { MapDef } from '../sim/world/map';
import { MISSIONS } from './maps';
import type { StringKey } from './strings';

/** Longitude, latitude. */
export type LonLat = readonly [number, number];

export interface CampaignMission {
  /** The mission's map id. Its date comes from its briefing. */
  id: string;
  at: LonLat;
  /** Where its name goes, so neighbours don't cover each other. */
  label: 'above' | 'below';
}

export interface CampaignDef {
  id: string;
  nameKey: StringKey;
  /** What must be on screen whatever its shape: west, south, east, north. */
  view: readonly [number, number, number, number];
  missions: readonly CampaignMission[];
  /** Names on the map, to find your way. */
  places: readonly { nameKey: StringKey; at: LonLat; sea?: true }[];
}

export const WW2_CAMPAIGN: CampaignDef = {
  id: 'ww2',
  nameKey: 'warmap.ww2',
  view: [-1.9, 48.95, 0.35, 49.85],
  // The first one you haven't won is picked when the map opens.
  missions: [
    { id: 'omaha', at: [-0.87, 49.37], label: 'below' },
    { id: 'pegasus', at: [-0.274, 49.242], label: 'above' },
    // Until Brécourt Manor replaces it (#153): this one starts on Utah Beach.
    { id: 'normandy', at: [-1.175, 49.415], label: 'above' },
  ],
  places: [
    { nameKey: 'warmap.place.channel', at: [-0.6, 49.72], sea: true },
    { nameKey: 'warmap.place.cherbourg', at: [-1.62, 49.63] },
    { nameKey: 'warmap.place.saintLo', at: [-1.09, 49.115] },
    { nameKey: 'warmap.place.caen', at: [-0.37, 49.17] },
    { nameKey: 'warmap.place.leHavre', at: [0.107, 49.5] },
  ],
};

export const CAMPAIGNS: readonly CampaignDef[] = [WW2_CAMPAIGN];

export const SKIRMISHES: readonly MapDef[] = MISSIONS.filter(
  (m) => !CAMPAIGNS.some((c) => c.missions.some((x) => x.id === m.id)),
);

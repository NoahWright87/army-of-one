/** Screen position of the battle's origin and its scale in CSS pixels per world unit. */
export interface BattleProjection {
  x: number;
  y: number;
  zoom: number;
}

export interface CampaignBattleFrame extends HTMLIFrameElement {
  campaign: {
    /** 'hq': a page of the HQ overview ([D255]); leaving it for elsewhere navigates the top page. */
    kind?: 'campaign' | 'hq';
    autopilot?: { stop(): void };
    ready(projection: BattleProjection | null, resume: () => void): void;
    returnToMap(projection: BattleProjection | null, save?: Promise<void>): void;
    failed(): void;
    /**
     * [D257] HQ only: walked off this area's map into `areaId`, crossing at `board` (board
     * units). The overview flies out of this area and into that one.
     */
    walkTo?(
      areaId: string,
      board: { x: number; y: number },
      projection: BattleProjection | null,
    ): void;
  };
}

export function campaignFrame(): CampaignBattleFrame['campaign'] | undefined {
  return (window.frameElement as CampaignBattleFrame | null)?.campaign;
}

/** [D255] Running as an area of the HQ overview (an iframe it zooms into). */
export function hqFrame(): CampaignBattleFrame['campaign'] | undefined {
  const frame = campaignFrame();
  return frame?.kind === 'hq' ? frame : undefined;
}

/** The window to navigate when leaving: the HQ overview's page when inside one of its areas. */
export function pageWindow(): Window {
  return hqFrame() ? window.parent : window;
}

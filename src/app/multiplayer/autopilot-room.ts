const KEY = 'army-of-one.party-autopilots';
export const PARTY_MAX_PLAYERS = 4;

export interface PartyAutopilots {
  count: number;
  primary: boolean;
}

export function autopilotCount(raw: number, humans = 1): number {
  return Number.isFinite(raw)
    ? Math.max(0, Math.min(PARTY_MAX_PLAYERS - humans, Math.floor(raw)))
    : 0;
}

export function partyAutopilots(): PartyAutopilots {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    return { count: autopilotCount(Number(value.count)), primary: value.primary === true };
  } catch {
    return { count: 0, primary: false };
  }
}

export function setPartyAutopilots(settings: PartyAutopilots): void {
  sessionStorage.setItem(KEY, JSON.stringify(settings));
}

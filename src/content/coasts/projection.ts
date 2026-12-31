/** Map units per degree of latitude. */
const SCALE = 100;
/** A degree of longitude is this much shorter around Normandy, so shapes look right there. */
const SQUEEZE = 0.65;

/** Where a place on Earth is on a campaign map (and in its coastline file). */
export function project(lon: number, lat: number): { x: number; y: number } {
  return { x: lon * SCALE * SQUEEZE, y: -lat * SCALE };
}

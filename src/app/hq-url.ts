/** The pages of the HQ's areas ([D255]–[D257]). */
import { hqArrival, type HqArea } from '../content/hq-areas';

/** The page an area opens (`dev` kept); `framed` marks it as shown inside the overview. */
export function areaUrl(area: HqArea, href: string, framed = false): string {
  const u = new URL(href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  for (const [k, v] of Object.entries(area.query)) u.searchParams.set(k, v);
  if (framed) u.searchParams.set('from', 'hq');
  u.hash = '';
  return u.toString();
}

/** [D257] `area`'s page, arriving on foot from a crossing at `board` (`at`: where you come in). */
export function hqAreaUrl(
  area: HqArea,
  board: { x: number; y: number },
  href: string,
  framed = false,
): string {
  const u = new URL(areaUrl(area, href, framed));
  const at = hqArrival(area, board);
  if (at) u.searchParams.set('at', `${Math.round(at.x)},${Math.round(at.y)}`);
  return u.toString();
}

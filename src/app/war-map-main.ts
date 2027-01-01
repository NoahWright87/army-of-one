/**
 * `?scene=map`: the WW2 campaign's map. No Phaser. A battle opens over it and the camera flies in,
 * as on the random campaign's map; leaving or winning it flies back out.
 */
import { BRIEFINGS } from '../content/briefings';
import { WW2_CAMPAIGN } from '../content/campaigns';
import { findMap, registerMap } from '../content/maps';
import { str } from '../content/strings';
import { CAMPAIGN_CAMERA } from '../content/tuning';
import { genMissionId, parseGenMissionId } from '../gen/mission-id';
import { BriefingScreen } from '../ui/briefing/briefing-screen';
import { parseBests } from '../ui/results/results-model';
import { openWarMap } from '../ui/warmap/war-map';
import { warMapModel, type MissionEntry, type WarMapModel } from '../ui/warmap/war-map-model';
import { animate, CampaignFlight, type FlightTarget } from './campaign-flight';
import type { CampaignBattleFrame } from './campaign-frame';
import { missionBattleUrl, openMainMenu } from './campaign-storage';
import { generatedMap } from './editor-storage';
import { readMissionRuns, type MissionRun } from './mission-runs';
import { readWw2Won, restartWw2 } from './ww2-progress';
import { partyAutopilots } from './multiplayer/autopilot-room';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function currentWarMap(runs: readonly MissionRun[]): WarMapModel {
  return warMapModel(
    WW2_CAMPAIGN,
    (id) => parseBests(storage()?.getItem(`aoo:bests:${id}`) ?? null).fastestTicks,
    runs.map((r) => r.id),
    readWw2Won(),
  );
}

/** A random mission as the map shows it, its level made and registered; null for another id. */
function randomEntry(id: string, running: boolean): MissionEntry | null {
  const map = parseGenMissionId(id) ? generatedMap(id) : null;
  if (!map) return null;
  registerMap(map);
  return { id, name: str('hub.btn.random'), date: null, best: null, won: false, running };
}

export function rollRandom(): MissionEntry {
  return randomEntry(genMissionId(Math.floor(Math.random() * 1e9)), false)!;
}

export async function startWarMap(host: HTMLElement, initialBattle?: URL): Promise<void> {
  const title = str(WW2_CAMPAIGN.nameKey);
  document.title = title;
  let runs = await readMissionRuns(storage());
  /** A random mission left halfway: the button offers it before rolling a new one. */
  let halfway = runs.find((r) => parseGenMissionId(r.id))?.id;
  const view = openWarMap(host, {
    campaign: WW2_CAMPAIGN,
    model: currentWarMap(runs),
    page: true,
    onBack: openMainMenu,
    onPlay: (m, fresh) => {
      if (frame) return;
      const url = missionBattleUrl(m.id);
      if (fresh) url.searchParams.set('new', '1');
      const briefing = BRIEFINGS[m.id];
      const go = () => enter(m.id, url, true);
      if (fresh && briefing && !partyAutopilots().primary)
        new BriefingScreen(host, briefing, findMap(m.id)!, { onDeploy: go });
      else go();
    },
    rollRandom: () => {
      const saved = halfway ? randomEntry(halfway, true) : null;
      halfway = undefined;
      return saved ?? rollRandom();
    },
    onRestart: () => void restartWw2().then(() => refresh()),
  });
  let frame: CampaignBattleFrame | null = null;
  const mapUrl = new URL(missionBattleUrl(''));
  for (const key of ['mission', 'go', 'from']) mapUrl.searchParams.delete(key);
  mapUrl.searchParams.set('scene', 'map');

  function enter(id: string, url: URL, flyIn: boolean): void {
    if (frame) return;
    try {
      storage()?.setItem('army-of-one.mission', id);
    } catch {
      // just this visit
    }
    // Starting over happens once: a reload of this page carries on.
    const here = new URL(url);
    here.searchParams.delete('new');
    if (flyIn) history.pushState(null, '', here);
    else history.replaceState(null, '', here);

    const spawns = findMap(id)!.spawnPoints;
    const aim = (spawns.find((s) => s.kind === 'initial') ?? spawns[0]!).position;
    /** A flight over the board as it is now: the window may have changed shape since. */
    const takeOff = (): { flight: CampaignFlight; target: FlightTarget } => {
      const board = view.flightBoard();
      const { origin, scale } = board;
      return {
        flight: new CampaignFlight(board, host),
        target: {
          originX: origin.x,
          originY: origin.y,
          worldPerPx: 1 / scale,
          estimateX: origin.x + aim.x * scale,
          estimateY: origin.y + aim.y * scale,
        },
      };
    };

    const battle = document.createElement('iframe') as CampaignBattleFrame;
    battle.title = title;
    battle.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;z-index:21;border:0;opacity:0';
    battle.inert = true;
    frame = battle;
    view.setInteractive(false);
    let flight: CampaignFlight | null = null;
    let arrival: Promise<void> | undefined;
    if (flyIn) {
      const off = takeOff();
      flight = off.flight;
      arrival = flight.move(off.target, battle, true);
    }
    let entered = false;
    let returning = false;
    const land = () => {
      flight?.remove();
      flight = null;
    };
    const cleanup = () => {
      if (frame !== battle) return;
      window.removeEventListener('popstate', cleanup);
      land();
      battle.remove();
      frame = null;
      document.title = title;
      view.setInteractive(true);
      void refresh(id);
    };
    battle.campaign = {
      ready: (projection, resume) => {
        if (entered) return;
        entered = true;
        void (async () => {
          if (frame !== battle || returning) return;
          if (flight && projection) {
            flight.register(projection);
            await arrival;
          } else {
            land();
            await animate(battle, [{ opacity: 0 }, { opacity: 1 }], CAMPAIGN_CAMERA.blendMs);
          }
          if (frame !== battle || returning) return;
          land();
          battle.inert = false;
          battle.contentWindow?.focus();
          resume();
        })();
      },
      returnToMap: (projection, save) => {
        if (returning || frame !== battle) return;
        returning = true;
        battle.inert = true;
        void (async () => {
          land();
          if (projection) {
            const off = takeOff();
            flight = off.flight;
            flight.register(projection);
            await Promise.all([flight.move(off.target, battle, false), save]);
          } else {
            await Promise.all([
              animate(battle, [{ opacity: 1 }, { opacity: 0 }], CAMPAIGN_CAMERA.blendMs),
              save,
            ]);
          }
          if (frame !== battle) return;
          cleanup();
          if (flyIn) history.back();
          else history.replaceState(null, '', mapUrl);
        })();
      },
      failed: () => {
        entered = true;
        land();
        battle.style.opacity = '1';
        battle.style.transform = '';
        battle.style.maskImage = '';
        battle.inert = false;
        battle.contentWindow?.focus();
      },
    };
    battle.src = url.href;
    host.append(battle);
    window.addEventListener('popstate', cleanup);
  }

  /** What the battle changed: won, or one to carry on with. */
  async function refresh(id = ''): Promise<void> {
    runs = await readMissionRuns(storage());
    halfway = runs.find((r) => parseGenMissionId(r.id) && r.id !== id)?.id;
    view.setModel(currentWarMap(runs));
    if (!frame && parseGenMissionId(id))
      view.pick(
        randomEntry(
          id,
          runs.some((r) => r.id === id),
        ) ?? id,
      );
  }

  /** A battle's own address (a reload, Forward, the HQ's Continue): open it without the flight. */
  const reopen = (url: URL) => {
    const id = url.searchParams.get('mission') ?? '';
    const random = randomEntry(id, true);
    if (!findMap(id)) {
      history.replaceState(null, '', mapUrl);
      return;
    }
    view.pick(random ?? id);
    enter(id, url, false);
  };
  if (initialBattle) reopen(initialBattle);
  window.addEventListener('popstate', () => {
    const url = new URL(location.href);
    if (!frame && url.searchParams.get('from') === 'map') reopen(url);
  });
}

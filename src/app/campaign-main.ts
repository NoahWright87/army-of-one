/**
 * `?scene=campaign`: the campaign map. No Phaser. Starts a
 * campaign if there's none (a random seed); Attack makes a level the active one and opens its
 * battle (`from=campaign`); while it's active, Resume is the only way in. Winning it brings you
 * back here with the level taken and its money and survivors carried over (app/main.ts).
 */
import { BLOCK_TUNING, CAMPAIGN_CAMERA, DEFAULT_TUNING } from '../content/tuning';
import { worldLevelOrigin } from '../gen/region';
import { rosterOf } from '../content/roles';
import { str } from '../content/strings';
import { keepScreenOn } from './keep-screen-on';
import { readAutopilotTuning } from './autopilot-settings';
import {
  attackable,
  campaignBudget,
  campaignWon,
  difficultyOpen,
  withBlockSet,
  blockSetWarnings,
  campaignBlocks,
  enemyGrowth,
  heldSet,
  hqLevel,
  levelTags,
  levelGraph,
  withDifficulty,
  campaignLoadouts,
  loadoutsOpen,
  type CampaignState,
} from '../gen/campaign';
import { parseWorldMissionId, worldMissionId } from '../gen/mission-id';
import { worldLevelMap } from '../gen/world';
import { CampaignView } from '../ui/campaign/campaign-view';
import { soldierSettingDefs } from '../ui/settings/display-settings';
import { SEED_TAG_SETTING, seedTagSettingDef, showSeedTag } from '../ui/hud/seed-tag';
import { SettingsStore } from '../ui/settings/registry';
import { buildInfo } from './build-info';
import { browserStorage } from './storage';
import {
  campaignWorld,
  campaignReplayUrl,
  createCampaign,
  restartCampaign,
  myCampaignBlocks,
  prepareCampaignBattle,
  openMainMenu,
  readCampaign,
  writeCampaign,
} from './campaign-storage';

import { missionsInProgress } from '../persistence/mission-store';
import { openBestStore } from './storage/indexeddb-store';
import { partyCode, partyRoom } from './multiplayer/room';
import { autopilotCount, partyAutopilots } from './multiplayer/autopilot-room';
import { el, setText } from '../ui/dom';
import { openLoadouts } from '../ui/loadout/loadout-screen';
import { readLoadouts, writeLoadouts } from './loadout-storage';
import { animate, CampaignFlight } from './campaign-flight';
import type { CampaignBattleFrame } from './campaign-frame';

/** The settings blob (same key as the game's, app/main.ts; not imported: that pulls in Phaser). */
const SETTINGS_STORAGE_KEY = 'army-of-one.settings.v1';

export function startCampaignMap(host: HTMLElement, initialBattle?: URL): void {
  document.title = str('campaign.title');
  let state: CampaignState = readCampaign() ?? createCampaign();
  // The seed tag (F2 → Debug): which campaign is this? On by default in preview builds.
  const settings = new SettingsStore(browserStorage(), SETTINGS_STORAGE_KEY);
  settings.register([seedTagSettingDef(buildInfo().preview), ...soldierSettingDefs()]);
  const applySeedTag = () =>
    showSeedTag(
      settings.get(SEED_TAG_SETTING) === true
        ? str('seedTag.campaign', { seed: state.seed })
        : null,
    );
  applySeedTag();

  let frame: CampaignBattleFrame | null = null;
  let autopilot = partyAutopilots().primary;
  let nextAttack: ReturnType<typeof setTimeout> | undefined;
  // Autopilot goes from map to battle and back by itself. In a battle, its own page decides.
  keepScreenOn(() => autopilot && !frame);
  const party = partyCode() ? partyRoom() : null;
  let teammateOnMap = false;
  const status = el('div');
  status.setAttribute('role', 'status');
  status.style.cssText =
    'position:fixed;z-index:20;top:12px;right:12px;background:#172022;color:#fff;padding:8px;pointer-events:none';
  function refreshParty() {
    if (!party) return;
    status.hidden = !!frame || (party.seat === 'host' && teammateOnMap && party.paired);
    setText(status, str(party.seat === 'guest' ? 'duo.campaignGuest' : 'duo.waitInMission'));
  }
  const mapUrl = new URL(location.href);
  mapUrl.search = '';
  const dev = new URLSearchParams(location.search).get('dev');
  if (dev) mapUrl.searchParams.set('dev', dev);
  mapUrl.searchParams.set('scene', 'campaign');
  mapUrl.hash = '';

  const view = new CampaignView(host, {
    levelInfo: (index) => {
      const world = campaignWorld(state);
      const budget =
        state.active?.level === index ? state.active.budget : campaignBudget(world, state, index);
      const level = worldLevelMap(world, index, {
        id: worldMissionId(state.seed, index, budget),
        nameKey: 'map.world.name',
        budget,
        held: heldSet(state),
      });
      const enemies = (level.map.squads ?? []).reduce((n, s) => n + s.members.length, 0);
      return { budget, enemies };
    },
    attack: (index) => {
      if (autopilot) advance();
      else attack(index);
    },
    setAutopilot: (enabled) => {
      autopilot = enabled;
      if (!enabled) clearTimeout(nextAttack);
      status.hidden = true;
      show(true);
    },
    replay: (index) => void replay(index),
    restartCampaign: () => {
      if (party?.seat === 'guest') return;
      clearTimeout(nextAttack);
      autopilot = partyAutopilots().primary;
      void restartCampaign(state).then((fresh) => {
        state = fresh;
        show();
      });
    },
    newCampaign: () => {
      if (party?.seat === 'guest') return;
      clearTimeout(nextAttack);
      autopilot = partyAutopilots().primary;
      if (!party) status.hidden = true;
      // The same block set as the campaign before.
      state = createCampaign(state.blockSet);
      show();
    },
    menu: openMainMenu,
    openLoadouts: (at) => {
      const locked = !loadoutsOpen(state);
      if (!locked && party?.seat === 'guest') return; // the host's loadouts are the campaign's
      clearTimeout(nextAttack);
      openLoadouts(host, {
        set: locked ? campaignLoadouts(state) : readLoadouts(),
        locked,
        settings,
        ...(at ? { at } : {}),
        onChange: writeLoadouts,
        onClose: () => {
          show(true);
          if (autopilot && !frame && state.taken.length > 0)
            nextAttack = setTimeout(advance, readAutopilotTuning().mapMs);
        },
      });
    },
    setDifficulty: (d) => {
      if (party?.seat === 'guest') return;
      state = withDifficulty(state, d);
      writeCampaign(state);
      show();
    },
    setBlockSet: (set) => {
      if (party?.seat === 'guest') return;
      state = withBlockSet(state, set, myCampaignBlocks());
      writeCampaign(state);
      show();
    },
  });

  function attack(index: number): void {
    if (frame || (party && (party.seat !== 'host' || !teammateOnMap || !party.paired))) return;
    const url = prepareCampaignBattle(state, index);
    if (url) launch(url);
  }

  /** A taken level again; one you left halfway carries on. */
  async function replay(index: number): Promise<void> {
    const url = campaignReplayUrl(state, index);
    if (!url) return;
    const saves = party ? [] : await missionsInProgress(await openBestStore());
    if (!saves.some((s) => s.missionId === url.searchParams.get('mission')))
      url.searchParams.set('new', '1');
    if (frame || (party && (party.seat !== 'host' || !teammateOnMap || !party.paired))) return;
    clearTimeout(nextAttack);
    launch(url);
  }

  function launch(url: URL): void {
    if (party) {
      url.searchParams.set('partyBattle', crypto.randomUUID());
      url.searchParams.set('partyBots', String(autopilotCount(partyAutopilots().count, 2)));
      party.send('campaign', 'battle', { query: url.search, state: readCampaign() });
    }
    enterBattle(url, true);
  }

  function advance(): void {
    clearTimeout(nextAttack);
    if (!autopilot || frame || party?.seat === 'guest') return;
    const world = campaignWorld(state);
    if (campaignWon(world, state)) return;
    const choices = attackable(world, state);
    const index = levelGraph(world).route.find((level) => choices.includes(level)) ?? choices[0];
    if (index === undefined) {
      autopilot = false;
      status.hidden = false;
      setText(
        status,
        str('campaign.autopilotStopped', {
          mission: String(state.seed),
          reason: str('campaign.autopilotNoAttack'),
        }),
      );
      show(true);
      return;
    }
    attack(index);
  }

  function show(keepScroll = false): void {
    const world = campaignWorld(state);
    const savedMissions = new Map(
      state.results.map((result) => [result.level, result.settings?.missionId]),
    );
    if (state.active) savedMissions.set(state.active.level, state.active.missionId);
    view.show(
      {
        ...(party?.seat !== 'guest' ? { autopilot } : {}),
        world,
        weather: world.levels.map(({ index, conditions }) => {
          const saved = parseWorldMissionId(savedMissions.get(index) ?? '');
          return saved
            ? { kind: saved.weather, ice: saved.ice }
            : { kind: conditions.weather, ice: conditions.ice };
        }),
        taken: state.taken,
        replayable: state.results.filter((r) => r.settings).map((r) => r.level),
        guest: party?.seat === 'guest',
        attackable: attackable(world, state),
        hq: hqLevel(world),
        won: campaignWon(world, state),
        strength: enemyGrowth(state),
        active: state.active?.level ?? null,
        carry: {
          money: state.money,
          income: DEFAULT_TUNING.economy.baseIncomePerSecond + state.incomeBonus,
          reserves: state.reserves,
          roles: rosterOf(loadoutsOpen(state) ? readLoadouts() : campaignLoadouts(state)),
        },
        tags: levelTags(world),
        loadoutsShut: party?.seat === 'guest' && loadoutsOpen(state),
        difficulty: state.difficulty,
        difficultyOpen: difficultyOpen(state),
        blocks: {
          set: state.blockSet,
          mine: myCampaignBlocks().length,
          warnings: state.blockSet === 'mine' ? blockSetWarnings(campaignBlocks(state)) : [],
        },
      },
      keepScroll,
    );
  }
  function enterBattle(url: URL, flyIn: boolean): void {
    const mission = parseWorldMissionId(url.searchParams.get('mission') ?? '');
    const world = campaignWorld(state);
    const level = mission?.seed === state.seed ? world.levels[mission.level] : null;
    if (!mission || !level) {
      location.replace(mapUrl);
      return;
    }

    // Starting over happens once: a reload of this page carries on.
    const here = new URL(url);
    here.searchParams.delete('new');
    if (flyIn) history.pushState(null, '', here);
    let returning = false;
    let entered = false;
    let failed = false;
    let flight: CampaignFlight | null = null;
    const battle = document.createElement('iframe') as CampaignBattleFrame;
    const takenBeforeBattle = state.taken.length;
    battle.title = str('map.world.name');
    battle.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;z-index:21;border:0;opacity:0';
    battle.inert = true;
    frame = battle;
    party?.send('campaign', 'away');
    refreshParty();
    view.setInteractive(false);
    const canFlyIn = flyIn;
    view.setLoading(flyIn);
    if (canFlyIn) flight = new CampaignFlight(view.captureBoard(), host);
    // The first crossing estimates the opening camera while the battle renderer starts.
    const held = new Set([-1, ...(mission.held ?? [])]);
    const entry = world.crossings.find(
      (crossing) =>
        (crossing.a === level.index && held.has(crossing.b)) ||
        (crossing.b === level.index && held.has(crossing.a)),
    );
    const tile = entry && (entry.a === level.index ? entry.atA : entry.atB);
    const target = () => {
      const { px, pad } = view.captureBoard();
      const origin = worldLevelOrigin(level);
      const aim = tile
        ? { x: tile[1] + 0.5, y: tile[0] + 0.5 }
        : { x: level.box.x + level.box.w / 2, y: level.box.y + level.box.h / 2 };
      return {
        originX: pad + origin.x * px,
        originY: pad + origin.y * px,
        worldPerPx: BLOCK_TUNING.cellSize / px,
        estimateX: pad + aim.x * px,
        estimateY: pad + aim.y * px,
      };
    };
    const arrival = flight?.move(target(), battle, true);

    const cleanup = () => {
      if (frame !== battle) return;
      window.removeEventListener('popstate', cleanup);
      flight?.remove();
      flight = null;
      battle.remove();
      frame = null;
      party?.send('campaign', 'here');
      refreshParty();
      view.setInteractive(true);
      view.setLoading(false);
      state = readCampaign() ?? state;
      show(true);
    };
    battle.campaign = {
      ...(autopilot && !url.searchParams.has('replay')
        ? {
            autopilot: {
              stop: () => {
                autopilot = false;
              },
            },
          }
        : {}),
      ready: (projection, resume) => {
        if (entered) return;
        entered = true;
        void (async () => {
          if (frame !== battle || returning || failed) return;
          view.setLoading(false);
          if (flight && projection) {
            flight.register(projection);
            await arrival;
          } else {
            flight?.remove();
            flight = null;
            await animate(battle, [{ opacity: 0 }, { opacity: 1 }], CAMPAIGN_CAMERA.blendMs);
          }
          if (frame !== battle || returning || failed) return;
          flight?.remove();
          flight = null;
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
          state = readCampaign() ?? state;
          show(true);
          if (projection) {
            flight = new CampaignFlight(view.captureBoard(), host);
            flight.register(projection);
            await Promise.all([flight.move(target(), battle, false), save]);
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
          if (autopilot && state.taken.length > takenBeforeBattle) {
            nextAttack = setTimeout(advance, readAutopilotTuning().mapMs);
          }
        })();
      },
      failed: () => {
        autopilot = false;
        failed = true;
        entered = true;
        flight?.remove();
        flight = null;
        battle.style.opacity = '1';
        battle.style.transform = '';
        battle.style.maskImage = '';
        const ui = battle.contentDocument?.getElementById('ui-root');
        if (ui) ui.style.opacity = '';
        battle.inert = false;
        battle.contentWindow?.focus();
      },
    };
    battle.src = url.href;
    host.append(battle);
    window.addEventListener('popstate', cleanup);
  }

  status.hidden = true;
  host.append(status);
  if (party) {
    const unsubscribe = party.subscribe(({ scope, type, data }) => {
      if (scope !== 'campaign') return;
      if (type === 'here' || type === 'ack') {
        teammateOnMap = true;
        if (type === 'here' && !frame) party.send('campaign', 'ack');
        refreshParty();
      } else if (type === 'away') {
        teammateOnMap = false;
        refreshParty();
      } else if (type === 'battle' && party.seat === 'guest' && !frame) {
        const next = data as { query: string; state: CampaignState };
        const url = new URL(location.href);
        url.search = next.query;
        state = next.state;
        writeCampaign(state);
        enterBattle(url, true);
      }
    });
    const unwatch = party.watch(() => {
      if (party.paired && !frame) party.send('campaign', 'here');
      else if (!party.paired) teammateOnMap = false;
      refreshParty();
    });
    party.connect();
    window.addEventListener(
      'pagehide',
      () => {
        unsubscribe();
        unwatch();
      },
      { once: true },
    );
  }
  show();
  if (initialBattle) enterBattle(initialBattle, false);
  window.addEventListener('popstate', () => {
    if (!frame && new URLSearchParams(location.search).get('from') === 'campaign') {
      enterBattle(new URL(location.href), false);
    }
  });
  (window as unknown as { __aoo?: unknown }).__aoo = {
    view,
    get campaign() {
      return state;
    },
  };
}

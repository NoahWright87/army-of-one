import Phaser from 'phaser';
import { findMap, MISSIONS, missionOrDefault, registerMap } from '../content/maps';
import {
  EDITOR_PREVIEW_ID,
  editorPreviewMap,
  generatedMap,
  isRuntimeMission,
} from './editor-storage';
import { genMissionId, parseGenMissionId, parseWorldMissionId } from '../gen/mission-id';
import { clearMission, loadMission, MissionSaver } from '../persistence/mission-store';
import { MemoryStore } from '../persistence/storage';
import { el, injectStyle } from '../ui/dom';
import { SCENARIO_PREVIEW_ID } from './scenario-route';
import { loadScenarioPreview } from './scenario-storage';
import { recordedTo } from '../sim/recording/records';
import { str, strDynamic } from '../content/strings';
import type { RoleId, SoldierRecord, SpawnOption } from '../contracts/mission';
import { formatBattleTime, secondsToTicks, TICKS_PER_SECOND } from '../sim/core/time';
import { resolveRenderScale } from '../render/render-scale';
import { DEFAULT_TUNING, HQ_WALK, mergeDeep, withTuning } from '../content/tuning';
import { changedStats, nested, readPath, withStats } from '../ui/weapon-lab/weapon-lab-model';
import { readWeaponStats, writeWeaponStats } from './weapon-stats-storage';
import { readAutopilotTuning, writeAutopilotTuning } from './autopilot-settings';
import { openAutopilotTuning } from '../ui/autopilot-tuning';
import { meters } from '../content/units';
import { ridesThatStay } from '../render/recorded-arrivals';
import { KeyboardMouseInput } from '../render/input/keyboard-mouse-input';
import { BriefingScreen } from '../ui/briefing/briefing-screen';
import { BRIEFINGS } from '../content/briefings';
import { BattleScene } from '../render/phaser/battle-scene';
import type { ArenaScene } from '../render/phaser/arena-scene';
import type { TextLabScene } from '../render/phaser/textlab-scene';
import { tapeMoments } from '../render/fog/fog-model';
import { FOG_LOOK } from '../content/fog';
import { areaMapDef, atRoadMouth, hqCrossings, isAreaId, startArea } from './area-main';
import { HQ_DOCS } from '../content/hq';
import { HQ_MISSION_ID, type HqArea } from '../content/hq-areas';
import { DEPTH } from '../render/depth';
import { hqAreaUrl } from './hq-url';
import { scenarioContent } from '../gen/scenario';
import { classOf } from '../content/class-colors';
import { classColors } from '../ui/settings/class-colors-store';
import { soldierLook } from '../content/soldier-pack';
import { vehicleRig } from '../content/vehicle-pack';
import { SoldierArt } from '../render/soldier-pack/soldier-art';
import { startupImages } from '../render/assets/startup-assets';
import { loadMapArt } from '../render/assets/map-art';
import {
  BasicTraining,
  BT_ACTIVE_KEY,
  BT_COACH_IN_WORLD,
  BT_DONE_KEY,
  type BtHint,
} from './basic-training';
import {
  basicTrainingOverlay,
  BT_BEACONS,
  courseBeacons,
  courseOverlay,
} from './basic-training-overlay';
import { CourseDirector } from './course';
import { BOOT_CAMP_ID } from '../content/basic-training-id';
import { BASIC_TRAINING, BASIC_TRAINING_ID } from '../content/maps/basic-training';
import { applyGateDelays, applyStation, btStation } from '../content/maps/basic-training-stations';
import { loadScript } from './sarge-script-store';
import { Coach, firstVisible, type CoachStep } from '../ui/coach/coach';
import { pointAt } from '../ui/coach/pointer';
import { pulseSteps } from '../ui/coach/pulse';
import { roleDef } from '../content/roles';
import { loadModule } from './load-module';
import { countGraphicsReload, graphicsRecovery } from './graphics-recovery';
import { readLoadouts, withRoster, writeLoadouts } from './loadout-storage';
import { openLoadouts } from '../ui/loadout/loadout-screen';
import { HUB_MAP } from '../content/hub';
import type { ArenaConfig } from '../gen/arena';
import { BackgroundPreloadScene, PreloadScene } from '../render/phaser/preload-scene';
import {
  reportFatalError,
  runtimeContext,
  runtimePhase,
  showLoading,
  updateLoading,
} from './runtime-errors';
import { createIdleLoop } from './idle-loop';
import type { SceneServices } from '../render/phaser/services';
import {
  Busy,
  Caption,
  CompleteScreen,
  DevBar,
  LeadInHint,
  Notice,
  QuickRedeployHint,
  setTransitionMs,
  TimelineJsonPanel,
  TitleScreen,
  type TitleLibraryItem,
} from '../ui/flow/flow-screens';
import { CountdownOverlay } from '../ui/hud/countdown-overlay';
import { ChatRadial } from '../ui/hud/chat-radial';
import { levelLabel } from '../ui/hud/hud-model';
import { InteractHint } from '../ui/hud/interact-hint';
import { PauseOverlay } from '../ui/hud/pause-overlay';
import { showSoldierPerformance } from '../ui/hud/soldier-performance';
import { soldierPerformance } from '../sim/tape/soldier-performance';
import { DebugOverlay, Hud } from '../ui/hud/hud';
import { Minimap } from '../ui/minimap/minimap';
import { PauseMap } from '../ui/minimap/pause-map';
import { Forecast } from '../timeline/forecast';
import {
  isMinimapSetting,
  MINIMAP_SETTING_IDS,
  minimapSettingDefs,
  readMinimapSettings,
} from '../ui/minimap/minimap-settings';
import { RespawnScreen } from '../ui/respawn/respawn-screen';
import type { RespawnProps } from '../ui/respawn/respawn-model';
import { InWorldRespawn } from '../ui/inworld/inworld-respawn';
import type { TimeControls } from '../render/time-controls';
import { createWorld } from '../sim/sim';
import { IDLE_INPUT } from '../sim/entities/soldier';
import { leadInStart, spawnRules } from '../timeline/spawn-options';
import { firstStrictDrift } from '../sim/tape/drift';
import { knownThings, RevealGrid, revealOptions } from '../timeline/reveal';
import {
  isRespawnSetting,
  readRespawnSettings,
  respawnSettingDefs,
} from '../ui/respawn/respawn-settings';
import {
  bindDisplaySettings,
  displaySettingDefs,
  SETTING_IDS,
} from '../ui/settings/display-settings';
import { SettingsStore } from '../ui/settings/registry';
import { PlayerSettingsScreen } from '../ui/settings/player-settings-screen';
import { AIM_CHOICES, aimChoice, setAimChoice, type AimChoice } from './player-settings';
import { SettingsPanel } from '../ui/settings/settings-panel';
import {
  effectiveTuning,
  tuningOverrides,
  tuningSettingDefs,
} from '../ui/settings/tuning-settings';
import { addToLibrary, readLibrary } from './replay-library';
import { offerLink, packedFromHash, packRun, shareUrl, unpackRun, type SharedRun } from './share';
import { Autopilot } from './autoplay';
import { CampaignAutopilot } from './campaign-autopilot';
import { keepScreenOn } from './keep-screen-on';
import { AUTO_LIVES, parseAutoplay } from './autoplay-lives';
import { createDefaultSession } from './battle-setup';
import { BattleParty, rebuildPartyHistory } from './multiplayer/battle';
import { partyCode, partyRoom } from './multiplayer/room';
import { PartyMenu } from './multiplayer/menu';
import { autopilotCount, partyAutopilots } from './multiplayer/autopilot-room';
import { LocalAutopilotSquad } from './multiplayer/local-squad';
import {
  GameController,
  type BattleHost,
  type CompleteResults,
  type GameUi,
  type RespawnHandle,
} from './game';
import { REPLAY_VERSION, ReplayPlayer } from './replay/replay-player';
import { TapePlayer, type ReplaySource } from './replay/tape-player';
import { ReplayScene, type ReplayControls } from '../render/phaser/replay-scene';
import { ResultsScreen } from '../ui/results/results-screen';
import {
  parseBests,
  radarAxes,
  resultStats,
  scrubMarks,
  updateBests,
} from '../ui/results/results-model';
import {
  controlScheme,
  cycleSpeed,
  GAME_SETTING_IDS,
  gameSettingDefs,
  INPUT_SETTING_IDS,
  autoAimRoleSetting,
  inputSettingDefs,
  resolvePace,
} from './game-settings';
import { AutoAimInput, type AutoFireMode } from '../render/input/auto-aim';
import { AimWatch, GripAimInput } from '../render/input/aim-cue';
import type { InputSource } from '../render/input/input-source';
import { TouchInput } from '../render/input/touch-input';
import { TouchControls } from '../ui/touch/touch-controls';
import { looksLikeTouch } from '../ui/touch/stick-math';
import type { MapDef } from '../sim/world/map';
import type { Tuning } from '../content/tuning';
import { HeadlessBattleHost } from './headless';
import { installHotkeys } from './hotkeys';
import type { LiveRun } from './live-run';
import {
  createInlineResolveRunner,
  createWorkerResolveRunner,
  type ResolveRunner,
} from './resolve-runner';
import { openBestStore } from './storage/indexeddb-store';
import { finishLevel, settingsFor } from '../gen/campaign';
import { DIFFICULTY, TRAINING_TUNING } from '../content/difficulty';
import { levelResult } from '../gen/campaign-result';
import {
  applyLevelSettings,
  createCampaign,
  campaignWorld,
  openCampaignMap,
  openWarMapPage,
  readCampaign,
  writeCampaign,
} from './campaign-storage';
import { countsForWw2, readWw2Roster, winWw2Mission } from './ww2-progress';
import { PromotionScreen } from '../ui/results/promotion-screen';
import {
  afterBattle,
  EMPTY_ROSTER,
  veteranRole,
  type Roster,
  type ServiceRow,
} from '../timeline/veterans';
import { browserStorage } from './storage';
import { SEED_TAG_SETTING, seedTagSettingDef, seedTagText, showSeedTag } from '../ui/hud/seed-tag';
import { buildInfo } from './build-info';
import { campaignFrame, hqFrame, type BattleProjection } from './campaign-frame';

export const SETTINGS_STORAGE_KEY = 'army-of-one.settings.v1';

const params = new URLSearchParams(window.location.search);
/** Share links are hidden until there's a backend (`?share=1` brings them back). */
const SHARE_LINKS = params.get('share') === '1';
const sceneParam = params.get('scene') === 'multiplayer' ? 'hub' : params.get('scene');
/** `?scene=gallery` (visual test page), `?scene=sandbox` (old free-play battle), else the game. */
/**
 * The HQ is the front door: `/` with nothing else asked for. `?scene=title`
 * is the old title menu; missions, autoplay, stress runs and shared replays go to the game.
 */
const wantsHub =
  sceneParam === 'hub' ||
  sceneParam === 'weapons' || // the HQ with the weapon lab open
  (sceneParam === null &&
    !params.has('mission') &&
    !params.has('autoplay') &&
    !params.has('stress') &&
    !packedFromHash(window.location.hash));
const mode = wantsHub
  ? 'hub'
  : sceneParam === 'gallery'
    ? 'gallery'
    : sceneParam === 'sandbox'
      ? 'sandbox'
      : sceneParam === 'arena' // the dev arena
        ? 'arena'
        : sceneParam === 'textlab' // in-world text: signposts, speech, chatter
          ? 'textlab'
          : 'game';
/** Dev tools: dev builds, or `?dev=1` on any build (for playtesting a preview/production build). */
const DEV = import.meta.env.DEV || params.get('dev') === '1';
const SPEED_CHOICES = ['0.25', '0.5', '1', '2', '4'];
/**
 * Which mission to play: `?mission=<id>`, else the last one picked, else the default.
 * mission-03 is the only mission, so removed ids (mission-01/02) fall back to it.
 */
const MISSION_STORAGE_KEY = 'army-of-one.mission';
// The block editor's Play button: build the map from the editor's saved block.
{
  // A generated mission (`gen-<seed>`): stitched from map blocks. Also the one
  // remembered from last time.
  const want = params.get('mission') ?? readStoredMission();
  // A campaign battle: the campaign's own world and the settings the level started
  // with.
  const camp = want && params.get('from') === 'campaign' ? readCampaign() : null;
  const settings = camp && want ? settingsFor(camp, want) : null;
  if (want && (parseGenMissionId(want) || parseWorldMissionId(want))) {
    updateLoading(str('loading.map'), 'boot', 25);
    // Give the browser a paint opportunity before synchronous map generation.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  if (want && camp && settings) {
    const gen = generatedMap(want, { world: campaignWorld(camp) });
    if (gen) registerMap(applyLevelSettings(gen, settings));
  } else if (want) {
    // Official blocks only, unless `pool=mine` (your saved blocks too; off by default).
    const gen = generatedMap(want, { includeMine: params.get('pool') === 'mine' });
    if (gen) registerMap(gen);
  }
}
if (params.get('mission') === EDITOR_PREVIEW_ID) {
  const preview = editorPreviewMap();
  if (preview) registerMap(preview);
}
const scenarioMap =
  params.get('mission') === SCENARIO_PREVIEW_ID ? loadScenarioPreview() : undefined;
if (scenarioMap) registerMap(scenarioMap);
/** Walk on to another HQ area (through the overview's camera flight when inside it). */
function walkToArea(to: HqArea, board: { x: number; y: number }): void {
  const hq = hqFrame();
  if (hq?.walkTo) {
    const projection = campaignProjection();
    game.loop.sleep();
    game.sound?.stopAll();
    hq.walkTo(to.id, board, projection);
    return;
  }
  // Not inside the overview: go straight to the next area's page.
  window.location.assign(hqAreaUrl(to, board, window.location.href));
}

/** The HQ's firing range: a mission with a spawn screen, every class free, no echoes. */
const rangeMap =
  params.get('mission') === HQ_MISSION_ID.range
    ? regenTargets(scenarioContent(HQ_DOCS.range, HQ_MISSION_ID.range, 'hq.area.range'), 'range')
    : params.get('mission') === HQ_MISSION_ID.vehicles
      ? regenTargets(
          scenarioContent(HQ_DOCS.vehicles, HQ_MISSION_ID.vehicles, 'hq.area.vehicles'),
          'vehicles',
        )
      : undefined;
if (rangeMap) registerMap(rangeMap);
/**
 * An HQ range: practice targets come back after a short rest, and you run in at a spawn (a
 * parachute would turn the vehicles away).
 */
function regenTargets(map: MapDef, id: 'range' | 'vehicles'): MapDef {
  const objectives = map.objectives?.map((o) => (o.target ? { ...o, regen: true as const } : o));
  // Each spawn runs in from its nearest road: in at the map edge, up the road to the spawn.
  const roads = hqCrossings(id);
  const spawnPoints = map.spawnPoints.map((sp) => {
    const road = roads
      .map((r) => ({ r, d: Math.hypot(r.x - sp.position.x, r.y - sp.position.y) }))
      .sort((a, b) => a.d - b.d)[0]?.r;
    if (!road) return { ...sp, arrival: { kind: 'run' as const } };
    const facing = Math.atan2(-road.out.y, -road.out.x);
    const position = {
      x: road.x - road.out.x * HQ_WALK.runInDepth,
      y: road.y - road.out.y * HQ_WALK.runInDepth,
    };
    const from = { x: road.x + road.out.x * 64, y: road.y + road.out.y * 64 };
    return { ...sp, position, facing, arrival: { kind: 'run' as const, path: [from] } };
  });
  return { ...map, spawnPoints, ...(objectives ? { objectives } : {}) };
}
const ASKED = params.get('mission') ?? readStoredMission();
// Old links to the elevation test map: it's part of the sniper range now.
const PICKED = missionOrDefault(ASKED === 'elevation' ? 'sniper-range' : ASKED);
/** A practice range: Respawn, falling or another loadout starts it afresh, without echoes. */
const onRange = Boolean(rangeMap ?? PICKED.range);
/**
 * You deploy your own loadouts, unless the map brings a roster (a campaign's, basic
 * training's). Scripted dev lives keep the plain built-in roles they were written for.
 */
const MISSION =
  PICKED.id === BASIC_TRAINING_ID ||
  PICKED.training ||
  params.has('autoplay') ||
  params.has('stress')
    ? PICKED
    : withRoster(PICKED);
/** Basic training: its drill sergeant and its progress (unlocks, hints). */
const loadedScript = MISSION.id === BASIC_TRAINING_ID ? loadScript(safeLocalStorage()) : null;
const training = loadedScript ? new BasicTraining(safeLocalStorage(), loadedScript.script) : null;
/** A scenario with a drill sergeant: his cues, and on a training course the classes and hints. */
const course = MISSION.cues?.length || MISSION.training ? new CourseDirector(MISSION) : null;
/** Whoever hints what to deploy on the respawn view. */
const coaching = training ?? course;
const courseSession = (director: CourseDirector) => {
  const beacons = courseBeacons(director, MISSION);
  return { overlay: courseOverlay(director, MISSION, beacons), beacons };
};
/** The drill sergeant over the battle, if this mission has one. */
const sergeant = () =>
  training
    ? { overlay: basicTrainingOverlay(training), beacons: BT_BEACONS }
    : course
      ? courseSession(course)
      : {};
/** `?station=r3`: the course as it stands at that station (the editor's "start here"). */
const trainingStation = training ? btStation(params.get('station') ?? '') : undefined;
if (trainingStation) applyStation(BASIC_TRAINING, trainingStation);
// How long each gate waits is in Sarge's script, so it's tuned beside his lines.
if (loadedScript) applyGateDelays(BASIC_TRAINING, loadedScript.script.gateDelays);
// Playtests get a way back to the tool they came from.
const worldPlaytest = parseWorldMissionId(MISSION.id);
/** A level of the campaign in progress: no title screen, back to the map. */
const campaignBattle =
  worldPlaytest && params.get('from') === 'campaign'
    ? (() => {
        const c = readCampaign();
        return c && c.seed === worldPlaytest.seed ? c : null;
      })()
    : null;
/** A level already taken, played again for fun: the campaign doesn't change. */
const campaignReplay = !!campaignBattle && params.get('replay') === '1';
/** Started from the HQ: straight into the mission, and a way back. */
const fromHub = params.get('go') === '1';
/** Picked on the campaign map: that's where leaving and winning lead. */
const fromMap = fromHub && params.get('from') === 'map';
/**
 * The veterans this battle can use and change; null where it isn't part of a campaign: a skirmish,
 * a battle already won, or one with a friend (whose roster would it be?).
 */
let roster: Roster | null = partyCode()
  ? null
  : campaignBattle
    ? campaignReplay
      ? null
      : (readCampaign()?.veterans ?? EMPTY_ROSTER)
    : fromMap && countsForWw2(MISSION.id)
      ? readWw2Roster()
      : null;

/** The painted camera projection in CSS pixels, including render scale. */
function campaignProjection(): BattleProjection | null {
  const key = game.scene.isActive('replay') ? 'replay' : 'battle';
  if (!game.scene.isActive(key)) return null;
  const camera = game.scene.getScene(key).cameras.main;
  const rect = game.canvas.getBoundingClientRect();
  const cssScale = rect.width / game.scale.width;
  return {
    x: rect.left + (camera.width / 2 - camera.midPoint.x * camera.zoom) * cssScale,
    y: rect.top + (camera.height / 2 - camera.midPoint.y * camera.zoom) * cssScale,
    zoom: camera.zoom * cssScale,
  };
}

/** The last thing on the pause card, and in the HQ's menu. */
function addAutopilotTuning(): void {
  pauseUi.addAction({
    label: str('autopilot.tune.title'),
    quiet: true,
    run: () => openAutopilotTuning(uiRoot, readAutopilotTuning(), writeAutopilotTuning),
  });
}

/** Back to the HQ. */
function openHub(): void {
  try {
    window.sessionStorage.removeItem(BT_ACTIVE_KEY); // leaving ends basic training in progress
  } catch {
    // fine
  }
  // An area of the HQ overview: fly back out to it.
  const hq = hqFrame();
  if (hq) {
    const projection = campaignProjection();
    game.loop.sleep();
    game.sound?.stopAll();
    hq.returnToMap(projection);
    return;
  }
  const url = new URL(window.location.href);
  const dev = url.searchParams.get('dev');
  url.search = '';
  if (dev) url.searchParams.set('dev', dev);
  url.hash = '';
  window.location.assign(url.toString());
}

function openPartyHq(): void {
  const url = new URL(window.location.href);
  url.search = new URLSearchParams({ scene: 'hub', partyMenu: '1' }).toString();
  url.hash = '';
  (campaignFrame() ? window.parent : window).location.assign(url.toString());
}

function readStoredMission(): string | null {
  try {
    return window.localStorage.getItem(MISSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** A known map, or a generated mission made (and registered) on the spot. */
function findOrGenerate(id: string): MapDef | undefined {
  const known = findMap(id);
  if (known) return known;
  const gen = generatedMap(id);
  if (gen) registerMap(gen);
  return gen ?? undefined;
}

/** The world map generator viewer, optionally on a seed. */
function openWorld(seed?: number): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('mission');
  url.searchParams.set('scene', 'world');
  if (seed !== undefined) url.searchParams.set('seed', String(seed));
  else url.searchParams.delete('seed');
  url.hash = '';
  window.location.assign(url.toString());
}

/** The block editor: the title screen's link. */
/** Back to the Sarge editor from a test play. */
function openSargeEditor(): void {
  const url = new URL(window.location.href);
  const dev = url.searchParams.get('dev');
  url.search = '';
  url.searchParams.set('scene', 'sarge');
  if (dev) url.searchParams.set('dev', dev);
  url.hash = '';
  window.location.assign(url.toString());
}

function openEditor(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('mission');
  url.searchParams.delete('go');
  url.searchParams.set('scene', 'editor');
  url.hash = '';
  window.location.assign(url.toString());
}

function pickMission(id: string): void {
  try {
    window.localStorage.setItem(MISSION_STORAGE_KEY, id);
  } catch {
    // remembered for this URL only
  }
  const url = new URL(window.location.href);
  url.searchParams.set('mission', id);
  url.hash = ''; // leaving a shared replay's viewer
  window.location.assign(url.toString());
}

// Settings: display/debug, respawn screen, game flow, and every sim tuning value.
const settings = new SettingsStore(browserStorage(), SETTINGS_STORAGE_KEY);
settings.register(displaySettingDefs());
// The seed tag: which map is this? On by default in preview builds.
settings.register([seedTagSettingDef(buildInfo().preview)]);
const applySeedTag = () =>
  showSeedTag(settings.get(SEED_TAG_SETTING) === true ? seedTagText(MISSION.id) : null);
applySeedTag();
settings.subscribe((id) => {
  if (id === SEED_TAG_SETTING) applySeedTag();
});
settings.register(minimapSettingDefs());
settings.register(respawnSettingDefs());
settings.register(gameSettingDefs());
settings.register(inputSettingDefs());
settings.register(tuningSettingDefs(DEFAULT_TUNING));
const display = bindDisplaySettings(settings);
/** The numbers under the player's own F2 settings: a campaign's difficulty, a course's. */
function baseTuning() {
  if (campaignBattle)
    return withTuning(DEFAULT_TUNING, DIFFICULTY[campaignBattle.difficulty].tuning);
  return PICKED.training ? withTuning(DEFAULT_TUNING, TRAINING_TUNING) : DEFAULT_TUNING;
}
/**
 * The tuning a battle runs with. Enemy squads are on, except for dev autoplay
 * stories (scripted lives can't fight them): add `&enemies=1` to keep them, `&enemies=0` to
 * turn them off anywhere.
 */
function gameTuning() {
  const t = {
    ...withStats(effectiveTuning(settings, baseTuning()), readWeaponStats()),
    autopilot: readAutopilotTuning(),
  };
  const flag = params.get('enemies');
  const off = flag === '0' || (params.has('autoplay') && flag !== '1');
  return off ? withTuning(t, { ai: { enabled: false } }) : t;
}

// DOM overlays.
const uiRoot = document.getElementById('ui-root') ?? document.body;
const hud = new Hud(uiRoot);
const countdown = new CountdownOverlay(uiRoot);
const pauseUi = new PauseOverlay(uiRoot);
const chat = new ChatRadial(uiRoot);
const interactHint = new InteractHint(uiRoot);
const partyUi = new PartyMenu(uiRoot, mode === 'hub', openPartyHq, params.get('partyMenu') === '1');
const leadInHint = new LeadInHint(uiRoot);
const debug = new DebugOverlay(uiRoot);
const caption = new Caption(uiRoot);
const busy = new Busy(uiRoot);
const notice = new Notice(uiRoot);
const title = new TitleScreen(uiRoot);
/** Points at the one control that matters (basic training's respawn hints). */
const coach = new Coach(uiRoot);
// Told to step out: a hand on the pause button, then on the card's Step out.
if (course) {
  pointAt(uiRoot, () =>
    course.stepOutNow
      ? firstVisible(uiRoot, '.aoo-pause [data-action="stepOut"]', '.aoo-pausebtn')
      : null,
  );
}

/**
 * The coach's steps for a basic-training hint in the respawn view: the chevron to
 * pick, the class on the card, then DEPLOY.
 */
function inWorldCoachSteps(h: BtHint, props: RespawnProps): CoachStep[] {
  const iw = () => document.querySelector('.aoo-iw') ?? document.body;
  const deploy = (text: string): CoachStep => ({
    target: () => firstVisible(iw(), '.go'),
    text,
  });
  const pick = (key: string, text: string): CoachStep => ({
    target: () => firstVisible(iw(), `.chev[data-select="${key}"]`),
    text,
    done: () => !!iw().querySelector(`.chev.sel[data-select="${key}"]`),
  });
  switch (h.kind) {
    case 'deploy':
      return [deploy(str(h.text))];
    case 'resume':
      return [
        pick(`resume:${h.soldierId}`, str('bt.coach.resumeIw')),
        deploy(str('bt.coach.deployNow')),
      ];
    case 'spawn': {
      const steps: CoachStep[] = [];
      const pref = props.preferred;
      const sp = h.spawnPointId ?? (pref?.kind === 'new' ? pref.spawnPointId : null);
      if (sp) {
        const text = h.spawnPointId
          ? str(h.text, { place: strDynamic(h.place) })
          : str('bt.coach.pickSpawn');
        steps.push(pick(`new:${sp}`, text));
      }
      if (h.role) {
        const role = h.role;
        const name = str(roleDef(role).nameKey);
        steps.push({
          target: () => firstVisible(iw(), `.roles [data-role="${role}"]`),
          text: str('bt.coach.role', { role: name }),
          done: () => !!iw().querySelector(`.roles .on[data-role="${role}"]`),
        });
      }
      steps.push(deploy(str('bt.coach.deployNow')));
      return steps;
    }
  }
}

/** Glows on the marker to go in at for as long as the view is open, and on what to press next. */
function pulseHint(h: BtHint, props: RespawnProps): () => void {
  const key =
    h.kind === 'resume'
      ? `resume:${h.soldierId}`
      : h.kind === 'spawn' && h.spawnPointId
        ? `new:${h.spawnPointId}`
        : null;
  return pulseSteps(inWorldCoachSteps(h, props), () =>
    key ? document.querySelector(`.aoo-iw .chev[data-select="${key}"]`) : null,
  );
}

/** The coach's steps for a basic-training hint on the respawn screen. */
function coachSteps(h: BtHint): CoachStep[] {
  const rs = () => document.querySelector('.aoo-respawn') ?? document.body;
  const deploy = (text: string): CoachStep => ({
    target: () => firstVisible(rs(), '.rs-deploy'),
    text,
  });
  const pick = (key: string, text: string): CoachStep => ({
    target: () => firstVisible(rs(), `[data-select="${key}"]`),
    text,
    done: () => !!rs().querySelector(`.sel[data-select="${key}"]`),
  });
  switch (h.kind) {
    case 'deploy':
      return [deploy(str(h.text))];
    case 'resume':
      return [pick(`resume:${h.soldierId}`, str(h.text)), deploy(str('bt.coach.deployNow'))];
    case 'spawn': {
      const steps: CoachStep[] = [];
      if (h.spawnPointId) {
        steps.push(pick(`new:${h.spawnPointId}`, str(h.text, { place: strDynamic(h.place) })));
      }
      if (h.role) {
        const role = h.role;
        const name = str(roleDef(role).nameKey);
        const picked = () => firstVisible(rs(), '.rs-role-btn')?.getAttribute('title') === name;
        const menuOpen = () => !!firstVisible(rs(), '.rs-role-menu');
        steps.push(
          {
            target: () => firstVisible(rs(), '.rs-role-btn'),
            text: str('bt.coach.role', { role: name }),
            done: () => menuOpen() || picked(),
          },
          {
            target: () => firstVisible(rs(), `[data-role="${role}"]`),
            text: str('bt.coach.roleItem', { role: name }),
            done: picked,
          },
        );
      }
      steps.push(deploy(str('bt.coach.deployNow')));
      return steps;
    }
  }
}
const complete = new CompleteScreen(uiRoot);
const results = new ResultsScreen(uiRoot);
const promotions = new PromotionScreen(uiRoot);
const quickHint = new QuickRedeployHint(uiRoot);
const panel = new SettingsPanel(uiRoot, settings);
// Touch controls and auto-aim.
const touchDevice = looksLikeTouch({
  coarse: window.matchMedia?.('(pointer: coarse)').matches ?? false,
  fine: window.matchMedia?.('(any-pointer: fine)').matches ?? false,
  maxTouchPoints: navigator.maxTouchPoints ?? 0,
});
const touchControls = new TouchControls(uiRoot);
hud.loadout.addTool(touchControls.scopeBtn);
// What you rarely need is on the pause card.
// Players get a handful of choices; the long list is a dev tool.
const options = new PlayerSettingsScreen(
  uiRoot,
  [
    {
      label: str('options.aim'),
      choices: AIM_CHOICES.map((value) => ({ value, label: str(`options.aim.${value}`) })),
      get: () => aimChoice(settings, touchDevice),
      set: (v) => setAimChoice(settings, v as AimChoice),
    },
    {
      label: str('options.stance'),
      choices: (['manual', 'auto'] as const).map((value) => ({
        value,
        label: str(`options.stance.${value}`),
      })),
      get: () => (settings.getBool(INPUT_SETTING_IDS.autoStance) ? 'auto' : 'manual'),
      set: (v) => settings.set(INPUT_SETTING_IDS.autoStance, v === 'auto'),
    },
    {
      label: str('options.echoPaths'),
      choices: (['off', 'on'] as const).map((value) => ({
        value,
        label: str(`options.echoPaths.${value}`),
      })),
      get: () => (settings.getBool(SETTING_IDS.echoPaths) ? 'on' : 'off'),
      set: (v) => settings.set(SETTING_IDS.echoPaths, v === 'on'),
    },
  ],
  DEV || buildInfo().preview ? () => panel.toggle(true) : undefined,
);
pauseUi.addAction({ label: str('pause.settings'), run: () => options.open() });
// The orders again.
const briefing = BRIEFINGS[MISSION.id];
if (briefing)
  pauseUi.addAction({
    label: str('brief.open'),
    run: () => void new BriefingScreen(uiRoot, briefing, MISSION, { onDeploy: null }),
  });
pauseUi.addAction({
  label: str('duo.title'),
  run: () => partyUi.open(),
  when: () => partyUi.available,
});
const scheme = () =>
  controlScheme(
    settings.getString(INPUT_SETTING_IDS.mode),
    settings.getString(INPUT_SETTING_IDS.autoAim),
    touchDevice,
  );
quickHint.setBig(scheme().touch);
settings.subscribe((id) => {
  if (id === INPUT_SETTING_IDS.mode || id === INPUT_SETTING_IDS.autoAim) {
    quickHint.setBig(scheme().touch);
  }
});
/** The live soldier's input: keyboard/mouse or touch, optionally wrapped in auto-aim. */
function makeControls(
  scene: Phaser.Scene,
  map: MapDef,
  tuning: Tuning,
  liveId: string,
  opts: { autoAim?: boolean } = {},
): InputSource {
  const sc = scheme();
  // Touch aiming: tap-to-aim (touch the field; also overrides auto-aim while held),
  // or the old aim stick when auto-aim is off.
  // (#79) Twin sticks, the default: a floating aim stick bottom right, throw buttons, a scope.
  const aimMode = settings.getString(INPUT_SETTING_IDS.touchAim);
  const twin = aimMode !== 'stick' && aimMode !== 'tap';
  const tap = aimMode === 'tap';
  touchControls.setTapAim(tap);
  touchControls.setTwin(twin);
  touchControls.setAimStick(!tap && !twin && !sc.autoAim);
  touchControls.setVisible(sc.touch);
  const toWorld = (cx: number, cy: number) => {
    const canvas = scene.game.canvas;
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const p = scene.cameras.main.getWorldPoint(
      ((cx - r.left) * scene.scale.width) / r.width,
      ((cy - r.top) * scene.scale.height) / r.height,
    );
    return { x: p.x, y: p.y };
  };
  let auto: InputSource | null = null;
  const watch = new AimWatch({
    map,
    tuning,
    inSight: (id) => (game.scene.getScene('battle') as BattleScene).enemyInSight(id) !== false,
  });
  const device: InputSource = sc.touch
    ? new TouchInput(touchControls, {
        tuning,
        toWorld,
        autoStance: () => settings.getBool(INPUT_SETTING_IDS.autoStance),
        twin,
        autoTarget: () => auto?.aimTarget?.() ?? null,
        watch,
      })
    : new KeyboardMouseInput(scene);
  // The aim holds on to enemies a little. Not in the HQ: nobody to shoot.
  const base = opts.autoAim === false ? device : new GripAimInput(device, watch);
  // The HQ: no auto-aim/auto-fire (it would keep closing the signs you read).
  const source = opts.autoAim === false ? base : autoAimed(base, map, tuning, liveId);
  if (source !== base) auto = source;
  // Tap mode grabs the reticle where it's drawn.
  touchControls.reticle = () => {
    const w = source.pointerWorld();
    if (!w) return null;
    const cam = scene.cameras.main;
    const r = scene.game.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const gx = (w.x - cam.worldView.x) * cam.zoom;
    const gy = (w.y - cam.worldView.y) * cam.zoom;
    return {
      x: r.left + (gx * r.width) / scene.scale.width,
      y: r.top + (gy * r.height) / scene.scale.height,
    };
  };
  return source;
}

function autoAimed(base: InputSource, map: MapDef, tuning: Tuning, liveId: string): InputSource {
  return new AutoAimInput(base, {
    map,
    tuning,
    liveId,
    // Asked every tick, so a change on the pause card counts in this life.
    fireMode: () => settings.getString(INPUT_SETTING_IDS.autoFire) as AutoFireMode,
    // Auto-aim per role.
    enabledFor: (r) => scheme().autoAim && settings.getBool(autoAimRoleSetting(r ?? 'rifleman')),
    inSight: (id) => (game.scene.getScene('battle') as BattleScene).enemyInSight(id) !== false,
  });
}
// In-game minimap.
const minimap = new Minimap(uiRoot);
// … and the big one on the pause card.
const pauseMap = new PauseMap(pauseUi.mapSlot, minimap, (seconds) =>
  settings.set(MINIMAP_SETTING_IDS.forecast, seconds),
);
pauseUi.onOpen = (open) => pauseMap.show(open);
const applyMinimapSettings = () => {
  const s = readMinimapSettings(settings);
  minimap.setSettings(s);
  pauseMap.setSettings(s);
};
applyMinimapSettings();
if (mode === 'game') minimap.setLevel(levelLabel(MISSION));
settings.subscribe((id) => {
  if (isMinimapSetting(id)) applyMinimapSettings();
});
debug.setVisible(display.debugOverlay);
// Spinner delay and transition length follow their settings.
const applyFlowTimings = () => {
  busy.setDelay(settings.getNumber(GAME_SETTING_IDS.spinnerThresholdMs));
  setTransitionMs(settings.getNumber(GAME_SETTING_IDS.transitionMs));
};
applyFlowTimings();
settings.subscribe((id, v) => {
  if (id === SETTING_IDS.debugOverlay) debug.setVisible(v === true);
  if (id === GAME_SETTING_IDS.spinnerThresholdMs || id === GAME_SETTING_IDS.transitionMs) {
    applyFlowTimings();
  }
  if (id === SETTING_IDS.renderScale) applyRenderScale();
});

const services: SceneServices = {
  display,
  hud,
  takenCorner: () => minimap.cornerTaken(),
  countdown,
  pauseUi,
  chat,
  interactHint,
  auto: () => ({
    stance: settings.getBool(INPUT_SETTING_IDS.autoStance),
    weapon: settings.getBool(INPUT_SETTING_IDS.autoWeapon),
  }),
  partyUi,
  debug,
  commands: {},
  leadInHint,
  leadInPreview: () => settings.getBool(GAME_SETTING_IDS.ghostArrow),
  renderScale: () => renderScale,
  forecastTicks: () => secondsToTicks(settings.getNumber(MINIMAP_SETTING_IDS.forecast)),
  createSession: () => {
    const tuning = gameTuning();
    const session = createDefaultSession(tuning, () => {
      throw new Error('replaced below');
    });
    return {
      ...session,
      makeInput: (scene: Phaser.Scene) =>
        makeControls(scene, session.world.map, tuning, session.liveId),
    };
  },
};

// The game flow starts at once (title, save loading) while Phaser boots and loads assets
// in parallel; a battle that starts before the assets are in waits for them.
let markAssetsReady: () => void = () => {};
let failAssetsReady: (error: Error) => void = () => {};
let imagesReady = false;
let waitingForImages = false;
let imagePercent = 35;
let imageMessage = str('loading.images');
const assetsReady = new Promise<void>((resolve, reject) => {
  markAssetsReady = () => {
    imagesReady = true;
    resolve();
  };
  failAssetsReady = reject;
});
void assetsReady.catch(reportFatalError);

function warmSoldier(textures: Phaser.Textures.TextureManager, roleId: RoleId): void {
  if (display.soldierArt !== 'baked') return;
  const art = SoldierArt.of(textures);
  art.sync({ on: true, fps: Number(display.soldierFps), size: Number(display.soldierSize) });
  const colors = classColors(classOf(roleId));
  const rig = vehicleRig(roleId);
  const look = soldierLook(roleId);
  if (rig) art.vehicle(rig, colors);
  else if (look) art.figure(look, colors);
}

const [gallery, arena, textLab, hub] = await Promise.all([
  mode === 'gallery' ? loadModule(() => import('../render/phaser/gallery-scene')) : null,
  mode === 'arena' ? loadModule(() => import('../render/phaser/arena-scene')) : null,
  mode === 'textlab' ? loadModule(() => import('../render/phaser/textlab-scene')) : null,
  mode === 'hub' ? loadModule(() => import('./hub-main')) : null,
]);
const arenaScene = arena ? new arena.ArenaScene(services) : null;
const textLabScene = textLab ? new textLab.TextLabScene(display) : null;
const requestedArea = params.get('area');
const hqArea = isAreaId(requestedArea) ? requestedArea : 'command';
const hqMap =
  hub && params.get('old') !== '1' && sceneParam !== 'weapons' ? areaMapDef(hqArea) : null;
updateLoading(imageMessage, 'boot', imagePercent);
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#111418',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  // Dual-GPU laptops: ask for the discrete GPU.
  render: { powerPreference: 'high-performance', antialias: display.antialias },
  // Mobile Safari otherwise starts up to 32 image requests together. Bound both
  // resource pressure and stalled requests; Phaser retries transient network failures twice.
  loader: { maxParallelDownloads: 6, timeout: 15_000, maxRetries: 2 },
  scene: [
    new PreloadScene(
      mode === 'game' || mode === 'hub'
        ? null
        : mode === 'gallery'
          ? 'gallery'
          : mode === 'arena'
            ? 'arena'
            : mode === 'textlab'
              ? 'textlab'
              : 'battle',
      () => markAssetsReady(),
      (error) => failAssetsReady(error),
      (done, total) => {
        // Reserve the last few points for texture setup and opening the requested screen.
        imagePercent = 35 + Math.floor((60 * done) / Math.max(1, total));
        imageMessage = str(done === total ? 'loading.level' : 'loading.images');
        updateLoading(imageMessage, 'boot', imagePercent);
        if (waitingForImages) updateLoading(imageMessage, 'battle', imagePercent);
      },
      startupImages(hub ? (hqMap ?? HUB_MAP) : mode === 'game' ? MISSION : undefined),
      (textures) => {
        if (hub) warmSoldier(textures, hqMap ? 'rifleman' : hub.hubRole());
        else if (mode === 'game' && training) warmSoldier(textures, 'rifleman');
      },
    ),
    new BackgroundPreloadScene(),
    new BattleScene(services),
    new ReplayScene(services),
    ...(gallery ? [new gallery.GalleryScene(services)] : []),
    ...(arenaScene ? [arenaScene] : []),
    ...(textLabScene ? [textLabScene] : []),
  ],
});

if (hub) {
  // Shown inside the HQ overview: the first painted frame lines up with its board, and a
  // way back out.
  const hq = hqFrame();
  if (hq) {
    const firstHubFrame = () => {
      const projection = campaignProjection();
      if (!projection) return;
      game.events.off(Phaser.Core.Events.POST_RENDER, firstHubFrame);
      game.loop.sleep();
      hq.ready(projection, () => game.loop.wake());
    };
    game.events.on(Phaser.Core.Events.POST_RENDER, firstHubFrame);
  }
  hud.quiet = true;
  addAutopilotTuning();
  // Every area has a way back to the overview.
  const back = el('button', undefined, str('hq.exit'));
  back.style.cssText =
    'position:fixed;z-index:21;top:72px;left:12px;font:bold 14px system-ui,sans-serif;color:#e7e9ec;background:#181c21;border:1px solid #59626e;border-radius:4px;padding:5px 12px;cursor:pointer;min-height:44px;touch-action:manipulation';
  back.onclick = openHub;
  uiRoot.append(back);
  // An HQ area (Mission Command by default); `&old=1` is the old walk-around HQ.
  if (!hqMap) {
    const controlsTuning = gameTuning();
    hub.startHub({
      game,
      settings,
      tuning: gameTuning(),
      // What F2 changed and the lab didn't keep goes back to the official number.
      tuneWeapons: (changes) => {
        const f2 = changedStats(effectiveTuning(settings, DEFAULT_TUNING));
        const official = Object.fromEntries(
          Object.keys(f2).map((p) => [p, readPath(DEFAULT_TUNING, p)!]),
        );
        writeWeaponStats({ ...official, ...changes });
        // In place: the controls read the same numbers as the world.
        return Object.assign(controlsTuning, gameTuning());
      },
      openLab: sceneParam === 'weapons',
      uiRoot,
      partyMenu: partyUi,
      assetsReady,
      makeInput: (scene, liveId) =>
        makeControls(scene, HUB_MAP, controlsTuning, liveId, { autoAim: false }),
      setHudVisible: (on) => hud.setVisible(on),
      missionNameKey: libraryNameKey,
    });
  } else {
    const at = params.get('at')?.split(',').map(Number);
    startArea(hqArea, hqMap, {
      game,
      settings,
      ...(at?.length === 2 && at.every(Number.isFinite) ? { start: { x: at[0]!, y: at[1]! } } : {}),
      walkTo: walkToArea,
      tuning: gameTuning(),
      uiRoot,
      partyMenu: partyUi,
      assetsReady,
      makeInput: (scene, liveId, map) =>
        makeControls(scene, map, gameTuning(), liveId, { autoAim: false }),
      setHudVisible: (on) => hud.setVisible(on),
      missionNameKey: libraryNameKey,
    });
  }
}
/**
 * The HQ ranges: walk out along a road to the next area, and a hint on the ground by
 * each spawn.
 */
let rangeRun: LiveRun | null = null;
if (rangeMap) {
  const id = params.get('mission') === HQ_MISSION_ID.range ? 'range' : 'vehicles';
  const roads = hqCrossings(id);
  let leaving = false;
  game.events.on(Phaser.Core.Events.POST_STEP, () => {
    const run = rangeRun;
    if (leaving || !run) return;
    const me = run.attempt.world.state.soldiers.find((s) => s.id === run.liveId);
    if (!me?.alive) return;
    const road = roads.find((r) => atRoadMouth(r, me));
    if (!road) return;
    leaving = true;
    walkToArea(road.area, road.board);
  });
  const hint = () => {
    const scene = game.scene.getScene('battle');
    for (const sp of rangeMap.spawnPoints) {
      scene.add
        .text(sp.position.x, sp.position.y - 70, str('hq.range.gearHint'), {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#fff3c4',
          stroke: '#1a1a12',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setAlpha(0.85)
        .setDepth(DEPTH.labels);
    }
  };
  game.events.once(Phaser.Core.Events.READY, () =>
    game.scene.getScene('battle').events.on(Phaser.Scenes.Events.CREATE, hint),
  );
}
runtimeContext(
  () => {
    const load = game.scene.getScene('preload').load;
    const gl = (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).gl;
    return {
      mission: MISSION.id,
      imagesReady,
      loopRunning: game.loop.running,
      scenes: game.scene.getScenes(true).map((s) => s.sys.settings.key),
      renderer: game.renderer.type,
      maxTextureSize: gl?.getParameter(gl.MAX_TEXTURE_SIZE),
      contextLost: gl?.isContextLost(),
      canvas: [game.canvas.width, game.canvas.height],
      queuedImages: [...load.list].map((f) => f.key),
      inflightImages: [...load.inflight].map((f) => f.key),
      decodingImages: [...load.queue].map((f) => f.key),
    };
  },
  () => {
    game.pause();
    game.loop.sleep();
    game.sound?.stopAll();
  },
);
/** What a battle adds to getting over lost graphics. `sharedTime`: others play on (co-op). */
const onGraphicsLost: { sharedTime?: boolean; save?: () => void; pause?: () => void } = {};
game.events.once(Phaser.Core.Events.READY, () => {
  let cover: HTMLElement | null = null;
  let slept = false;
  const recovery = graphicsRecovery({
    lost: () => {
      console.warn('[Army of One] graphics lost, waiting for the browser');
      onGraphicsLost.save?.();
      slept = game.loop.running && !onGraphicsLost.sharedTime;
      if (slept) game.loop.sleep();
      cover = el('div', '', str('loading.graphics'));
      cover.setAttribute('role', 'status');
      cover.style.cssText =
        'position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:#111418;color:#eee;font:18px system-ui';
      document.body.append(cover);
    },
    restored: () => {
      cover?.remove();
      onGraphicsLost.pause?.(); // the player gets their hands back first
      if (slept) game.loop.wake();
    },
    reload: () => {
      if (onGraphicsLost.sharedTime || !countGraphicsReload(() => sessionStorage, Date.now()))
        return false;
      location.reload();
      return true;
    },
    fail: () => {
      cover?.remove();
      reportFatalError(new Error('WebGL graphics context lost. The browser stopped the renderer.'));
    },
  });
  // Phaser's own events: on "restore" it has already uploaded everything again.
  game.renderer.on(Phaser.Renderer.Events.LOSE_WEBGL, () => recovery.lost());
  game.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => recovery.restored());
});

// Render resolution (`display.renderScale`): the canvas host is sized `scale` × the window
// and the canvas is stretched back up with a CSS transform; the battle camera zooms by `scale`
// so the framing doesn't change. Phaser maps the pointer through the canvas' on-screen rect, so
// input stays exact.
let renderScale = 1;
function applyRenderScale(): void {
  const s = resolveRenderScale(display.renderScale, window.innerWidth, window.innerHeight);
  const host = document.getElementById('game');
  if (!host) return;
  if (s === renderScale && host.dataset.renderScale === String(s)) return;
  renderScale = s;
  host.dataset.renderScale = String(s);
  host.style.width = `${s * 100}%`;
  host.style.height = `${s * 100}%`;
  const canvas = game.canvas as HTMLCanvasElement | undefined;
  if (canvas) {
    canvas.style.transformOrigin = '0 0';
    canvas.style.transform = s === 1 ? '' : `scale(${1 / s})`;
  }
  if (game.scale) {
    game.scale.getParentBounds();
    game.scale.refresh();
  }
}
game.events.once(Phaser.Core.Events.READY, applyRenderScale);
window.addEventListener('resize', () => {
  if (display.renderScale === 'auto') applyRenderScale();
});

if (mode !== 'game' && mode !== 'hub') {
  panel.addAction({
    label: str('settings.action.restart'),
    run: () => {
      const active = game.scene.getScenes(true)[0];
      if (active) active.scene.restart();
    },
  });
}
panel.addAction({
  label: str('settings.action.countdown'),
  run: () => services.commands.playCountdown?.(),
});

installHotkeys(window, {
  toggleDebug: () => settings.toggle(SETTING_IDS.debugOverlay),
  toggleSettings: () => panel.toggle(),
});

const aoo: Record<string, unknown> = { game, settings, mode, services, touch: touchControls };
/** Debug/e2e hook (screenshots, browser tests). Not part of any gameplay contract. */
(window as unknown as { __aoo?: unknown }).__aoo = aoo;

// ---------- The game flow ----------

export const appReady = Promise.all([
  mode === 'game' ? startGame() : assetsReady,
  arenaScene ? startArena(arenaScene) : undefined,
  textLabScene ? startTextLab(textLabScene) : undefined,
]);

async function startGame(): Promise<void> {
  hud.setVisible(false);
  const partyScope = params.get('partyBattle');
  const shared = Boolean(partyScope && partyCode());
  const pilotSettings = partyAutopilots();
  const botCount = coaching
    ? 0
    : autopilotCount(
        params.has('partyBots')
          ? Number(params.get('partyBots'))
          : shared && partyRoom().seat === 'guest'
            ? 0
            : pilotSettings.count,
        shared ? 2 : 1,
      );
  const scope = partyScope ?? 'local-autopilot';
  const localSquad =
    botCount && (!shared || partyRoom().seat === 'host')
      ? new LocalAutopilotSquad(MISSION, botCount, (index, reason) => {
          const message = str('duo.autopilotStopped', { seat: String(index), reason });
          console.warn(message);
          const error = el('div', '', message);
          error.setAttribute('role', 'alert');
          error.style.cssText =
            'position:fixed;z-index:100;top:12px;left:12px;max-width:80vw;padding:10px;background:#522;color:white';
          uiRoot.append(error);
        })
      : null;
  const tuningForMission = () =>
    rangeMap
      ? withTuning(gameTuning(), {
          ai: { enabled: false },
          cooldowns: { scale: 0 },
          vision: { enabled: false }, // no fog of war at home
        })
      : PICKED.range
        ? withTuning(gameTuning(), { cooldowns: { scale: 0 } }) // every class is ready
        : shared
          ? {
              ...baseTuning(),
              autopilot: readAutopilotTuning(),
            }
          : gameTuning();
  const resolver = makeResolver(shared);
  const party = shared
    ? new BattleParty(partyRoom(), scope, MISSION, tuningForMission(), resolver)
    : null;
  countdown.setPlacement('upper');
  // A course always starts from the start: its unlocks aren't saved.
  const store =
    scenarioMap || course || party || onRange ? new MemoryStore() : await openBestStore();

  const frame = campaignBattle || fromMap ? campaignFrame() : hqFrame();
  let campaignReady = !frame;
  let campaignTimer: ReturnType<typeof setTimeout> | undefined;
  const campaignPilot =
    !coaching &&
    (frame?.autopilot ||
      params.get('pilot') === '1' ||
      ((!frame || fromMap) && pilotSettings.primary))
      ? new CampaignAutopilot(MISSION, (detail) => {
          frame?.autopilot?.stop();
          const message = str('campaign.autopilotStopped', { mission: MISSION.id, reason: detail });
          const error = el('div', '', message);
          error.setAttribute('role', 'alert');
          error.style.cssText =
            'position:fixed;z-index:100;top:12px;left:12px;max-width:80vw;padding:10px;background:#522;color:white';
          uiRoot.append(error);
          console.warn(message);
          console.table(soldierPerformance(controller.performanceFrames()));
        })
      : null;
  function scheduleCampaignDeploy(): void {
    if (!campaignReady || !campaignPilot || campaignPilot.stopped) return;
    clearTimeout(campaignTimer);
    campaignTimer = setTimeout(() => {
      if (party && controller.flow.kind === 'respawn' && !controller.canAutopilotDeploy) {
        scheduleCampaignDeploy();
        return;
      }
      void campaignPilot
        .deploy(controller)
        .catch((error: unknown) => campaignPilot.stop(String(error)))
        .finally(() => {
          if (party && controller.flow.kind === 'respawn') scheduleCampaignDeploy();
        });
    }, readAutopilotTuning().respawnMs);
  }
  function readyCampaign(): void {
    campaignReady = true;
    scheduleCampaignDeploy();
  }
  function returnToCampaign(): void {
    clearTimeout(campaignTimer);
    if (!frame) {
      if (fromMap) openWarMapPage();
      else openCampaignMap();
      return;
    }
    const projection = campaignProjection();
    game.loop.sleep();
    game.sound.stopAll();
    controller.saveInProgressNow('hidden');
    frame.returnToMap(projection, controller.flushSaves());
  }

  const previewEditor = Boolean(scenarioMap) || MISSION.id === EDITOR_PREVIEW_ID;
  const backTo: { label: string; run(): void } | null =
    training && params.get('from') === 'sarge'
      ? { label: str('sarge.back'), run: openSargeEditor }
      : PICKED.range
        ? { label: str('hub.back'), run: openHub }
        : fromMap
          ? { label: str('warmap.back'), run: returnToCampaign }
          : fromHub && !previewEditor
            ? { label: str('hq.exit'), run: () => openHub() }
            : previewEditor
              ? { label: str('editor.backToEditor'), run: openEditor }
              : worldPlaytest
                ? {
                    label: str(campaignBattle ? 'campaign.back' : 'world.back'),
                    run: campaignBattle ? returnToCampaign : () => openWorld(worldPlaytest.seed),
                  }
                : null;

  if (backTo && (scenarioMap || onRange || (fromHub && training))) {
    // The layout has no win condition, so the exit must be available during play.
    injectStyle(
      'aoo-scenario-preview',
      `
      /* The touch input surface covers the viewport at z-index 20. */
      .aoo-hud:has(.scenario-back) { z-index: 21; }
      .aoo-hud .scenario-back { position: absolute; top: 44px; left: 50%; transform: translateX(-50%);
        pointer-events: auto; font: inherit; color: inherit; background: #181c21;
        border: 1px solid #59626e; border-radius: 4px; padding: 5px 12px; cursor: pointer;
        min-height: 44px; touch-action: manipulation; }
    `,
    );
    const button = el('button', 'scenario-back', backTo.label);
    button.onclick = backTo.run;
    hud.root.append(button);
    if (onRange) {
      hud.quiet = Boolean(rangeMap);
      // Top left, under the soldier's name, like the walk-around areas' EXIT.
      Object.assign(button.style, { top: '72px', left: '12px', transform: 'none' });
      // Back to the spawn screen: another class, another range.
      const respawnButton = el('button', 'scenario-back', str('hq.respawn'));
      Object.assign(respawnButton.style, { top: '124px', left: '12px', transform: 'none' });
      respawnButton.onclick = () => void controller.newMission({ deploy: false });
      hud.root.append(respawnButton);
      if (PICKED.range) {
        const kitButton = el('button', 'scenario-back', str('hub.btn.loadouts'));
        Object.assign(kitButton.style, { top: '176px', left: '12px', transform: 'none' });
        kitButton.onclick = () => {
          void controller.newMission({ deploy: false });
          let changed = false;
          openLoadouts(uiRoot, {
            set: readLoadouts(),
            settings,
            tuning: gameTuning(),
            onChange: (set) => {
              writeLoadouts(set);
              changed = true;
            },
            // The battle takes its classes as the page loads, and nothing here is saved.
            onClose: () => changed && window.location.reload(),
          });
        };
        hud.root.append(kitButton);
      }
    }
  } else if (backTo) panel.addAction(backTo);
  pauseUi.addAction({ ...(backTo ?? { label: str('hub.back'), run: openHub }), leaves: true });
  addAutopilotTuning();
  // The first painted camera and the campaign tiles line up before play begins.
  let openingCamera = Boolean(frame);
  const firstFrame = () => {
    const projection = campaignProjection();
    if (!projection) return;
    openingCamera = false;
    game.events.off(Phaser.Core.Events.POST_RENDER, firstFrame);
    game.loop.sleep();
    frame?.ready(projection, () => {
      wakeLoop();
      readyCampaign();
    });
  };
  if (frame) game.events.on(Phaser.Core.Events.POST_RENDER, firstFrame);
  const showWithoutBattle = () => {
    openingCamera = false;
    game.events.off(Phaser.Core.Events.POST_RENDER, firstFrame);
    frame?.ready(null, readyCampaign);
  };
  const startHiddenCampaign = () => {
    if (openingCamera && campaignPilot && document.hidden) showWithoutBattle();
  };
  document.addEventListener('visibilitychange', startHiddenCampaign);
  window.addEventListener(
    'pagehide',
    () => document.removeEventListener('visibilitychange', startHiddenCampaign),
    { once: true },
  );

  // Respawn screen + "History shifted" notice.
  let respawn: RespawnScreen | null = null;
  settings.subscribe((id) => {
    if (isRespawnSetting(id)) respawn?.setSettings(readRespawnSettings(settings));
  });
  /** Respawn in the battle scene (one continuous view) instead of the respawn screen. */
  const unifiedOn = () =>
    !!party || (settings.getBool(GAME_SETTING_IDS.inWorldRespawn) && !autopilot.active);
  /** A new go at a historical mission opens with its briefing (the campaign map shows it itself). */
  const briefed = (start: () => void) => {
    if (!briefing || fromMap || party || autopilot.active || campaignPilot || params.has('stress'))
      start();
    else new BriefingScreen(uiRoot, briefing, MISSION, { onDeploy: start });
  };
  const ui: GameUi = {
    showTitle: (shown) => {
      const p = { ...shown, onNew: () => briefed(shown.onNew) };
      // A campaign battle goes straight in (or carries on where you left it).
      // So does a skirmish picked in the HQ.
      if (campaignBattle || fromHub || coaching || scenarioMap || campaignPilot) {
        // Basic training from the start (the HQ's "again", or nothing saved yet).
        // Only a reload in the middle of it carries on; loading it any other way starts over.
        let midway = false;
        if (training) {
          try {
            midway = window.sessionStorage.getItem(BT_ACTIVE_KEY) === '1';
            window.sessionStorage.setItem(BT_ACTIVE_KEY, '1');
          } catch {
            // no storage: always from the start
          }
        }
        const restart = params.get('new') === '1' || !p.canContinue || (!!training && !midway);
        if (training && restart) {
          training.reset();
          if (trainingStation) training.startAt(trainingStation.had, trainingStation.roles);
          const u = new URL(window.location.href);
          u.searchParams.delete('new');
          window.history.replaceState(null, '', u.toString());
          p.onNew();
          return;
        }
        if (p.canContinue) p.onContinue();
        else p.onNew();
        return;
      }
      void refreshLibrary();
      title.show({
        ...p,
        missionNameKey: MISSION.nameKey,
        missions: [
          ...MISSIONS.map((m) => ({ id: m.id, nameKey: m.nameKey })),
          // A generated mission or the editor's playtest shows in the picker too.
          ...(MISSIONS.includes(MISSION) ? [] : [{ id: MISSION.id, nameKey: MISSION.nameKey }]),
        ],
        currentMissionId: MISSION.id,
        onPickMission: pickMission,
        onOpenEditor: openEditor,
        onOpenDev: () => openScene('arena'),
        onOpenTextLab: () => openScene('textlab'),
        onOpenWorld: () => openWorld(),
        onRandomMission: () => pickMission(genMissionId(Math.floor(Math.random() * 1e9))),
        campaign: {
          inProgress: readCampaign() !== null,
          onOpen: openCampaignMap,
          onNew: () => {
            createCampaign();
            openCampaignMap();
          },
        },
        freshLabelKey: settings.getBool(GAME_SETTING_IDS.skipEmptyRespawn)
          ? 'title.deploy'
          : 'title.new',
      });
    },
    showRespawn: (props, onDeploy, n): RespawnHandle => {
      respawn?.destroy();
      // Pick the spawn on the battlefield itself: the battle scene plays the tape.
      // Basic training keeps the respawn screen its coach points at.
      if (unifiedOn() && props.tape) {
        quickHint.set(null);
        notice.show(n === 'historyShifted' ? str('notice.historyShifted') : null);
        return showInWorldRespawn(props, onDeploy);
      }
      const screen = RespawnScreen.mount(uiRoot, props, {
        onDeploy,
        settings: readRespawnSettings(settings),
        ...(backTo ? { back: backTo } : {}),
      });
      respawn = screen;
      showWithoutBattle();
      // Basic training: the coach points at what to do on this screen.
      const hint = coaching?.respawnHint(props.options) ?? null;
      if (hint) coach.show(coachSteps(hint));
      // DEPLOY already is the quick redeploy here (it opens on that choice), so
      // the separate hint stays hidden while the screen is up.
      quickHint.set(null);
      notice.show(n === 'historyShifted' ? str('notice.historyShifted') : null);
      return {
        update: (u) => screen.update(u),
        destroy: () => {
          screen.destroy();
          if (respawn === screen) respawn = null;
          notice.show(null);
          if (hint) {
            coach.hide();
            coaching?.followed(hint);
          }
        },
      };
    },
    showComplete: (stats, onPlayAgain, extra) => {
      if (campaignPilot) console.table(soldierPerformance(controller.performanceFrames()));
      stopBattleScene();
      if (training) {
        // Graduated: from now on the front door is the HQ.
        try {
          window.localStorage.setItem(BT_DONE_KEY, '1');
        } catch {
          // just this visit
        }
        if (!extra) complete.show(stats, openHub);
        else showResults(extra, openHub, { title: str('bt.graduated'), playLabel: str('bt.toHq') });
        return;
      }
      if (campaignBattle) {
        // Won a campaign level: it's taken; the results lead back to the map.
        const service = extra && !campaignReplay ? takeCampaignLevel(extra) : null;
        if (!extra) {
          complete.show(stats, returnToCampaign);
          showWithoutBattle();
        } else {
          showResults(extra, returnToCampaign, {
            title: str(campaignReplay ? 'campaign.replayWon' : 'campaign.levelWon'),
            ...(campaignReplay ? { onRepeat: onPlayAgain } : {}),
            playLabel: str('campaign.backToMap'),
            autopilot: !!campaignPilot && !campaignPilot.stopped,
          });
          // The autopilot clicks the results away: nothing may be in front of them.
          if (service && !(campaignPilot && !campaignPilot.stopped))
            promotions.show(service, extra.tuning);
        }
        if (
          campaignPilot &&
          !campaignPilot.stopped &&
          readCampaign()?.active?.missionId === MISSION.id
        ) {
          campaignPilot.stop(str('campaign.autopilotWinSaveFailed'));
        } else if (campaignPilot && !campaignPilot.stopped) {
          clearTimeout(campaignTimer);
          campaignTimer = setTimeout(
            extra ? () => results.clickPrimary() : returnToCampaign,
            readAutopilotTuning().resultsMs,
          );
        }
        return;
      }
      let service: ServiceRow[] | null = null;
      if (fromMap) {
        const after =
          extra && roster
            ? afterBattle(roster, extra.mission, extra.tape.all(), extra.tuning.veterans)
            : null;
        winWw2Mission(MISSION.id, undefined, after?.roster);
        service = after?.rows ?? null;
        roster = null;
      }
      if (!extra) {
        complete.show(stats, onPlayAgain);
        return;
      }
      if (party) showResults(extra, openHub, { playLabel: str('hub.back') });
      else if (MISSION.id === BOOT_CAMP_ID)
        // Graduated: on to the HQ, or once more from the start.
        showResults(extra, openHub, {
          title: str('bt.graduated'),
          playLabel: str('bt.toHq'),
          onRepeat: onPlayAgain,
        });
      else if (fromMap)
        showResults(extra, returnToCampaign, {
          playLabel: str('warmap.back'),
          onRepeat: onPlayAgain,
        });
      else showResults(extra, onPlayAgain);
      if (service) promotions.show(service, extra.tuning);
    },
    hideScreens: () => {
      if (!unifiedOn()) stopBattleScene();
      title.hide();
      complete.hide();
      stopReplay();
    },
    // The HUD already shows "Mission complete" over the field; the caption is for KIA.
    showCaption: (kind) => {
      // In the continuous view "KIA" lingers a moment over the slow motion.
      if (kind === null && unifiedOn()) {
        clearer(setTimeout(() => caption.show(null), 900));
        return;
      }
      caption.show(kind === 'kia' ? 'kia' : null);
    },
    showBusy: (on) => busy.set(on),
    showQuickRedeploy: (option) => {
      const on =
        option &&
        !respawn &&
        settings.getBool(GAME_SETTING_IDS.quickRedeploy) &&
        !autopilot.active &&
        // Basic training: back in through the respawn screen, where the coach points.
        !coaching &&
        // No big redeploy button: R / Space select the last spawn on the timeline.
        !unifiedOn();
      quickHint.set(on ? quickHintText(option, scheme().touch) : null);
    },
  };

  const autopilot = new Autopilot(
    {
      waitResolve: params.get('autowait') === '1',
      fast: params.get('fast') === '1',
      continueMission: params.get('continue') === '1',
      delayMs: Number(params.get('autodelay') ?? 400),
    },
    (m) => console.warn(m),
  );

  const clock = {
    after: (ms: number, fn: () => void) => clearer(setTimeout(fn, ms)),
    nowMs: () => performance.now(),
  };
  const headless = new HeadlessBattleHost(clock, (run) => autopilot.inputFor(run));
  // While no battle is on screen (title, respawn screen) Phaser's loop sleeps: no empty
  // frames drawn behind the DOM screens.
  let pendingRun: LiveRun | null = null;
  const { wake: wakeLoop, sleepSoon: sleepLoopSoon } = createIdleLoop(
    game.loop,
    () => imagesReady,
    () => !!pendingRun || game.scene.isActive('battle') || game.scene.isActive('replay'),
  );
  // Asleep on the title screen too, once the assets are in.
  void assetsReady
    .then(() => {
      if (!pendingRun && !game.scene.isActive('battle')) sleepLoopSoon();
    })
    .catch(reportFatalError);
  // Results screen over the after-action replay.
  const stopReplay = () => {
    results.hide();
    if (game.scene.isActive('replay') || game.scene.isPaused('replay')) game.scene.stop('replay');
    sleepLoopSoon();
  };
  const showResults = (
    r: CompleteResults,
    onPlayAgain: () => void,
    labels: { title?: string; playLabel?: string; autopilot?: boolean; onRepeat?(): void } = {},
  ) => {
    const m = r.mission;
    const endTick = (m.completed?.tick ?? 0) + 2 * 60;
    const stats = resultStats(m, r.rescues, m.completed?.tick ?? 0);
    const key = `aoo:bests:${m.missionId}`;
    let prev = parseBests(null);
    try {
      prev = parseBests(window.localStorage.getItem(key));
    } catch {
      // No storage (private mode): bests just don't persist.
    }
    const upd = updateBests(prev, stats);
    try {
      window.localStorage.setItem(key, JSON.stringify(upd.bests));
    } catch {
      // ignore
    }
    // The replay plays the tape: exactly what happened, the win included.
    const player = new TapePlayer(r.tape, r.map, r.tuning, {
      endTick,
      ...(m.completed ? { winnerId: m.completed.bySoldierId } : {}),
    });
    let controls: ReplayControls | null = null;
    // Keep this win in the replay library and offer it as a link.
    const shared: SharedRun = { missionId: m.missionId, state: m, tuning: currentOverrides() };
    const packedP = packRun(shared).catch(() => null);
    void packedP.then((packed) => {
      if (!packed) return;
      addToLibrary(safeLocalStorage(), {
        id: `${m.missionId}@${Date.now()}`,
        missionId: m.missionId,
        savedAt: Date.now(),
        soldiers: m.soldiers.length,
        battleTicks: m.completed?.tick ?? 0,
        packed,
      });
    });
    results.show(
      {
        stats,
        radar: settings.getBool(GAME_SETTING_IDS.resultsRadar) ? radarAxes(stats, m) : null,
        bests: upd.bests,
        improved: upd.improved,
        marks: scrubMarks(m),
      },
      {
        ...labels,
        ...(labels.onRepeat
          ? {
              onRepeat: () => {
                stopReplay();
                labels.onRepeat?.();
              },
            }
          : {}),
        // Share links are hidden until there's a backend.
        ...(SHARE_LINKS
          ? {
              onShare: () =>
                void packedP.then((packed) => {
                  if (packed) void shareLink(packed);
                }),
            }
          : {}),
        onWatchAgain: () => controls?.restart(),
        onPlayAgain: () => {
          if (onPlayAgain === returnToCampaign && frame) {
            controls?.setPlaying(false);
            returnToCampaign();
          } else {
            stopReplay();
            onPlayAgain();
          }
        },
      },
    );
    playReplay(r.map, player, (c) => (controls = c), m.soldiers);
  };

  /** Starts the replay scene for `player` under the results card. */
  const playReplay = (
    map: MapDef,
    player: ReplaySource,
    onControls: (c: ReplayControls) => void,
    soldiers?: readonly SoldierRecord[],
  ) => {
    void assetsReady
      .then(() => loadMapArt(game.textures, map))
      .then(() => {
        if (!results.visible) return;
        wakeLoop();
        game.scene.start('replay', {
          player,
          ...(soldiers ? { soldiers } : {}),
          objectives: (map.objectives ?? []).map((o) => ({ x: o.position.x, y: o.position.y })),
          insets: () => results.insets(),
          onReady: (c: ReplayControls) => {
            onControls(c);
            c.setSkipQuiet(settings.getBool(GAME_SETTING_IDS.replaySkipQuiet));
            results.attach(c);
          },
        });
      })
      .catch(reportFatalError);
  };

  // ---------- One continuous view: respawn mode in the battle scene ----------

  const battleScene = () => game.scene.getScene('battle') as BattleScene;

  /** The respawn overlay while it's up (R / Space go to it). */
  let inWorld: InWorldRespawn | null = null;

  /** A session with no run: the scene opens straight into respawn mode (a fresh mission). */
  const viewerSession = (tuning: Tuning) => ({
    partyMenu: true,
    world: createWorld(MISSION, tuning),
    liveId: '',
    makeInput: () => ({
      read: () => IDLE_INPUT,
      pointerWorld: () => null,
      destroy: () => {},
    }),
    // Basic training's Sarge is there from the first screen (he says what to do).
    ...sergeant(),
  });

  const respawnLook = (on: boolean) => {
    const c = game.canvas;
    c.style.transition = 'filter .5s ease';
    // The fog already darkens the field: lift it here, so known ground stays readable.
    const fog = settings.getBool(SETTING_IDS.fogOfWar) && controller.tuning.vision.enabled;
    const look = fog ? FOG_LOOK.pickingFilter : 'saturate(.45) brightness(.92)';
    c.style.filter = on ? look : '';
  };

  const showInWorldRespawn = (
    props: RespawnProps,
    onDeploy: (o: SpawnOption) => void,
  ): RespawnHandle => {
    const tape = props.tape!;
    const tuning = props.tuning!;
    let controls: TimeControls | null = null;
    let live = true;
    let stopPulse: (() => void) | null = null;
    const overlay = new InWorldRespawn(uiRoot, props, {
      ...(party
        ? {
            party: () => ({
              tick: party.teammateTick,
              sent: party.sent().length,
              status: !party.ready
                ? str('duo.waitInMission')
                : party.waiting
                  ? str('duo.waitSpawn')
                  : null,
            }),
          }
        : {}),
      // Deploying glides back into the lead-in, then the run takes over in the same scene.
      onDeploy: (o) => {
        const c = controls;
        if (party || !c) return onDeploy(o);
        c.setRate(0);
        const from = Math.max(c.start, leadInStart(controller.arrivalFor(o), spawnRules(tuning)));
        void c.travelTo(from).then(() => {
          if (live) onDeploy(o);
        });
      },
      ...(backTo ? { back: backTo } : {}),
    });
    inWorld = overlay;
    const enter = () => {
      if (!live) return;
      const scene = battleScene();
      const died = props.reachedTick;
      const end = tape.end ?? 0;
      controls = scene.enterRespawn({
        tape,
        start: died ?? 0,
        // After a death, time slows right down and plays on to what has been resolved.
        rate: died !== null ? 0.25 : 0,
        frontier: () => tape.end ?? end,
        snapCamera: openingCamera && died === null,
        rides: () => ridesThatStay(MISSION, controller.mission.soldiers),
      });
      // A fresh mission opens on the suggested spawn's card: the winning move is one tap away.
      overlay.attach(controls, died === null);
      respawnLook(true);
      touchControls.setVisible(false);
      hud.setVisible(false);
      startRespawnMinimap(controls);
      // Basic training: Sarge walks to where to deploy and says what to do (the dimming
      // coach is kept in code, off).
      training?.enterRespawn(hint, died !== null, performance.now());
      course?.enterRespawn(hint);
      if (hint && BT_COACH_IN_WORLD) coach.show(inWorldCoachSteps(hint, props));
      // A pulsing outline on the control to use next (the class to pick, the spawn, DEPLOY).
      if (hint && !BT_COACH_IN_WORLD) stopPulse = pulseHint(hint, props);
    };
    let hint = coaching?.respawnHint(props.options) ?? null;
    void assetsReady
      .then(() => {
        if (!live) return;
        wakeLoop();
        if (game.scene.isActive('battle')) {
          enter();
          return;
        }
        const scene = battleScene();
        scene.events.once(Phaser.Scenes.Events.CREATE, enter);
        game.scene.start('battle', { session: viewerSession(tuning) });
        showLoading(null, 'battle');
      })
      .catch(reportFatalError);
    return {
      update: (u) => {
        overlay.update(u);
        // A flag's marker shows up, or someone turns out to have been saved: point there instead.
        const next = u.options && course ? course.respawnHint(u.options) : null;
        if (next && JSON.stringify(next) !== JSON.stringify(hint)) {
          hint = next;
          if (controls) {
            stopPulse?.();
            stopPulse = pulseHint(next, props);
          }
        }
        if (party && controls && u.soldiers) startRespawnMinimap(controls);
      },
      destroy: () => {
        live = false;
        stopPulse?.();
        overlay.destroy();
        if (inWorld === overlay) inWorld = null;
        notice.show(null);
        respawnLook(false);
        coaching?.leaveRespawn();
        if (hint) {
          if (BT_COACH_IN_WORLD) coach.hide();
          coaching?.followed(hint);
        }
      },
    };
  };

  /** What the recordings say echoes do next; read again when a life is added. */
  let forecastOf: { soldiers: unknown; lanes: unknown; value: Forecast } | null = null;
  const forecast = (): Forecast => {
    const { soldiers, lanes } = controller.mission;
    if (forecastOf?.soldiers !== soldiers || forecastOf.lanes !== lanes) {
      forecastOf = { soldiers, lanes, value: new Forecast(soldiers, lanes) };
    }
    return forecastOf.value;
  };

  function startRespawnMinimap(c: TimeControls): void {
    const m = controller.mission;
    const grid = new RevealGrid(MISSION, revealOptions(controller.tuning));
    grid.update(m.soldiers, m.lanes);
    minimap.start({
      map: MISSION,
      grid,
      known: () => {
        const state = controller.mission;
        return knownThings(MISSION, grid, state.soldiers, state.lanes, state.captureTruth ?? []);
      },
      view: () => c.currentView,
      forecast,
      liveId: '',
      inSight: (id) => battleScene().enemyInSight(id),
      camera: () => c.viewport(),
      onLook: (x, y) => c.focus(x, y),
      enemySight: {
        range: controller.tuning.reveal.enemySight,
        fadeTicks: secondsToTicks(controller.tuning.reveal.enemyFadeSeconds),
      },
      // Bigger on wide screens; a phone keeps the usual corner map.
      big: window.innerWidth > 760,
    });
  }

  /** Stops the battle scene outright (results, title: leaving the battlefield). */
  const stopBattleScene = () => {
    if (game.scene.isActive('battle') || game.scene.isPaused('battle')) game.scene.stop('battle');
    respawnLook(false);
  };

  // ---------- Shareable replays and the replay library ----------

  const currentOverrides = () => ({
    ...mergeDeep(tuningOverrides(settings, DEFAULT_TUNING), nested(readWeaponStats())),
    autopilot: readAutopilotTuning(),
  });

  const shareLink = async (packed: string) => {
    const res = await offerLink(shareUrl(packed), str('title.name'));
    notice.show(
      str(
        res === 'copied' ? 'replay.copied' : res === 'shared' ? 'replay.shared' : 'replay.failed',
      ),
      2500,
    );
  };

  const backToMenu = () => {
    stopReplay();
    const url = new URL(window.location.href);
    url.hash = '';
    window.location.assign(url.toString());
  };

  /** Plays a run as a viewer: watch it; continue from it (in progress) or play the mission. */
  const openViewer = (run: SharedRun) => {
    const map = findOrGenerate(run.missionId);
    if (!map) {
      notice.show(str('replay.broken'));
      return;
    }
    const m = run.state;
    const done = !!m.completed;
    const endTick = done
      ? m.completed!.tick + 2 * 60
      : m.soldiers.reduce((t, s) => Math.max(t, recordedTo(s)), 0);
    const tuning = withTuning(DEFAULT_TUNING, run.tuning);
    const player = new ReplayPlayer(map, tuning, {
      version: REPLAY_VERSION,
      missionId: m.missionId,
      soldiers: m.soldiers,
      endTick,
      ...(m.completed ? { winnerId: m.completed.bySoldierId } : {}),
    });
    const stats = resultStats(m, 0, done ? m.completed!.tick : endTick);
    let controls: ReplayControls | null = null;
    title.hide();
    results.show(
      {
        stats,
        radar: done && settings.getBool(GAME_SETTING_IDS.resultsRadar) ? radarAxes(stats, m) : null,
        bests: parseBests(null),
        improved: [],
        marks: scrubMarks(m),
      },
      {
        title: str(done ? 'replay.title' : 'replay.titleProgress'),
        playLabel: str(done ? 'replay.playMission' : 'replay.continue'),
        onWatchAgain: () => controls?.restart(),
        ...(SHARE_LINKS ? { onShare: () => void packRun(run).then(shareLink) } : {}),
        onMenu: backToMenu,
        onPlayAgain: () => void (done ? pickMission(run.missionId) : continueFrom(run)),
      },
    );
    playReplay(map, player, (c) => (controls = c), m.soldiers);
  };

  /** Adopts a shared in-progress run as this browser's save for its mission, then plays it. */
  const continueFrom = async (run: SharedRun) => {
    const existing = await loadMission(store, run.missionId);
    if (
      existing.ok &&
      existing.state.soldiers.length > 0 &&
      !window.confirm(str('replay.replaceSave'))
    ) {
      return;
    }
    await clearMission(store, run.missionId);
    await new MissionSaver(store, run.missionId).save(run.state);
    pickMission(run.missionId);
  };

  /** The title screen's list: finished runs from the library, missions in progress. */
  const refreshLibrary = async () => {
    const items: TitleLibraryItem[] = [];
    for (const mission of MISSIONS) {
      const res = await loadMission(store, mission.id);
      if (!res.ok || res.state.soldiers.length === 0 || res.state.completed) continue;
      const state = res.state;
      const run = (): SharedRun => ({ missionId: mission.id, state, tuning: currentOverrides() });
      items.push({
        label: str('library.progress', {
          mission: strDynamic(mission.nameKey),
          soldiers: state.soldiers.length,
        }),
        actions: [
          { label: str('library.watch'), run: () => openViewer(run()) },
          ...(SHARE_LINKS
            ? [{ label: str('library.share'), run: () => void packRun(run()).then(shareLink) }]
            : []),
          {
            label: str('library.continue'),
            primary: true,
            run: () =>
              mission.id === MISSION.id
                ? void controller.continueMission()
                : pickMission(mission.id),
          },
        ],
      });
    }
    for (const e of readLibrary(safeLocalStorage())) {
      // The name only: generating a world level's map here took seconds.
      const nameKey = libraryNameKey(e.missionId);
      if (!nameKey) continue;
      items.push({
        label: str('library.won', {
          mission: strDynamic(nameKey),
          soldiers: e.soldiers,
          time: formatBattleTime(e.battleTicks),
        }),
        actions: [
          {
            label: str('library.watch'),
            primary: true,
            run: () =>
              void unpackRun(e.packed)
                .then(openViewer)
                .catch(() => notice.show(str('replay.broken'))),
          },
          ...(SHARE_LINKS
            ? [{ label: str('library.share'), run: () => void shareLink(e.packed) }]
            : []),
        ],
      });
    }
    title.setLibrary(items);
  };

  const startScene = (run: LiveRun) => {
    runtimePhase(`starting battle: ${run.attempt.world.map.id}`);
    wakeLoop();
    hud.setVisible(true);
    minimap.stop();
    const tape = run.deployment ? null : controller.tape;
    const liveFrom = Math.min(run.attempt.tapeFromTick, (tape?.end ?? -1) + 1);
    const session = {
      world: run.attempt.world,
      liveId: run.liveId,
      driver: run,
      groundHistory: {
        liveFrom,
        events: [
          ...(tape?.groundEvents.filter((event) => event.tick < liveFrom) ?? []),
          ...run.attempt.preparedGroundEvents.filter((event) => event.tick >= liveFrom),
        ],
      },
      forecast,
      ...(tape ? { seenBefore: () => tapeMoments(tape) } : {}),
      sharedClock: shared,
      partyClock: !!party || !!localSquad,
      backgroundPlay: !!campaignPilot || !!party || !!localSquad,
      partyMenu: true,
      makeInput: (scene: Phaser.Scene) =>
        autopilot.inputFor(run) ??
        makeControls(scene, run.attempt.world.map, run.attempt.world.tuning, run.liveId),
      // Basic training's drill sergeant and signs.
      ...sergeant(),
    };
    rangeRun = run;
    // Already on the battlefield (respawn mode): the run carries on in the same scene.
    const scene = battleScene();
    if (game.scene.isActive('battle') && scene.inRespawn) scene.adopt(session);
    else game.scene.start('battle', { session });
    showLoading(null, 'battle');
  };
  const phaserHost: BattleHost = {
    start: (run: LiveRun) => {
      pendingRun = run;
      warmSoldier(game.textures, run.previewRoleId);
      // Cancel an idle timer and wake now, before waiting for image loading to complete.
      wakeLoop();
      waitingForImages = !imagesReady;
      if (waitingForImages) showLoading(imageMessage, 'battle', imagePercent);
      void assetsReady
        .then(() => {
          if (pendingRun !== run) return;
          waitingForImages = false;
          pendingRun = null;
          startScene(run);
          startMinimap(run);
        })
        .catch(reportFatalError);
    },
    stop: () => {
      pendingRun = null;
      waitingForImages = false;
      showLoading(null, 'battle');
      // In the continuous view the battlefield stays up (frozen on the death) and the
      // respawn view takes it over; leaving it (results, title) stops it.
      if (!unifiedOn()) stopBattleScene();
      touchControls.setVisible(false);
      hud.setVisible(false);
      countdown.update(null);
      leadInHint.set(false);
      sleepLoopSoon();
      minimap.stop();
    },
  };

  /** The minimap starts from the current truth's reveal; the live soldier adds to it. */
  function startMinimap(run: LiveRun): void {
    const m = controller.mission;
    const grid = new RevealGrid(MISSION, revealOptions(controller.tuning));
    grid.update(m.soldiers, m.lanes);
    const soldiers = m.soldiers;
    const lanes = m.lanes;
    const captures = m.captureTruth ?? [];
    minimap.start({
      map: MISSION,
      grid,
      known: () => knownThings(MISSION, grid, soldiers, lanes, captures),
      view: () => run.view(),
      forecast,
      liveId: run.liveId,
      inSight: (id) => battleScene().enemyInSight(id),
      enemySight: {
        range: controller.tuning.reveal.enemySight,
        fadeTicks: secondsToTicks(controller.tuning.reveal.enemyFadeSeconds),
      },
      camera: () => {
        const scene = game.scene.getScene('battle');
        const cam = scene?.cameras?.main;
        return cam ? cam.worldView : null;
      },
    });
  }
  // Fast autoplay plays its lives headless; everything else is drawn.
  let partyTimer: number | undefined;
  const battle: BattleHost = {
    start(run) {
      if (campaignPilot && !campaignPilot.stopped) campaignPilot.attach(run);
      (autopilot.playHeadless ? headless : phaserHost).start(run);
      if (!party && !campaignPilot && !localSquad) return;
      window.clearInterval(partyTimer);
      let last = performance.now();
      const stepMs = 1000 / TICKS_PER_SECOND;
      partyTimer = window.setInterval(() => {
        const now = performance.now();
        if (!document.hidden || run.ended || battleScene().manuallyPaused) {
          last = now;
          return;
        }
        const ticks = Math.min(TICKS_PER_SECOND, Math.floor((now - last) / stepMs));
        if (!ticks) return;
        last += ticks * stepMs;
        const idle = { ...IDLE_INPUT, aim: run.attempt.liveSoldier()?.facing ?? 0 };
        for (let i = 0; i < ticks && !run.ended; i++) run.step(idle);
      }, 50);
    },
    stop: () => {
      window.clearInterval(partyTimer);
      headless.stop();
      phaserHost.stop();
    },
  };

  let diedAt = -Infinity;
  const controller = new GameController({
    map: MISSION,
    tuning: tuningForMission,
    store,
    ui,
    battle,
    clock,
    resolver,
    ...(party ? { party } : {}),
    veterans: (): RoleId[] => veteranRoles(roster, controller.tuning),
    ...(localSquad
      ? { localCompanions: (game, live, deployment) => localSquad.plan(game, live, deployment) }
      : {}),
    options: {
      resolvePace: (span) => resolvePace(settings, span),
      resumeOnReload: settings.getBool(GAME_SETTING_IDS.resumeOnReload),
      // No freeze on the death: time slows straight into the respawn view.
      deathBeatSeconds: () => (unifiedOn() ? 0.05 : null),
      // Autoplay deploys its own first life from the respawn screen.
      skipEmptyRespawn: () =>
        !party &&
        !onRange &&
        (Boolean(scenarioMap) ||
          Boolean(course) ||
          (settings.getBool(GAME_SETTING_IDS.skipEmptyRespawn) &&
            !autopilot.active &&
            !campaignPilot &&
            !training)),
      spinnerThresholdMs: () => settings.getNumber(GAME_SETTING_IDS.spinnerThresholdMs),
    },
    onEvent: (e) => {
      if (e.type === 'newMission') course?.restart();
      if (e.type === 'flow' && e.state.kind === 'deathBeat') {
        diedAt = performance.now();
        // On the range nobody replays: falling starts over at the spawn screen.
        if (onRange) setTimeout(() => void controller.newMission({ deploy: false }), 700);
      }
      autopilot.onEvent(e);
      if (campaignPilot && e.type === 'attemptEnded' && e.observation.live) {
        const life = e.observation.live;
        const frames = controller.tape.all().filter((frame) => frame.tick >= life.controlFromTick);
        const row = soldierPerformance(frames, life.soldierId)[0];
        if (row)
          console.info('[autopilot] deployment', {
            attempt: e.observation.attempt,
            mode: life.mode,
            reason: e.observation.endReason,
            ...row,
            distanceMetres: row.distance / meters(1),
            accuracy: row.resolvedShots ? row.hits / row.resolvedShots : null,
          });
      }
      if (e.type === 'resolveFailed') {
        campaignPilot?.stop(str('campaign.autopilotResolveFailed', { message: e.message }));
      }
      if (
        e.type === 'respawnShown' ||
        (e.type === 'resolveProgress' && e.done && controller.flow.kind === 'respawn')
      ) {
        scheduleCampaignDeploy();
      }
      refreshDev();
    },
    log: (m) => console.warn(`[game] ${m}`),
  });
  // Sarge's class comes up already picked, on the card and for a quick redeploy.
  if (course) course.onSuggest = (role) => (controller.roleId = role);
  autopilot.attach(controller);
  // Not while paused, nor on a screen that waits for the player: a phone left there may sleep.
  keepScreenOn(() => {
    const at = controller.flow.kind;
    if (pauseUi.paused || at === 'title' || at === 'complete') return false;
    return at !== 'respawn' || (!!campaignPilot && !campaignPilot.stopped);
  });
  // X / the pause card's Step out: leave the live soldier alive.
  services.commands.stepOut = () => controller.stepOut();
  pauseUi.onDetails = () =>
    showSoldierPerformance(uiRoot, soldierPerformance(controller.performanceFrames()));
  // Tapping the quick-redeploy hint redeploys (the touch death beat's big button).
  quickHint.onTap = () => {
    if (!quickHint.visible) return;
    if (performance.now() - diedAt < settings.getNumber(GAME_SETTING_IDS.quickRedeployGuardMs)) {
      return;
    }
    void controller.quickRedeploy();
  };

  // Quick redeploy: R / Space on the death beat or the respawn screen. Capture phase, so a
  // focused button doesn't take the Space first. Held keys (auto-fire on Space) repeat and are
  // ignored, and so is a press right after the death (`flow.quickRedeployGuardMs`).

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'KeyR' && e.code !== 'Space') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      // In the respawn view: select the last spawn (again: deploy there).
      if (inWorld) {
        e.preventDefault();
        e.stopPropagation();
        inWorld.quickSelect();
        return;
      }
      if (!quickHint.visible) return;
      e.preventDefault();
      const guard = settings.getNumber(GAME_SETTING_IDS.quickRedeployGuardMs);
      if (performance.now() - diedAt < guard) return;
      e.stopPropagation();
      void controller.quickRedeploy();
    },
    true,
  );

  // Autosave: the battle-time interval is handled by the controller; these cover
  // the page going away (tab switch, mobile pull-to-refresh, close).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') controller.saveInProgressNow('hidden');
  });
  window.addEventListener('pagehide', () => controller.saveInProgressNow('hidden'));
  onGraphicsLost.sharedTime = !!party;
  onGraphicsLost.save = () => controller.saveInProgressNow('hidden');
  onGraphicsLost.pause = () => {
    const piloted = autopilot.active || (campaignPilot && !campaignPilot.stopped);
    if (!piloted && controller.flow.kind === 'live') pauseUi.onPause?.();
  };

  // Dev tools.
  const tlPanel = DEV ? new TimelineJsonPanel(uiRoot, params.get('debugTimeline') === '1') : null;
  const resetMission = () => {
    autopilot.stop();
    void controller.newMission();
  };
  const devBar = DEV
    ? new DevBar(uiRoot, {
        reset: resetMission,
        kill: () => controller.devKill(),
        toggleTimeline: () => {
          tlPanel?.toggle();
          refreshDev();
        },
      })
    : null;
  function refreshDev(): void {
    devBar?.setSpeed(display.timeScale);
    devBar?.setAutoplay(autopilot.active ? autopilot.left : null);
    tlPanel?.update({
      flow: controller.flow.kind,
      attempts: controller.mission.attemptCount,
      resolvedUntil: controller.resolvedUntil,
      snapshots: controller.snapshots.size,
      lanes: controller.mission.lanes,
      lastObservation: controller.lastObservation,
    });
  }
  autopilot.onChange = refreshDev;
  settings.subscribe((id) => {
    if (id === SETTING_IDS.timeScale) refreshDev();
  });
  if (DEV) {
    panel.addAction({ label: str('dev.reset'), run: resetMission });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || isTyping(e.target)) return;
      if (e.code === 'KeyK') controller.devKill();
      else if (e.key === '[' || e.key === ']') {
        const next = cycleSpeed(display.timeScale, e.key === '[' ? -1 : 1, SPEED_CHOICES);
        settings.set(SETTING_IDS.timeScale, next);
      }
    });
  }
  refreshDev();

  Object.assign(aoo, {
    controller,
    autopilot,
    lives: AUTO_LIVES.map((l) => `${l.name}: ${l.about}`),
    autoplay: (spec: string) => {
      const { lives, unknown } = parseAutoplay(spec);
      if (unknown.length) console.warn(`autoplay: unknown lives ${unknown.join(', ')}`);
      autopilot.play(lives);
    },
    kill: () => controller.devKill(),
    /**
     * Re-simulates the mission from 0:00 and compares it with the tape (what actually
     * played): the first tick they disagree and what differs, or null. Run it after a replay
     * looked wrong.
     */
    checkDrift: () =>
      firstStrictDrift(controller.tape, MISSION, controller.tuning, controller.mission.soldiers),
  });

  if (party) {
    let revision = 0;
    await controller.newMission({ deploy: false });
    party.attach({
      deploy: (plan) => void controller.deployWithParty(plan).catch(reportFatalError),
      history(state, frames) {
        revision = state.attemptCount;
        controller.applyPartyHistory(state, frames);
        // Assemble the view locally from the host's recordings and truth.
        if (!frames && state.soldiers.length) {
          void rebuildPartyHistory(resolver, MISSION, tuningForMission(), state)
            .then((next) => {
              if (revision === state.attemptCount) controller.applyPartyHistory(state, next.frames);
            })
            .catch(reportFatalError);
        }
      },
    });
    startHiddenCampaign();
    scheduleCampaignDeploy();
    window.addEventListener('pagehide', () => party.dispose(), { once: true });
    return;
  }

  const spec = params.get('autoplay');
  if (spec) {
    const { lives, unknown } = parseAutoplay(spec);
    if (unknown.length) console.warn(`autoplay: unknown lives ${unknown.join(', ')}`);
    autopilot.play(lives);
  }
  // Stress mode: `?stress=100` generates bot lives, then opens the respawn screen.
  const stress = Math.floor(Number(params.get('stress') ?? 0));
  if (stress > 0) {
    busy.set(true, str('busy.stress', { done: 0, total: stress }));
    const { generateStressMission } = await loadModule(() => import('./stress'));
    const gen = await generateStressMission(
      MISSION,
      gameTuning(),
      stress,
      Number(params.get('stressSeed') ?? 1),
      (done, total) => busy.set(true, str('busy.stress', { done, total })),
    );
    busy.set(false);
    console.warn(`[stress] ${stress} bot lives in ${(gen.ms / 1000).toFixed(1)} s`);
    Object.assign(aoo, { stressMs: gen.ms });
    await controller.adoptMission(gen.state, gen.snapshots);
    return;
  }
  // A new go picked in the HQ drops the old one first (only once: a reload carries on).
  if ((fromHub || campaignBattle) && !training && params.get('new') === '1') {
    await clearMission(store, MISSION.id);
    const u = new URL(window.location.href);
    u.searchParams.delete('new');
    window.history.replaceState(null, '', u.toString());
  }
  await controller.boot();
  startHiddenCampaign();
  // Opened from a shared link: watch it over the title screen.
  const packed = packedFromHash(window.location.hash);
  if (packed) {
    try {
      openViewer(await unpackRun(packed));
    } catch {
      notice.show(str('replay.broken'));
    }
  }
}

/** As role ids, best first. */
function veteranRoles(r: Roster | null, tuning: Tuning): RoleId[] {
  return [...(r?.soldiers ?? [])]
    .sort((a, b) => b.xp - a.xp || a.serial - b.serial)
    .map((v) => veteranRole(v, tuning.veterans));
}

/**
 * Marks this battle's level taken in the campaign and carries its
 * survivors and battle time over. Only for the active level: a
 * reload of a won level's results changes nothing. Returns how everyone did.
 */
function takeCampaignLevel(results: CompleteResults): ServiceRow[] | null {
  const c = readCampaign();
  if (!c || !worldPlaytest || c.seed !== worldPlaytest.seed) return null;
  if (c.active?.missionId !== MISSION.id) return null;
  const result = levelResult({
    level: worldPlaytest.level,
    mission: results.mission,
  });
  if (!result) return null;
  const after =
    roster && afterBattle(roster, results.mission, results.tape.all(), results.tuning.veterans);
  roster = null;
  writeCampaign({
    ...finishLevel(campaignWorld(c), c, result),
    ...(after ? { veterans: after.roster } : {}),
  });
  return after?.rows ?? null;
}

/** localStorage, or null where it's blocked (private mode). */
function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** "R / Space: redeploy at Road (0:04)". */
function quickHintText(option: SpawnOption, touch = false): string {
  if (option.kind !== 'new') return touch ? str('touch.redeploy') : str('quick.hintAny');
  const sp = MISSION.spawnPoints.find((p) => p.id === option.spawnPointId);
  return str(touch ? 'touch.redeployAt' : 'quick.hint', {
    spawn: sp ? strDynamic(sp.nameKey) : option.spawnPointId,
    time: formatBattleTime(option.entryTick),
  });
}

function makeResolver(shared = false): ResolveRunner {
  // The worker can't see a runtime map (the editor's Play map), so those resolve inline.
  if (
    typeof Worker !== 'undefined' &&
    params.get('resolveWorker') !== '0' &&
    (shared || !isRuntimeMission(MISSION.id))
  ) {
    try {
      return createWorkerResolveRunner(
        () => new Worker(new URL('./resolve-worker.ts', import.meta.url), { type: 'module' }),
      );
    } catch {
      // fall through to the main-thread runner
    }
  }
  return createInlineResolveRunner();
}

function clearer(id: ReturnType<typeof setTimeout>): () => void {
  return () => clearTimeout(id);
}

function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLInputElement ||
    t instanceof HTMLSelectElement ||
    t instanceof HTMLTextAreaElement
  );
}

/** Another page of the game by `?scene=` (keeps `dev`). */
function openScene(scene: string): void {
  const url = new URL(window.location.href);
  const dev = url.searchParams.get('dev');
  url.search = '';
  if (dev) url.searchParams.set('dev', dev);
  url.searchParams.set('scene', scene);
  url.hash = '';
  window.location.assign(url.toString());
}

/** Pause between auto-repeated arena fights. */
const ARENA_REPEAT_MS = 2500;

/** The dev arena: its panel drives the arena scene. */
async function startArena(arenaScene: ArenaScene): Promise<void> {
  hud.setVisible(false);
  const { ArenaPanel } = await loadModule(() => import('../ui/arena/arena-panel'));
  const arena = await loadModule(() => import('../gen/arena'));
  const { OFFICIAL_ARENAS } = await loadModule(() => import('../content/arenas'));
  const { readLibrary, ARENA_SETUP_KEY: KEY } = await loadModule(() => import('./editor-storage'));
  const { isArenaDoc } = await loadModule(() => import('../gen/block'));
  const defaults: ArenaConfig = {
    weather: 'clear',
    left: { preset: 'human', units: { rifleman: 1 } },
    right: { preset: 'normal', units: { rifleman: 3 } },
    barriers: {},
  };
  let cfg = defaults;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) cfg = arena.parseArenaConfig(JSON.parse(raw), defaults);
  } catch {
    // defaults
  }
  cfg.autopilot = readAutopilotTuning();
  let seed = 1;
  const base = new URL(window.location.href);
  const href = (scene: string | null) => {
    const u = new URL(base.toString());
    u.search = '';
    if (scene) u.searchParams.set('scene', scene);
    return u.toString();
  };
  const panel = new ArenaPanel(
    uiRoot,
    cfg,
    {
      change: (c) => {
        try {
          window.localStorage.setItem(KEY, JSON.stringify(c));
        } catch {
          // this page only
        }
        arenaScene.loadFight(c, seed);
      },
      go: () => arenaScene.go(),
      reset: () => {
        seed += 1;
        arenaScene.loadFight(panel.config, seed);
      },
      speed: (x) => arenaScene.setSpeed(x),
      heat: (view) => arenaScene.setHeat(view),
      tune: (c) => {
        if (c.autopilot) writeAutopilotTuning(c.autopilot);
        try {
          window.localStorage.setItem(KEY, JSON.stringify(c));
        } catch {
          // this page only
        }
        arenaScene.retune(c);
      },
      auto: (on) => {
        autoRepeat = on;
        tally = { left: 0, right: 0, draws: 0 };
        panel.showTally(on ? tally : null);
        if (on && lastWinner) next();
      },
      batch: (n) =>
        new Promise((resolve) =>
          setTimeout(() => resolve(arena.runArenaBatch(panel.config, n, seed * 1000)), 30),
        ),
      maps: () => ({
        official: OFFICIAL_ARENAS,
        mine: readLibrary().blocks.filter(isArenaDoc),
      }),
      editMap: (what) => {
        const u = new URL(href('editor'));
        if ('terrain' in what) u.searchParams.set('arena', what.terrain);
        else u.searchParams.set('open', what.map.id);
        window.location.assign(u.toString());
      },
    },
    [
      { label: str('dev.arena'), href: href('arena'), here: true },
      { label: str('dev.editor'), href: href('editor') },
      { label: str('dev.world'), href: href('world') },
      { label: str('dev.gallery'), href: href('gallery') },
      { label: str('dev.textlab'), href: href('textlab') },
      { label: str('soldierLab.title'), href: href('soldier-lab') },
      { label: str('dev.menu'), href: href(null) },
    ],
  );
  // Auto-repeat: count each result, then a fresh fight (new seed) a few seconds later.
  let autoRepeat = false;
  let tally = { left: 0, right: 0, draws: 0 };
  let lastWinner: string | null = null;
  let pending: ReturnType<typeof setTimeout> | null = null;
  const next = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      if (!autoRepeat) return;
      seed += 1;
      lastWinner = null;
      arenaScene.loadFight(panel.config, seed, true);
    }, ARENA_REPEAT_MS);
  };
  arenaScene.hooks = {
    onTap: () => {}, // barriers are buttons now, not placed by tapping
    onState: (st) => {
      panel.showState(st);
      if (!st.winner) {
        lastWinner = null;
        return;
      }
      if (lastWinner) return; // already counted
      lastWinner = st.winner;
      if (!autoRepeat || st.tick === 0) return;
      if (st.winner === 'left') tally.left++;
      else if (st.winner === 'right') tally.right++;
      else tally.draws++;
      panel.showTally(tally);
      next();
    },
    onReady: () => arenaScene.loadFight(panel.config, seed),
  };
  // The scene may have started before the panel loaded.
  if (arenaScene.sys.isActive()) arenaScene.loadFight(panel.config, seed);
}

/** A saved run's mission name, without building its map; null if it's unknown. */
function libraryNameKey(missionId: string): string | null {
  const known = findMap(missionId);
  if (known) return known.nameKey;
  if (parseWorldMissionId(missionId)) return 'map.world.name';
  if (parseGenMissionId(missionId)) return 'map.generated.name';
  return null;
}

/** The text lab: signposts, speech and chatter to try out (its panel drives the scene). */
async function startTextLab(textLabScene: TextLabScene): Promise<void> {
  hud.setVisible(false);
  const { TextLabPanel } = await loadModule(() => import('../ui/textlab/textlab-panel'));
  const href = (scene: string | null) => {
    const u = new URL(window.location.href);
    u.search = '';
    if (scene) u.searchParams.set('scene', scene);
    return u.toString();
  };
  const panel = new TextLabPanel(
    uiRoot,
    textLabScene.tuning,
    {
      say: (id, text) => textLabScene.say(id, text),
      playerVoice: (voice) => (textLabScene.playerVoice = voice),
      situation: (s) => textLabScene.situation(s),
      firefight: (sec) => textLabScene.firefight(sec),
      autoDemo: (on) => (textLabScene.autoDemo = on),
      zoom: (z) => textLabScene.setZoom(z),
      tuningChanged: () => textLabScene.applyTuning(),
      isHot: () => (textLabScene.sys.isActive() ? textLabScene.hot : false),
    },
    [
      { label: str('dev.textlab'), href: href('textlab'), here: true },
      { label: str('soldierLab.title'), href: href('soldier-lab') },
      { label: str('dev.arena'), href: href('arena') },
      { label: str('dev.gallery'), href: href('gallery') },
      { label: str('dev.menu'), href: href(null) },
    ],
  );
  textLabScene.onRoster = (list) => panel.setSpeakers(list);
  if (textLabScene.sys.isActive()) panel.setSpeakers(textLabScene.speakers());
}

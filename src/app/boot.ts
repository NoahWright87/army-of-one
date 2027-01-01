/**
 * Entry point. Screens that don't need Phaser (`?screen=respawn`, the `?scene=editor` block
 * editor) load on their own;
 * everything else boots the game (main.ts).
 */
import { str } from '../content/strings';
import { firstVisitTraining } from './basic-training-route';
import { SCENARIO_PREVIEW_ID } from './scenario-route';
import { loadModule, loadedFine } from './load-module';
import { campaignFrame } from './campaign-frame';
import {
  installErrorHandling,
  reportFatalError,
  showLoading,
  watchStartup,
} from './runtime-errors';

installErrorHandling();
showLoading(str('loading.opening'));
const startup = watchStartup();
const params = new URLSearchParams(window.location.search);

async function boot(): Promise<void> {
  if (params.has('mission')) firstVisitTraining(new URL(location.href), () => window.localStorage);
  showLoading(str('loading.orders'), 'boot', 10);
  const campaignBattle = params.get('from') === 'campaign' && !campaignFrame();
  const mapBattle = params.get('from') === 'map' && params.has('mission') && !campaignFrame();
  const landing =
    (params.get('from') === 'hq' && !campaignFrame()) ||
    (!params.has('scene') &&
      !params.has('screen') &&
      !params.has('mission') &&
      !params.has('autoplay') &&
      !params.has('stress') &&
      !window.location.hash.includes('replay='));
  if (landing) {
    if (params.get('from') !== 'hq') {
      const training = firstVisitTraining(new URL(location.href), () => window.localStorage);
      if (training) {
        window.location.replace(training.href);
        return;
      }
    }
    // The HQ overview: pick an area of the base and zoom into it. Plain DOM, no Phaser.
    const m = await loadModule(() => import('./hq-main'));
    m.startHqOverview(document.getElementById('ui-root') ?? document.body);
  } else if (params.get('scene') === 'campaign' || campaignBattle) {
    // The campaign map: plain DOM, no Phaser.
    const m = await loadModule(() => import('./campaign-main'));
    m.startCampaignMap(
      document.getElementById('ui-root') ?? document.body,
      campaignBattle ? new URL(location.href) : undefined,
    );
  } else if (params.get('scene') === 'map' || mapBattle) {
    // The WW2 campaign's map: plain DOM, no Phaser.
    const m = await loadModule(() => import('./war-map-main'));
    await m.startWarMap(
      document.getElementById('ui-root') ?? document.body,
      mapBattle ? new URL(location.href) : undefined,
    );
  } else if (params.get('scene') === 'world') {
    // World map generator viewer: plain DOM, no Phaser.
    const m = await loadModule(() => import('./world-main'));
    await m.startWorldViewer(document.getElementById('ui-root') ?? document.body, params);
  } else if (params.get('scene') === 'sarge') {
    // The drill sergeant's script editor: plain DOM, no Phaser.
    const m = await loadModule(() => import('./sarge-editor-main'));
    m.startSargeEditor(document.getElementById('ui-root') ?? document.body, params);
  } else if (params.get('scene') === 'soldier-lab') {
    // 3D soldiers that sprites are rendered from: three.js, no Phaser.
    const m = await loadModule(() => import('./soldier-lab-main'));
    await m.startSoldierLab(document.getElementById('ui-root') ?? document.body);
  } else if (
    params.get('scene') === 'editor' ||
    params.get('scene') === 'scenario' ||
    (params.get('mission') === SCENARIO_PREVIEW_ID &&
      !(await loadModule(() => import('./scenario-storage'))).loadScenarioPreview())
  ) {
    // The map editor (blocks and scenarios): plain DOM, no Phaser.
    const m = await loadModule(() => import('./editor-main'));
    await m.startEditor(document.getElementById('ui-root') ?? document.body, params);
  } else if (params.get('screen') === 'respawn') {
    const m = await loadModule(() => import('./respawn-dev'));
    await m.startRespawnDevPage(params, document.getElementById('ui-root') ?? document.body);
  } else {
    const m = await loadModule(() => import('./main'));
    await m.appReady;
  }
}

void boot().then(
  () => {
    loadedFine();
    startup.stop();
    showLoading(null);
  },
  (error: unknown) => {
    startup.stop();
    reportFatalError(error);
  },
);

/**
 * Display / camera / audio / debug settings. "When unsure about an option, make it a setting"
 * (product owner). Defaults are our best guess; the F2 panel changes and persists them.
 */
import { str } from '../../content/strings';
import { ARMY_PRESET_IDS, type ArmyPresetId } from '../../content/army-colors';
import type { SettingDef, SettingsStore } from './registry';

export type ShowMode = 'off' | 'active' | 'always';
export type HpBarMode = 'off' | 'damaged' | 'always';

export interface DisplaySettings {
  echoLabels: boolean;
  echoOpacity: number;
  staticFlicker: boolean;
  hpBars: HpBarMode;
  turretRanges: ShowMode;
  mineRadii: ShowMode;
  leverLinks: boolean;
  incomingFire: boolean;
  tracers: boolean;
  /** Soldiers' chatter: words over their heads (src/render/worldtext). */
  speech: boolean;
  cameraSmoothing: number;
  cameraZoom: number;
  screenShake: boolean;
  volume: number;
  voiceVolume: number;
  muted: boolean;
  debugOverlay: boolean;
  interpolation: boolean;
  timeScale: string;
  /** (05-b) Readability in a big army: echoes and static figures fade back. */
  dimEchoes: boolean;
  dimEchoesLevel: number;
  /** (05-b) Echo number labels only within this distance of the live soldier (0 = all). */
  echoLabelRadius: number;
  /** (05-b) Perf: don't draw soldiers outside the camera view (no visible change). */
  cullOffscreen: boolean;
  /**
   * (06-c) Canvas resolution relative to the window: 'auto' (1, lower only on very large
   * windows), '1', '0.75', '0.5'. Lower = less GPU fill work, softer image.
   */
  renderScale: string;
  /** (06-c) Max sim steps run in one frame to catch up after a slow frame (scaled by sim speed). */
  maxCatchUpSteps: number;
  /** (06-c) WebGL antialiasing (MSAA). Off saves GPU work on weak laptops. Applies on reload. */
  antialias: boolean;
  /** (#79) Blur (not just dim) what's outside the Sniper's scope cone. Off on slow devices. */
  scopeBlur: boolean;
  /** ([D219]) Darken what our soldiers don't see, and hide the enemies there. */
  fogOfWar: boolean;
  /** ([D243]) Rings round noises in the fog. */
  fogSounds: boolean;
  /** ([D267]) Dotted lines on the ground where echoes go next (as far as the minimap's). */
  echoPaths: boolean;
  /** (06-a) Camera look-ahead: off / up / aim / upAim (see render/camera-look-ahead.ts). */
  cameraLookAhead: string;
  /** (06-a) How far ahead the camera looks, in world units. */
  cameraLookAheadDistance: number;
  /** 'baked': soldiers rendered from the 3D model (src/render/soldier-pack). 'painted': the old art. */
  soldierArt: string;
  /** Pictures per second in their animations ('24', '12', '8'): fewer take less memory. */
  soldierFps: string;
  /** Size of those pictures ('1' or '0.5'). */
  soldierSize: string;
  soldierTheirs: ArmyPresetId;
}

export const SETTING_IDS: { [K in keyof DisplaySettings]: string } = {
  echoLabels: 'display.echoLabels',
  echoOpacity: 'display.echoOpacity',
  staticFlicker: 'display.staticFlicker',
  hpBars: 'display.hpBars',
  turretRanges: 'display.turretRanges',
  mineRadii: 'display.mineRadii',
  leverLinks: 'display.leverLinks',
  incomingFire: 'display.incomingFire',
  tracers: 'display.tracers',
  speech: 'display.speech',
  cameraSmoothing: 'camera.smoothing',
  cameraZoom: 'camera.zoom',
  screenShake: 'camera.shake',
  volume: 'audio.volume',
  voiceVolume: 'audio.voiceVolume',
  muted: 'audio.muted',
  debugOverlay: 'debug.overlay',
  interpolation: 'debug.interpolation',
  timeScale: 'debug.timeScale',
  dimEchoes: 'display.dimEchoes',
  dimEchoesLevel: 'display.dimEchoesLevel',
  echoLabelRadius: 'display.echoLabelRadius',
  cullOffscreen: 'debug.cullOffscreen',
  renderScale: 'display.renderScale',
  maxCatchUpSteps: 'debug.maxCatchUpSteps',
  antialias: 'display.antialias',
  scopeBlur: 'display.scopeBlur',
  fogOfWar: 'display.fogOfWar',
  fogSounds: 'display.fogSounds',
  echoPaths: 'display.echoPaths',
  cameraLookAhead: 'display.cameraLookAhead',
  cameraLookAheadDistance: 'display.cameraLookAheadDistance',
  soldierArt: 'soldiers.art',
  soldierFps: 'soldiers.fps',
  soldierSize: 'soldiers.size',
  soldierTheirs: 'soldiers.theirs',
};

const showOptions = [
  { value: 'off', label: str('settings.show.off') },
  { value: 'active', label: str('settings.show.active') },
  { value: 'always', label: str('settings.show.always') },
];

export function displaySettingDefs(): SettingDef[] {
  return [...soldierSettingDefs(), ...otherSettingDefs()];
}

/** On their own for the campaign map, whose loadout screen shows a soldier. */
export function soldierSettingDefs(): SettingDef[] {
  const S = 'settings.group.soldiers';
  const id = SETTING_IDS;
  const armies = ARMY_PRESET_IDS.map((a) => ({ value: a, label: str(`soldierLab.colors.${a}`) }));
  return [
    {
      id: id.soldierArt,
      group: S,
      label: str('settings.soldierArt'),
      type: 'choice',
      default: 'baked',
      options: (['baked', 'painted'] as const).map((v) => ({
        value: v,
        label: str(`settings.soldierArt.${v}`),
      })),
    },
    {
      id: id.soldierFps,
      group: S,
      label: str('settings.soldierFps'),
      type: 'choice',
      default: '12',
      options: ['24', '12', '8'].map((v) => ({
        value: v,
        label: str('settings.soldierFps.x', { x: v }),
      })),
    },
    {
      id: id.soldierSize,
      group: S,
      label: str('settings.soldierSize'),
      type: 'choice',
      default: '1',
      options: (['1', '0.5'] as const).map((v) => ({
        value: v,
        label: str(`settings.soldierSize.${v}`),
      })),
    },
    {
      id: id.soldierTheirs,
      group: S,
      label: str('settings.soldierTheirs'),
      type: 'choice',
      default: 'grey',
      options: armies,
    },
  ];
}

function otherSettingDefs(): SettingDef[] {
  const D = 'settings.group.display';
  const C = 'settings.group.camera';
  const A = 'settings.group.audio';
  const G = 'settings.group.debug';
  const id = SETTING_IDS;
  return [
    {
      id: id.echoLabels,
      group: D,
      label: str('settings.echoLabels'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.echoOpacity,
      group: D,
      label: str('settings.echoOpacity'),
      type: 'number',
      default: 0.6,
      min: 0.15,
      max: 1,
      step: 0.05,
    },
    {
      id: id.staticFlicker,
      group: D,
      label: str('settings.staticFlicker'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.hpBars,
      group: D,
      label: str('settings.hpBars'),
      type: 'choice',
      default: 'damaged',
      options: [
        { value: 'off', label: str('settings.hpBars.off') },
        { value: 'damaged', label: str('settings.hpBars.damaged') },
        { value: 'always', label: str('settings.hpBars.always') },
      ],
    },
    {
      id: id.turretRanges,
      group: D,
      label: str('settings.turretRanges'),
      type: 'choice',
      default: 'active',
      options: showOptions,
    },
    {
      id: id.mineRadii,
      group: D,
      label: str('settings.mineRadii'),
      type: 'choice',
      default: 'active',
      options: showOptions,
    },
    {
      id: id.leverLinks,
      group: D,
      label: str('settings.leverLinks'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.incomingFire,
      group: D,
      label: str('settings.incomingFire'),
      type: 'boolean',
      default: true,
    },
    { id: id.tracers, group: D, label: str('settings.tracers'), type: 'boolean', default: true },
    { id: id.speech, group: D, label: str('settings.speech'), type: 'boolean', default: true },
    {
      id: id.dimEchoes,
      group: D,
      label: str('settings.dimEchoes'),
      type: 'boolean',
      default: false,
    },
    {
      id: id.dimEchoesLevel,
      group: D,
      label: str('settings.dimEchoesLevel'),
      type: 'number',
      default: 0.25,
      min: 0.05,
      max: 0.8,
      step: 0.05,
    },
    {
      id: id.echoLabelRadius,
      group: D,
      label: str('settings.echoLabelRadius'),
      type: 'number',
      default: 0,
      min: 0,
      max: 2000,
      step: 50,
    },
    {
      id: id.cameraSmoothing,
      group: C,
      label: str('settings.cameraSmoothing'),
      type: 'number',
      default: 0.85,
      min: 0,
      max: 0.98,
      step: 0.01,
    },
    {
      id: id.cameraZoom,
      group: C,
      label: str('settings.cameraZoom'),
      type: 'number',
      default: 1,
      min: 0.4,
      max: 2.5,
      step: 0.05,
    },
    {
      id: id.cameraLookAhead,
      group: C,
      label: str('settings.cameraLookAhead'),
      type: 'choice',
      default: 'aim', // owner: centred, panning toward the aim (not always north)
      options: [
        { value: 'off', label: str('settings.cameraLookAhead.off') },
        { value: 'up', label: str('settings.cameraLookAhead.up') },
        { value: 'aim', label: str('settings.cameraLookAhead.aim') },
        { value: 'upAim', label: str('settings.cameraLookAhead.upAim') },
      ],
    },
    {
      id: id.cameraLookAheadDistance,
      group: C,
      label: str('settings.cameraLookAheadDistance'),
      type: 'number',
      default: 280,
      min: 0,
      max: 400,
      step: 10,
    },
    {
      id: id.screenShake,
      group: C,
      label: str('settings.screenShake'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.volume,
      group: A,
      label: str('settings.volume'),
      type: 'number',
      default: 0.5,
      min: 0,
      max: 1,
      step: 0.05,
    },
    {
      id: id.voiceVolume,
      group: A,
      label: str('settings.voiceVolume'),
      type: 'number',
      default: 0.65,
      min: 0,
      max: 1,
      step: 0.05,
    },
    { id: id.muted, group: A, label: str('settings.muted'), type: 'boolean', default: false },
    {
      id: id.debugOverlay,
      group: G,
      label: str('settings.debugOverlay'),
      type: 'boolean',
      default: false,
    },
    {
      id: id.interpolation,
      group: G,
      label: str('settings.interpolation'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.cullOffscreen,
      group: G,
      label: str('settings.cullOffscreen'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.renderScale,
      group: D,
      label: str('settings.renderScale'),
      type: 'choice',
      default: 'auto',
      options: ['auto', '1', '0.75', '0.5'].map((v) => ({
        value: v,
        label:
          v === 'auto' ? str('settings.renderScale.auto') : str('settings.renderScale.x', { x: v }),
      })),
    },
    {
      id: id.antialias,
      group: D,
      label: str('settings.antialias'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.fogOfWar,
      group: D,
      label: str('settings.fogOfWar'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.fogSounds,
      group: D,
      label: str('settings.fogSounds'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.echoPaths,
      group: D,
      label: str('settings.echoPaths'),
      type: 'boolean',
      default: false,
    },
    {
      id: id.scopeBlur,
      group: D,
      label: str('settings.scopeBlur'),
      type: 'boolean',
      default: true,
    },
    {
      id: id.maxCatchUpSteps,
      group: G,
      label: str('settings.maxCatchUpSteps'),
      type: 'number',
      default: 4,
      min: 1,
      max: 16,
      step: 1,
    },
    {
      id: id.timeScale,
      group: G,
      label: str('settings.timeScale'),
      type: 'choice',
      default: '1',
      options: ['0.25', '0.5', '1', '2', '4'].map((v) => ({ value: v, label: `${v}×` })),
    },
  ];
}

/** Snapshot of the display settings as a typed object. */
export function readDisplaySettings(store: SettingsStore): DisplaySettings {
  const out: Record<string, unknown> = {};
  for (const [k, id] of Object.entries(SETTING_IDS)) out[k] = store.get(id);
  return out as unknown as DisplaySettings;
}

/** A live typed view that stays current as the store changes. */
export function bindDisplaySettings(store: SettingsStore): DisplaySettings {
  const live = readDisplaySettings(store);
  const byId = new Map(Object.entries(SETTING_IDS).map(([k, id]) => [id, k]));
  store.subscribe((id, value) => {
    const k = byId.get(id);
    if (k) (live as unknown as Record<string, unknown>)[k] = value;
  });
  return live;
}

/**
 * (06-b) In-game minimap settings ([D29]; "when unsure, make it a setting"). Registered in the
 * shared SettingsStore (F2 panel, Display group).
 */
import { str } from '../../content/strings';
import type { SettingDef, SettingsStore } from '../settings/registry';

export type MinimapSize = 'S' | 'M' | 'L';

export interface MinimapSettings {
  enabled: boolean;
  size: MinimapSize;
  opacity: number;
  /** ([D267]) Zoomed in round you; off: the whole map. */
  follow: boolean;
  /** ([D267]) Seconds of dotted line ahead of each echo; 0: none. */
  forecast: number;
}

/** Seconds. */
export const MAX_FORECAST = 30;

export const DEFAULT_MINIMAP_SETTINGS: MinimapSettings = {
  enabled: true,
  size: 'M',
  opacity: 0.85,
  follow: true,
  forecast: 5,
};

export const MINIMAP_SETTING_IDS: { [K in keyof MinimapSettings]: string } = {
  enabled: 'display.minimap',
  size: 'display.minimapSize',
  opacity: 'display.minimapOpacity',
  follow: 'display.minimapFollow',
  forecast: 'display.minimapForecast',
};

export function minimapSettingDefs(): SettingDef[] {
  const G = 'settings.group.display';
  const id = MINIMAP_SETTING_IDS;
  const d = DEFAULT_MINIMAP_SETTINGS;
  return [
    {
      id: id.enabled,
      group: G,
      label: str('settings.minimap'),
      type: 'boolean',
      default: d.enabled,
    },
    {
      id: id.size,
      group: G,
      label: str('settings.minimapSize'),
      type: 'choice',
      default: d.size,
      options: [
        { value: 'S', label: str('settings.minimapSize.S') },
        { value: 'M', label: str('settings.minimapSize.M') },
        { value: 'L', label: str('settings.minimapSize.L') },
      ],
    },
    {
      id: id.opacity,
      group: G,
      label: str('settings.minimapOpacity'),
      type: 'number',
      default: d.opacity,
      min: 0.3,
      max: 1,
      step: 0.05,
    },
    {
      id: id.follow,
      group: G,
      label: str('settings.minimapFollow'),
      type: 'boolean',
      default: d.follow,
    },
    {
      id: id.forecast,
      group: G,
      label: str('settings.minimapForecast'),
      type: 'number',
      default: d.forecast,
      min: 0,
      max: MAX_FORECAST,
      step: 1,
    },
  ];
}

export function readMinimapSettings(store: SettingsStore): MinimapSettings {
  const id = MINIMAP_SETTING_IDS;
  const size = store.getString(id.size);
  return {
    enabled: store.getBool(id.enabled),
    size: size === 'S' || size === 'L' ? size : 'M',
    opacity: store.getNumber(id.opacity),
    follow: store.getBool(id.follow),
    forecast: store.getNumber(id.forecast),
  };
}

export function isMinimapSetting(id: string): boolean {
  return id.startsWith('display.minimap');
}

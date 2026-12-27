/**
 * ([D265]) The few settings a player cares about, as the small settings screen shows them. They're
 * stored in the same settings the dev panel (F2) lists one by one.
 */
import type { SettingsStore } from '../ui/settings/registry';
import { controlScheme, INPUT_SETTING_IDS as ID } from './game-settings';

export const AIM_CHOICES = ['manual', 'auto', 'shoot'] as const;
export type AimChoice = (typeof AIM_CHOICES)[number];

export function aimChoice(store: SettingsStore, touchDevice: boolean): AimChoice {
  const on = controlScheme(store.getString(ID.mode), store.getString(ID.autoAim), touchDevice);
  if (!on.autoAim) return 'manual';
  return store.getString(ID.autoFire) === 'auto' ? 'shoot' : 'auto';
}

export function setAimChoice(store: SettingsStore, choice: AimChoice): void {
  store.set(ID.autoAim, choice === 'manual' ? 'off' : 'on');
  store.set(ID.autoFire, choice === 'shoot' ? 'auto' : 'hold');
}

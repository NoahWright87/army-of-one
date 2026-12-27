import { describe, expect, it } from 'vitest';
import { MemoryStorage, SettingsStore } from '../ui/settings/registry';
import { INPUT_SETTING_IDS, inputSettingDefs } from './game-settings';
import { AIM_CHOICES, aimChoice, setAimChoice } from './player-settings';

const store = (storage = new MemoryStorage()) => {
  const s = new SettingsStore(storage, 'k');
  s.register(inputSettingDefs());
  return s;
};

describe('the player settings ([D265])', () => {
  it('start as auto-aim on touch, by hand with a mouse, and a stance of your own', () => {
    expect(aimChoice(store(), true)).toBe('auto');
    expect(aimChoice(store(), false)).toBe('manual');
    expect(store().getBool(INPUT_SETTING_IDS.autoStance)).toBe(false);
  });

  it.each([true, false])('every aim choice sticks, on touch or not (%s)', (touch) => {
    const storage = new MemoryStorage();
    for (const c of [...AIM_CHOICES, 'manual'] as const) {
      setAimChoice(store(storage), c);
      expect(aimChoice(store(storage), touch)).toBe(c);
    }
  });
});

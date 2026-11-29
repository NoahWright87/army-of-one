import { describe, expect, it } from 'vitest';
import type { SettingDef } from './registry';
import { filterSettings, groupSettings, subGroupOf } from './settings-panel';

const def = (id: string, label: string, group: string): SettingDef => ({
  id,
  label,
  group,
  type: 'boolean',
  default: false,
});

const defs = [
  def('display.tracers', 'Tracers', 'settings.group.display'),
  def('tuning.soldier.speed', 'soldier.speed', 'settings.group.tuning'),
  def('camera.shake', 'Screen shake', 'settings.group.camera'),
  def('tuning.rifle.range', 'rifle.range', 'settings.group.tuning'),
];

describe('settings panel tabs', () => {
  it('groups settings into tabs in registration order', () => {
    const g = groupSettings(defs);
    expect([...g.keys()]).toEqual([
      'settings.group.display',
      'settings.group.tuning',
      'settings.group.camera',
    ]);
    expect(g.get('settings.group.tuning')!.map((d) => d.id)).toEqual([
      'tuning.soldier.speed',
      'tuning.rifle.range',
    ]);
  });

  it('filters by every word, in the label or the id, ignoring case', () => {
    expect(filterSettings(defs, 'SOLDIER sp').map((d) => d.id)).toEqual(['tuning.soldier.speed']);
    expect(filterSettings(defs, 'camera').map((d) => d.id)).toEqual(['camera.shake']);
    expect(filterSettings(defs, '  ')).toHaveLength(4);
    expect(filterSettings(defs, 'nope')).toEqual([]);
  });

  it('sub-headings come from a dotted label only', () => {
    expect(subGroupOf(defs[1]!)).toBe('soldier');
    expect(subGroupOf(defs[0]!)).toBeNull();
  });
});

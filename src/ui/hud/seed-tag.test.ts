import { describe, expect, it } from 'vitest';
import { seedTagSettingDef, seedTagText } from './seed-tag';

describe('seed tag', () => {
  it('names a campaign level by the number the map shows, and a random level by its seed', () => {
    expect(seedTagText('world-4821-2-300')).toContain('seed 4821 · level 3');
    expect(seedTagText('gen-77')).toContain('seed 77');
    expect(seedTagText('mission-03')).toBeNull();
  });

  it('is on by default in preview builds only', () => {
    expect(seedTagSettingDef(true).default).toBe(true);
    expect(seedTagSettingDef(false).default).toBe(false);
  });
});

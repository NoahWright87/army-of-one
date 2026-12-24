import { describe, expect, it } from 'vitest';
import { SOUND_RIPPLES } from '../content/fog';
import { DEFAULT_TUNING } from '../content/tuning';
import { meters } from '../content/units';
import { DistantSounds } from './distant-sounds';

const EAR = { x: 0, y: 0 };
const boom = (m: number) => ({
  key: 'sfx_explosion' as const,
  kind: 'explosion' as const,
  at: { x: meters(m), y: 0 },
  gain: 1,
});

/** Plays from tick 100; when (ticks after) each sound arrives, and its gain. */
function listen(d: DistantSounds, ticks: number, hearing = 1) {
  const out: { after: number; gain: number }[] = [];
  for (let t = 0; t <= ticks; t++)
    for (const s of d.arrived(100 + t, EAR, hearing)) out.push({ after: t, gain: s.gain });
  return out;
}

describe('distant sounds ([D245])', () => {
  it('arrive with the wave, once, quieter from further off', () => {
    const d = new DistantSounds(DEFAULT_TUNING);
    d.arrived(99, EAR, 1);
    d.add(boom(40), 100);
    d.add(boom(80), 100);
    const heard = listen(d, 300);
    const second = (60 * 40) / SOUND_RIPPLES.waveMetersPerSecond;
    expect(heard).toHaveLength(2);
    expect(Math.abs(heard[0]!.after - second)).toBeLessThanOrEqual(1);
    expect(Math.abs(heard[1]!.after - 2 * second)).toBeLessThanOrEqual(1);
    expect(heard[0]!.gain).toBeLessThan(1);
    expect(heard[1]!.gain).toBeLessThan(heard[0]!.gain);
    expect(d.waiting).toBe(0);
  });

  it('never arrive from too far, or through a storm', () => {
    const d = new DistantSounds(DEFAULT_TUNING);
    d.arrived(99, EAR, 1);
    d.add(boom(500), 100);
    expect(listen(d, 1000)).toHaveLength(0);
    d.arrived(99, EAR, 1);
    d.add(boom(80), 100);
    expect(listen(d, 300, 0.3)).toHaveLength(0);
    expect(d.waiting).toBe(0);
  });

  it('wait through a pause, and are dropped when time jumps', () => {
    const d = new DistantSounds(DEFAULT_TUNING);
    d.arrived(99, EAR, 1);
    d.add(boom(40), 100);
    for (let i = 0; i < 500; i++) expect(d.arrived(110, EAR, 1)).toHaveLength(0);
    expect(d.waiting).toBe(1);
    expect(d.arrived(5000, EAR, 1)).toHaveLength(0);
    expect(d.waiting).toBe(0);
  });
});

/**
 * Blasts off screen are heard late ([D245]): their sound travels with the wave drawn in the fog
 * ([D243]) and plays, muffled and quieter, when it reaches the listener. Counted in battle ticks,
 * so it keeps up with slow motion and stops with a pause. No Phaser.
 */
import { SOUND_RIPPLES as R } from '../content/fog';
import type { SoundKey } from '../content/assets';
import type { Tuning } from '../content/tuning';
import { meters } from '../content/units';
import type { Vec2 } from '../sim/core/vec';

export type FarKind = 'explosion' | 'rocket' | 'shell';

export interface FarSound {
  key: SoundKey;
  kind: FarKind;
  at: Vec2;
  gain: number;
}

/** A jump in battle time this big isn't play: nothing travels through it. */
export const JUMP_TICKS = 30;
const PER_TICK = meters(R.waveMetersPerSecond) / 60;
/** More than this under way at once: the oldest give up. */
const MAX = 64;

export class DistantSounds {
  private under: (FarSound & { born: number })[] = [];
  private tick = 0;

  constructor(private readonly tuning: Tuning) {}

  get waiting(): number {
    return this.under.length;
  }

  add(s: FarSound, tick: number): void {
    if (this.under.length >= MAX) this.under.shift();
    this.under.push({ ...s, born: tick });
  }

  /** Every frame: what has just reached `ear`, and how loud. `hearing`: rain drowns sounds. */
  arrived(tick: number, ear: Vec2, hearing: number): { key: SoundKey; gain: number }[] {
    const moved = tick - this.tick;
    this.tick = tick;
    if (moved < 0 || moved > JUMP_TICKS) this.under = this.under.filter((s) => s.born === tick);
    if (this.under.length === 0) return [];
    const out: { key: SoundKey; gain: number }[] = [];
    this.under = this.under.filter((s) => {
      const d = Math.hypot(s.at.x - ear.x, s.at.y - ear.y);
      if (d > (tick - s.born) * PER_TICK) return true;
      const carries = meters(
        this.tuning.senses.sounds[s.kind].audibleMeters * R.waveCarry * hearing,
      );
      if (d < carries) {
        const near = 1 - d / carries;
        out.push({ key: s.key, gain: s.gain * (R.farGainMin + (R.farGain - R.farGainMin) * near) });
      }
      return false;
    });
    return out;
  }
}

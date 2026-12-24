import type Phaser from 'phaser';
import { MUFFLE } from '../../content/fog';
import { SOUND_ASSETS, type SoundKey } from '../../content/assets';
import type { DisplaySettings } from '../../ui/settings/display-settings';
import { distanceGain, effectiveVolume, SoundThrottle } from '../sound-mix';

type LoopingSound = Phaser.Sound.BaseSound & { setVolume(v: number): unknown };

/** Plays sounds by manifest key, with master volume/mute, distance falloff and throttling. */
export class SoundBank {
  private readonly throttle = new SoundThrottle();
  private readonly loops = new Map<SoundKey, LoopingSound>();
  private listener = { x: 0, y: 0 };
  weatherGain = 1;

  private gainFor(key: SoundKey): number {
    return key === 'sfx_rain' || key === 'sfx_thunder' ? 1 : this.weatherGain;
  }

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly settings: DisplaySettings,
  ) {}

  /** World position the player "hears" from (camera center). */
  setListener(x: number, y: number): void {
    this.listener = { x, y };
  }

  play(key: SoundKey, gain = 1, at: { x: number; y: number } | null = null, nowMs = 0): void {
    const d = at ? Math.hypot(at.x - this.listener.x, at.y - this.listener.y) : 0;
    const volume = effectiveVolume(
      this.settings.volume,
      this.settings.muted,
      gain * distanceGain(d) * this.gainFor(key),
    );
    if (volume <= 0.01) return;
    if (!this.throttle.allow(key, nowMs)) return;
    if (!this.scene.cache.audio.exists(key)) return;
    this.scene.sound.play(key, { volume });
  }

  /**
   * ([D245]) Makes this sound's muffled copy, once per page: filtering ahead of time makes it as
   * cheap to play as any other sound. Call it when a distant blast goes off, not at the start: sounds
   * load in the background. Until it's ready (or without Web Audio), the plain sound stands in.
   */
  prepareFar(key: SoundKey): void {
    const cache = this.scene.cache.audio;
    const far = farKey(key);
    if (preparing.has(far) || cache.exists(far) || typeof AudioBuffer === 'undefined') return;
    const plain: unknown = cache.get(key);
    if (!(plain instanceof AudioBuffer)) return;
    preparing.add(far);
    muffled(plain)
      .then(
        (b) => cache.add(far, b),
        () => undefined,
      )
      .finally(() => preparing.delete(far));
  }

  /** ([D245]) A blast from far off, just arrived. `gain` has the distance in it already. */
  playFar(key: SoundKey, gain: number, nowMs: number): void {
    const volume = effectiveVolume(this.settings.volume, this.settings.muted, gain);
    const cache = this.scene.cache.audio;
    if (volume <= 0.01 || !this.throttle.allow(farKey(key), nowMs)) return;
    const name = cache.exists(farKey(key)) ? farKey(key) : key;
    if (cache.exists(name)) this.scene.sound.play(name, { volume });
  }

  /** Sets a looping sound's gain (0 silences it but keeps it running). */
  setLoop(key: SoundKey, gain: number): void {
    if (!SOUND_ASSETS[key].loop || !this.scene.cache.audio.exists(key)) return;
    let s = this.loops.get(key);
    const volume = effectiveVolume(
      this.settings.volume,
      this.settings.muted,
      gain * this.gainFor(key),
    );
    if (!s) {
      if (volume <= 0) return;
      s = this.scene.sound.add(key, { loop: true, volume }) as LoopingSound;
      s.play();
      this.loops.set(key, s);
    }
    s.setVolume(volume);
  }

  /** Gain for a loop driven by the nearest source position. */
  loopGainFor(nearest: number): number {
    return distanceGain(nearest, 150, 700);
  }

  destroy(): void {
    for (const s of this.loops.values()) s.destroy();
    this.loops.clear();
  }
}

const farKey = (key: SoundKey) => `${key}:far`;
/** Muffled copies being made. */
const preparing = new Set<string>();

/** The sound without its highs, slower and deeper, as loud at its peak as the original. */
async function muffled(plain: AudioBuffer): Promise<AudioBuffer> {
  const length = Math.ceil(plain.length / MUFFLE.rate + plain.sampleRate * 0.1);
  const ctx = new OfflineAudioContext(1, length, plain.sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = plain;
  source.playbackRate.value = MUFFLE.rate;
  let node: AudioNode = source;
  const lowpass = (hz: number) => {
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = hz;
    node = node.connect(low);
  };
  lowpass(MUFFLE.cutoffHz);
  lowpass(MUFFLE.cutoffHz);
  const drive = ctx.createWaveShaper();
  drive.curve = Float32Array.from({ length: 257 }, (_, i) =>
    Math.tanh((MUFFLE.drive * (i - 128)) / 128),
  );
  node = node.connect(drive);
  lowpass(MUFFLE.crackleHz);
  node.connect(ctx.destination);
  source.start();
  const out = await ctx.startRendering();
  const data = out.getChannelData(0);
  const k = peak(plain.getChannelData(0)) / Math.max(1e-3, peak(data));
  for (let i = 0; i < data.length; i++) data[i]! *= k;
  return out;
}

function peak(data: Float32Array): number {
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  return max;
}

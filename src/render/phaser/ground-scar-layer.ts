import type Phaser from 'phaser';
import {
  isBlastEvent,
  isGroundTrack,
  isGroundEvent,
  type GroundEvent,
  type SimEvent,
} from '../../sim/events';
import type { MapDef } from '../../sim/world/map';
import { GroundScarIndex, type GroundScar } from '../ground-scars';
import { GroundTrackLayer } from './ground-track-layer';
import { BattleImpactLayer } from './battle-impact-layer';
import { DEPTH } from '../depth';

/** The tape owns playback history. Live steps only add the portion they actually simulated. */
export class GroundScarLayer {
  private readonly impacts: BattleImpactLayer;
  private readonly tracks: GroundTrackLayer;
  private index: GroundScarIndex;
  private history: readonly GroundEvent[] | null = null;
  private indexed = 0;
  private liveFrom = 0;
  private drawn: readonly GroundScar[] | null = null;
  private readonly sprites: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
  ) {
    this.index = new GroundScarIndex(map);
    this.tracks = new GroundTrackLayer(scene, map);
    this.impacts = new BattleImpactLayer(scene, map);
  }

  startLive(past: readonly GroundEvent[], fromTick: number): void {
    this.index = new GroundScarIndex(this.map);
    this.history = null;
    this.liveFrom = fromTick;
    this.tracks.reset();
    this.impacts.reset();
    for (const event of past) this.add(event);
  }

  record(events: readonly SimEvent[]): void {
    if (this.history) return;
    for (const event of events) {
      if (event.tick >= this.liveFrom && isGroundEvent(event)) this.add(event);
    }
  }

  play(history: readonly GroundEvent[]): void {
    if (history !== this.history) {
      this.index = new GroundScarIndex(this.map);
      this.tracks.reset();
      this.impacts.reset();
      this.history = history;
      this.indexed = 0;
    }
    // A re-simulated shared replay can extend the same history as play advances.
    while (this.indexed < history.length) this.add(history[this.indexed++]!);
  }

  private add(event: GroundEvent): void {
    if (isBlastEvent(event)) this.index.add(event);
    else if (isGroundTrack(event)) this.tracks.add(event);
    else this.impacts.add(event);
  }

  render(tick: number): void {
    if (!this.history) this.tracks.trim(tick);
    this.tracks.render(tick);
    this.impacts.render(tick, this.scene.cameras.main.worldView, !this.history);
    const visible = this.index.query(tick, this.scene.cameras.main.worldView);
    if (visible === this.drawn) return;
    const previousLength = this.drawn?.length ?? 0;
    for (let i = 0; i < visible.length; i++) {
      const mark = visible[i]!;
      if (mark === this.drawn?.[i]) continue;
      const texture = mark.crater ? 'fx_blast_crater' : 'mine_scorch';
      const sprite =
        this.sprites[i] ??
        (this.sprites[i] = this.scene.add.image(0, 0, texture).setDepth(DEPTH.groundScar));
      if (sprite.texture.key !== texture) sprite.setTexture(texture);
      sprite
        .setVisible(true)
        .setPosition(mark.x, mark.y)
        .setRotation(mark.rotation)
        .setDisplaySize(mark.size, mark.size)
        .setAlpha(mark.crater ? 0.83 : 0.92);
    }
    for (let i = visible.length; i < previousLength; i++) this.sprites[i]!.setVisible(false);
    this.drawn = visible;
  }

  get drawnCount(): number {
    return (this.drawn?.length ?? 0) + this.tracks.drawnCount;
  }

  get pooledCount(): number {
    return this.sprites.length + this.tracks.pooledCount;
  }
}

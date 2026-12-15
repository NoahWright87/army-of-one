import type Phaser from 'phaser';
import { isBlastEvent, type BlastEvent, type SimEvent } from '../../sim/events';
import type { MapDef } from '../../sim/world/map';
import { GroundScarIndex, type GroundScar } from '../ground-scars';
import { DEPTH } from '../depth';

/** The tape owns playback history. Live steps only add the portion they actually simulated. */
export class GroundScarLayer {
  private index: GroundScarIndex;
  private history: readonly BlastEvent[] | null = null;
  private indexed = 0;
  private liveFrom = 0;
  private drawn: readonly GroundScar[] | null = null;
  private readonly sprites: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
  ) {
    this.index = new GroundScarIndex(map);
  }

  startLive(past: readonly BlastEvent[], fromTick: number): void {
    this.index = new GroundScarIndex(this.map);
    this.history = null;
    this.liveFrom = fromTick;
    for (const event of past) this.index.add(event);
  }

  record(events: readonly SimEvent[]): void {
    if (this.history) return;
    for (const event of events) {
      if (event.tick >= this.liveFrom && isBlastEvent(event)) this.index.add(event);
    }
  }

  play(history: readonly BlastEvent[]): void {
    if (history !== this.history) {
      this.index = new GroundScarIndex(this.map);
      this.history = history;
      this.indexed = 0;
    }
    // A re-simulated shared replay can extend the same history as play advances.
    while (this.indexed < history.length) this.index.add(history[this.indexed++]!);
  }

  render(tick: number): void {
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
    return this.drawn?.length ?? 0;
  }

  get pooledCount(): number {
    return this.sprites.length;
  }
}

import type Phaser from 'phaser';

type Drawn = Phaser.GameObjects.Image | Phaser.GameObjects.TileSprite;

/**
 * (06-c) Pooled objects are redrawn every frame with the same texture and depth most of the time.
 * Phaser's `setTexture` re-resolves the texture and frame (and resizes) and `setDepth` queues a
 * sort of the whole display list on every call, even for the same value; skip those no-ops.
 *
 * The same name isn't always the same picture: a texture let go of and made again (a soldier's
 * outfit nobody saw for a while) leaves the object holding a dead frame, which has no `source` and
 * crashes the renderer.
 */
export function skipNoOpSetters<T extends Drawn>(o: T): T {
  const setTexture = o.setTexture.bind(o);
  const setDepth = o.setDepth.bind(o);
  const alive = () => (o.frame.source as unknown) !== null;
  o.setTexture = ((key: string, frame?: string | number) =>
    o.texture.key === key && (frame === undefined || o.frame.name === frame) && alive()
      ? o
      : setTexture(key, frame)) as T['setTexture'];
  o.setDepth = ((value: number) => (o.depth === value ? o : setDepth(value))) as T['setDepth'];
  return o;
}

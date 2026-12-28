import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { skipNoOpSetters } from './skip-no-op';

/** Enough of a Phaser image and its texture manager. */
function fake() {
  const make = (key: string) => ({ key, frame: { name: 'run:0', source: {} as object | null } });
  const textures = new Map([['outfit', make('outfit')]]);
  const image = {
    texture: textures.get('outfit')!,
    frame: textures.get('outfit')!.frame,
    depth: 0,
    setTexture: vi.fn((key: string) => {
      image.texture = textures.get(key)!;
      image.frame = image.texture.frame;
      return image;
    }),
    setDepth: vi.fn(),
  };
  const set = image.setTexture;
  const drawn = skipNoOpSetters(image as unknown as Phaser.GameObjects.Image);
  return { textures, make, image, set, drawn };
}

describe('skipNoOpSetters', () => {
  it('skips setting the picture it already shows', () => {
    const { set, drawn } = fake();
    drawn.setTexture('outfit', 'run:0');
    expect(set).not.toHaveBeenCalled();
  });

  it('takes the new picture when the old one was thrown away and made again by the same name', () => {
    const { textures, make, image, drawn } = fake();
    // What Phaser does when a texture is removed.
    image.frame.source = null;
    textures.set('outfit', make('outfit'));
    drawn.setTexture('outfit', 'run:0');
    expect(image.frame.source).not.toBeNull();
  });
});

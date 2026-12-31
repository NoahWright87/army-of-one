import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { IMAGE_ASSETS } from '../src/content/assets';
import { BREAK_STYLES, PROP_BREAK_SHEET } from '../src/content/prop-destruction';
import { startupImages } from '../src/render/assets/startup-assets';
import { coverArtLayout, coverBreakStyle } from '../src/render/cover-art';
import { eventCues } from '../src/render/event-cues';
import { DESTRUCTION_GALLERY_MAP } from '../src/render/phaser/destruction-gallery';
import { arena, world } from '../src/sim/__tests__/helpers';
import { blastCover, standingCover } from '../src/sim/world/cover';

it('loads centered wreck images and routes actual explosive breaks to each animation style', () => {
  const covers = DESTRUCTION_GALLERY_MAP.cover!;
  for (const cover of covers) {
    const key = coverArtLayout(cover, true).key;
    const def = IMAGE_ASSETS[key];
    const png = PNG.sync.read(readFileSync('assets/' + def.file));
    expect([png.width, png.height]).toEqual([def.size.w, def.size.h]);
    expect(png.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
    expect(startupImages(DESTRUCTION_GALLERY_MAP)).toContain(key);
  }

  const w = world(arena({ cover: covers }));
  for (const c of covers) {
    const layout = coverArtLayout(c, false);
    blastCover(w, { x: layout.x, y: layout.y }, 1, 10000, 'rocket', undefined);
  }
  expect(standingCover(w)).toHaveLength(0);
  const cues = eventCues([...w.state.events, ...w.state.queuedEvents], {
    liveId: null,
    kindOf: () => undefined,
    positionOf: () => undefined,
    coverBreak: (id) => {
      const cover = covers.find((c) => c.id === id);
      const style = cover && coverBreakStyle(cover);
      return style && { style, span: 100, rotation: 0 };
    },
  });
  const breaks = cues.filter((cue) => cue.type === 'propBreak');
  expect(breaks).toHaveLength(covers.length);
  expect(new Set(breaks.map((cue) => cue.style))).toEqual(new Set(BREAK_STYLES));
});

it('bakes distinct moving rows into a single sheet with transparent gutters', () => {
  const { side, frames, file } = PROP_BREAK_SHEET;
  const png = PNG.sync.read(readFileSync('assets/' + file));
  expect([png.width, png.height]).toEqual([side * frames, side * BREAK_STYLES.length]);
  const samples = BREAK_STYLES.map((_, row) => {
    const first = new PNG({ width: side, height: side });
    const later = new PNG({ width: side, height: side });
    PNG.bitblt(png, first, 0, row * side, side, side, 0, 0);
    PNG.bitblt(png, later, side * 2, row * side, side, side, 0, 0);
    expect(first.data.equals(later.data)).toBe(false);
    for (let i = 0; i < side; i++) {
      expect(later.data[i * side * 4 + 3]).toBe(0);
      expect(later.data[(i * side + side - 1) * 4 + 3]).toBe(0);
    }
    return later.data.toString('base64');
  });
  expect(new Set(samples).size).toBe(BREAK_STYLES.length);
});

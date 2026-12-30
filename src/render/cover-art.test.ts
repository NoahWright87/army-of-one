import { describe, expect, it } from 'vitest';
import { COVER_ART } from '../content/battlefield-art';
import { IMAGE_ASSETS } from '../content/assets';
import type { CoverDef } from '../sim/world/map';
import { coverArtLayout } from './cover-art';

describe('painted cover layout', () => {
  it('tiles long and short barriers at the same material scale', () => {
    const short: CoverDef = { id: 's', material: 'sandbags', rect: { x: 10, y: 20, w: 90, h: 22 } };
    const long = { ...short, rect: { ...short.rect, w: 450 } };
    expect(coverArtLayout(short, false).tileScale).toBe(coverArtLayout(long, false).tileScale);
    expect(coverArtLayout(long, false)).toMatchObject({
      x: 235,
      y: 31,
      width: 450,
      height: 22,
      rotation: 0,
    });
  });

  it('rotates vertical cover while preserving its exact footprint', () => {
    const def: CoverDef = { id: 'v', material: 'halfWall', rect: { x: 10, y: 20, w: 18, h: 120 } };
    const before = structuredClone(def);
    expect(coverArtLayout(def, false)).toMatchObject({
      x: 19,
      y: 80,
      width: 120,
      height: 18,
      rotation: Math.PI / 2,
    });
    expect(def).toEqual(before);
  });

  it('draws a named prop with its front the way it faces, and rubble once broken', () => {
    const def: CoverDef = {
      id: 's',
      material: 'furniture',
      prop: 'sofa',
      facing: 0, // front to the east: it stands along a west wall
      rect: { x: 100, y: 200, w: 40, h: 112 },
    };
    expect(coverArtLayout(def, false)).toMatchObject({
      key: 'prop_sofa',
      width: 112,
      height: 40,
      rotation: -Math.PI / 2,
    });
    expect(coverArtLayout(def, true).key).toBe('rubble_wood');
  });

  it('maps every material to delivered intact and material-specific debris textures', () => {
    for (const material of Object.keys(COVER_ART) as CoverDef['material'][]) {
      // (PHASE26, [D251]) Still placeholders.
      if (['drum', 'picketFence', 'tree', 'furniture'].includes(material)) continue;
      const def: CoverDef = { id: material, material, rect: { x: 0, y: 0, w: 120, h: 24 } };
      const intact = coverArtLayout(def, false);
      const rubble = coverArtLayout(def, true);
      expect(IMAGE_ASSETS[intact.key].status).toBe('final');
      expect(IMAGE_ASSETS[rubble.key].status).toBe('final');
      expect(rubble).toEqual({ ...intact, key: COVER_ART[material].rubble });
    }
  });
});

describe('prop destruction artwork', () => {
  it('keeps the intact layout for a destroyed prop, including its authored rotation', () => {
    const def: CoverDef = {
      id: 'files',
      material: 'halfWall',
      prop: 'filing_cabinets',
      facing: 0,
      rect: { x: 17, y: 42, w: 36, h: 176 },
    };
    expect(coverArtLayout(def, true)).toEqual({
      ...coverArtLayout(def, false),
      key: 'wreck_filing_cabinets',
    });
  });

  it('uses the open drum wreck for legacy cover without a named prop', () => {
    const def: CoverDef = { id: 'drum', material: 'drum', rect: { x: 0, y: 0, w: 30, h: 30 } };
    expect(coverArtLayout(def, false).key).toBe('prop_oil_drum');
    expect(coverArtLayout(def, true).key).toBe('wreck_oil_drum');
  });
});

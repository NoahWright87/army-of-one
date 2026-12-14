# Automatic terrain transitions

Owner direction: [A128] in DECISIONS.md. Paint a terrain type and let the editor/game choose
its connecting edges and corners, in the spirit of Warcraft II's terrain brush.

The old renderer put three translucent bands of a neighbour's **flat colour** over a texture.
That washes out detail and leaves square texture boundaries. It is removed. The editor also
previously showed only flat colours; it now previews the same textured transitions as play.

## How it works

- Each cell reads its eight neighbours. Only different, higher presentation layers contribute
  a fringe: water, sand, dirt, grass, road, concrete, rock, bridge, trench, bushes, then wall, bottom to top.
  This order resolves three/four-material junctions consistently, independently of brush order.
- Four edge bits and four corner bits reduce to 47 reusable fringe shapes. A diagonal adds an
  outer corner only if an adjoining straight edge does not already cover it. Paired edges also
  round the inner corner. Isolated tiles, bays, holes, narrow strips and T-junctions use the
  same rule; no hand-selected edge tiles are saved in the map.
- Masks cut the **actual neighbouring texture** into the fringe. Natural edges have a narrow,
  irregular antialiased silhouette; road/concrete/bridge/wall edges stay straight; rock has a
  dark rim. Natural land on water gets a bank, a thin ripple and a silt fade that follows the
  contour on the water side. Concrete keeps a square edge, with a dark waterline and a broken ripple.
  Walls get a square cap, a darker face and a narrow shadow so they read as raised above floors.
  Sand, grass and dirt overlap roads and concrete in a broken, textured fringe. Paved surfaces
  and bridge approaches get a dark joint where they meet. Roads at the water use the paved waterline.
- Painted bushes use the nearest grass, dirt or sand as their visible ground. Deterministic foliage
  clumps join across painted cells and thin out across an exposed natural edge.
- A shared runtime atlas contains the textured mask variants, including four source-image
  phases so a repeating texture continues across cell boundaries. Border pixels are extruded
  into its gutters to prevent filtering seams. Geometry is calculated once per shape/style.
- Phaser retains repeating strips for full interiors and adds quads only at transitions.
  The Canvas editor uses that same atlas/rules and caches its ground preview while hovering
  or placing objects. Painting, erasing, undo and redo invalidate the preview automatically.
- Terrain-derived water/solid collision rectangles are no longer drawn as opaque square
  overlays over the finished terrain. Their simulation geometry remains intact. Explicit
  authored walls/water rectangles still render normally.

Main files: `src/render/terrain/transition-rules.ts`, `transition-atlas.ts`,
`src/render/phaser/terrain-ground.ts`, and `src/ui/editor/editor-view.ts`.
The general approach is terrain autotiling; see the [Tiled terrain documentation](https://doc.mapeditor.org/en/stable/manual/terrain/).

## Art requirements

We need transition **shapes**, but do not need a bespoke painted image for every terrain pair.
The current reusable masks work with all existing base textures. For a richer illustrated
look, the natural/shore/rock masks and bank/rim treatment can be replaced with painted edge
art while retaining neighbour selection and the map format. Cliffs with visible height,
overhangs, waves and decorative shoreline objects are not provided by this flat surface pass.

Painted edge fringes are decorative. They do not expand traversable terrain, create new
connections or change tile collision, projectile blocking, map generation, or recorded games.
The editor's striped outer ring still marks block matching, and its grid still marks saved cells.
Small world-map/minimap diagrams retain their existing terrain colours for readability.

## Review and verification

- `?scene=gallery&transitions=1`: start with a grass island, a grassy bay and the same
  bush patch on grass and on dirt. The second page shows concrete and water, a three-material
  junction, a wall on concrete floor and a crossing. The remaining pages show every terrain pair.
- `?scene=gallery&transitions=desert` and `?scene=gallery&transitions=winter`: baked earth, snow and ice
  alongside the existing terrain. The scenario editor has **Desert crossing** and **Frozen lake**
  templates for a playable preview.
- `?scene=gallery&transitions=paving`: sand on concrete and road, a road verge and a paved waterline.
- `?scene=gallery&transitions=examples`: the larger corner, bay, beach and road fixtures.
- `?scene=editor`: paint Grass/Dirt/Sand/Water/etc.; neighbours update immediately. Undo/redo
  and Play this block keep the same painted terrain types.
- `?scene=gallery&terrain=1`: all nine material swatches with transitions at their boundaries.

Screenshots: [transition cases](review/transitions.png), [painting preview](review/editor-transitions.png).

Unit tests cover all 256 neighbour inputs, the 47 canonical shapes, diagonal and concave
corners, material priority, shoreline/built/rock styles, periodic edge continuity and suppression
of duplicate terrain geometry. Browser QA also exercises actual painting, undo/redo and the
editor-to-game playtest flow. The saved block still contains only its original ground letters.

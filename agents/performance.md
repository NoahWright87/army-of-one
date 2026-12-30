# Performance

It has to run smoothly on a phone with a hundred echoes. Measurements: `docs/perf.md`.

- **Ask the grid about one place, don't loop over the map.** Big maps have thousands of walls:
  `wallGrid(map.walls)`, `coverGrid(standingCover(world))` (`src/sim/world/rect-grid.ts`).
- **Phaser cuts `Graphics` curves again every frame.** Things that don't move go in `drawStatic`;
  leafy shapes are pictures (`foliage-layer.ts`).
- **Enemies far from all of ours only stroll.** Don't give them work nobody can see.
- **The sim runs far more than once:** the background resolve and every jump in time replay whole
  battles. Whatever you add to a tick is paid thousands of times.

Measure with `npm run bench -- --echoes 25,100,400` or `?stress=100`; the `` ` `` overlay shows
milliseconds per tick and frame.

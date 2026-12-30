# Performance

It has to run smoothly on a phone with a hundred echoes.

- **Ask the grid about one place, don't loop over the map.** Big maps have thousands of walls:
  `wallGrid(map.walls)`, `coverGrid(standingCover(world))` (`src/sim/world/rect-grid.ts`).
- **Drawing is the limit, not the sim.** Phaser cuts `Graphics` curves again every frame, on screen or
  not. Things that don't move go in `drawStatic`; leafy shapes are pictures (`foliage-layer.ts`).
- **Every Phaser `Text` is its own texture** and breaks the batch. Don't add one per soldier, and only
  set its text when it changes.
- **Enemies far from all of ours only stroll.** Don't give them work nobody can see.
- **The sim runs far more than once:** the background resolve and every jump in time replay whole
  battles. Whatever you add to a tick is paid thousands of times.
- **A faster sim must give exactly the same battle.** Put the shortcut behind a switch in
  `src/sim/perf.ts`, and `perf-equivalence.test.ts` compares every tick with it on and off.
- **Phaser sleeps behind menus.** Wake it before waiting for pictures: its loader only moves on when
  the loop runs, and a sleeping one once meant a black screen on phones.

## Measuring

`npm run bench -- --echoes 25,100,400` for the sim, `?stress=100` for the whole game; the `` ` `` overlay
shows milliseconds per tick and frame.

Cloud containers draw without a graphics card, so their frame rate says nothing about a real one. Compare
before and after on the same machine, more than once, and put the numbers in the pull request, not here.

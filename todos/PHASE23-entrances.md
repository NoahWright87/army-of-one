# PHASE23: Entrances and capture points

Owner session 2026-12 ([D171]–[D173]). Trigger: "if there's a crossroads but we want players to
only enter from one side, there's no way to do that". Built straight from the conversation (no
plan review asked for); this records what was done.

**Owns:** `src/gen/` (block, carve, world, region, assemble, level, preview), the editor's
Logic tab, `src/content/blocks/` (entrances added).

## What was built

- [x] `entrance` point item (`block.ts`): a block you can walk onto needs one; it must be within
      `carve.entranceEdgeTiles` of the edge, on open ground. Scenarios don't use them.
- [x] Editor: Entrance tool on the Logic tab (blocks only), drawn as a green arrow pointing in.
- [x] Playing a block deploys you at its entrances, facing in (`preview.ts`). Random levels deploy
      you at the bottom row's south-facing entrances (`level.ts`); none: the old strip spawns.
- [x] Campaign seams: `BoardTiles.entrance` marks ground within `carve.entranceReach` of an
      entrance; `cheapestLine` crosses walkable ground there for `entranceCost` (0) and anywhere
      else for `closedCost` (3), so seams run through entrances and along water, rocks, walls.
- [x] Crossings through an entrance are marked; `openCrossings` (world.ts) keeps only those,
      opening a level's widest crossing where it would otherwise be unreachable (a warning in
      the world viewer).
- [x] Levels renumbered by how you reach them through the kept crossings, so each level touches
      an earlier one (the default "everything before it is held" always gives an entry).
- [x] Blocks' capture points kept and required (`objective: true`), seeded thinning so none are
      closer than `carve.captureSpacingBlocks` blocks (`world.captures`); unreachable ones go.
      The automatic key position (`key-position.ts`) is removed.
- [x] All official blocks got entrances: road ends where a block has roads, else the middle of
      each walkable side; the start block opens south. The all-water lake has none (nothing to
      walk onto).
- [x] `CAMPAIGN_VERSION` 4 (old campaigns are dropped: their levels no longer match) and
      `GENERATED_MAP_REV` 2 on generated maps (old saved battles are dropped).
- [x] Tests: entrance validation, spawning at entrances, ways through entrances (over 80% of
      crossings marked, every level reachable in order), capture spacing, no key position.

## Notes from implementation

- Across 12 seeds: level counts are about what they were (pacing unchanged); about 90% of the
  ways between levels go through an entrance, 0–4 per world are opened by [D173].
- Flags per level (entries, exits, block capture points): 2–11. Only the crossroads and base
  yard starter blocks have capture points, so how many you see depends on the board.
- To make [D173] rarer: more entrances on blocks, or a larger `entranceReach`.

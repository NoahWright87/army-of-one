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

## After the first playtest ([D174]–[D176])

The first campaign on this build was a step backwards: a level whose only flag was its exit, a few
steps from the entry (won in 16 s without a fight), and capture points right beside the spawn.
Causes: removing the key position left 92 of 234 levels with a single flag; only two starter blocks
had capture points; nothing kept capture points from entries; ways in and out snapped to one
block's entrances and bunched. Fixes:

- [x] Every official block you can stand on got a capture point near its middle; the world keeps a
      seeded selection: none within 2 blocks of another, none within 12 tiles of a way or the HQ
      flag. Levels with one flag or fewer: 92 → 1 (of ~230); median flags to take: 5.
- [x] A level whose ways are all within 20 tiles joins a neighbour; two ways of one level within
      12 tiles keep only the one to the earlier level (the "east" entry that sat by the start one).
      Levels with a flag within 8 tiles of an entry: 14 → 1.
- [x] Test: no flag at your feet (under 2% of levels), every level's farthest flag at least 15
      tiles in, capture points away from ways.
- [x] Seed tag (`src/ui/hud/seed-tag.ts`): on in preview builds.
- Pacing bots (seeds 11, 42, normal, 3 levels): 4 of 6 won, as before; battles run longer (more
  flags to take).
- Levels aren't forced 3 across: each band of block rows is split into pieces of about
  `carve.levelBlocks` (10) blocks of walkable ground; an 8-wide board usually gives 2–4.

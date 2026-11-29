# PHASE22: Big blocks

Owner session 2026-11 ([D163]–[D170]). The map editor makes blocks bigger than one level slot
(15 × 15 tiles): 1 to 4 slots each way. This phase makes the level generator use them.

**Owns:** `src/gen/` (grow, edges, transform, carve, region, level, world, block, a new
`big.ts`), the editor's size picker and edge fits (`src/ui/editor/`, `src/app/editor-main.ts`).

## The approach

Big blocks are placed whole while a board grows, then **cut into 15 × 15 slices**. Everything
after growing (carving levels, cutting paths, budgets, building maps) already works per slot, so
it keeps working on slices.

- **Slices keep things whole.** Each item goes to the slice holding its middle (a rally point to
  its squad's home slice, a lever to its gate's, a wall or cover with a firing surface to its
  raised ground's) and keeps its full size, even where it hangs over the next slice. Nothing is
  cut in half; code that reads items per slot uses board coordinates.
- **One prefix per big block.** All slices of a big block share one id prefix, so a lever in one
  slice still opens the gate in another, and a squad is one squad.
- **Squads once.** A squad and all its rally points live in its home slice: its units are bought
  once.
- **Budget by area** ([D169]) falls out of it: each slice gets one slot's share.

## Tasks

- [x] `transform.ts`: turn and flip any width × height (the 8 orientations swap width and height
      on quarter turns).
- [x] `edges.ts`: sides of any length; a long side is matched 15 tiles at a time.
- [x] `block.ts`: sizes are 1–4 slots each way (`validateBlock`); `maxCount` (max copies per map,
      default 999, [D167]).
- [x] `big.ts`: `slotsOf(block)`, `sliceBlock(block)` (the rules above).
- [x] `grow.ts`: HQ and start (may be big) → big blocks, biggest first, at seeded spots where
      every outside edge matches → 1 × 1 fill as before. Max copies respected everywhere.
      Repairs clear small neighbours first; a whole big block only when nothing else can be
      cleared ([D170]). Seams inside a big block aren't judged.
- [x] `carve.ts`: after carving, each big block's walkable ground joins the level holding most of
      it ([D168]).
- [x] `level.ts` / `region.ts`: one prefix per big block; items that overhang a slice are read in
      board coordinates (`boardTiles`, `connect`, `clipBlock`).
- [x] Editor: sizes 1–4 × 1–4 slots enabled; slot lines drawn; edge fits per 15-tile piece; edge
      presets only for 1 × 1; "Max copies" on the File tab.
- [x] Tests: orientation of rectangles, slicing (ids, squads, levers, overhang), big blocks
      placed first and never overlapping, max copies, a big block in one level, budget by area,
      determinism.

## Notes from implementation

- Boards made only of 1 × 1 blocks come out exactly as before (same seed → same world): the HQ's
  column is still drawn before its block, so the random sequence didn't move.
- Big blocks keep going in a size until none fits (or max copies is hit). With the default
  (999), a big all-grass block can cover most of a board: in a probe, a plain 2 × 2 grass block
  took 450 of 480 slots. That's the designer's call ([D166]); set max copies to keep a block rare.
- Repairs clear small neighbours first; a big block is cleared whole, and only when it's the only
  thing boxing a slot in.
- Things that hang over a slice edge are read in board coordinates in `boardTiles`, `connect`
  (both blocking and removing on cut tiles) and `clipBlock`. `assembleMap` already placed items
  by offset, so overhang just works there.
- `orientedSlot(g)` (grow.ts) is what board views draw: a big block's slice, turned, before cuts.
- The editor's Play lays a big block out as its slots (`preview.ts`).
- Edge fits for big blocks count 15-tile pieces and show each side's tightest piece; edge presets
  are only for 1 × 1 blocks.

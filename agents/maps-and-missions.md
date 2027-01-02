# Maps, missions, the editor

**Four kinds of map:** hand-made missions (`src/content/maps/`), **scenarios** drawn in the editor
(`src/content/scenarios/`, HQ areas in `src/content/hq/`), **blocks** that random levels and campaigns
are stitched from (`src/content/blocks/`), and arena maps (`src/content/arenas/`).

- **A mission goes one way, and up is forward.** Contact within seconds. Breach is the template;
  no turrets in new ones.
- **What the owner drew stays as drawn.** Change what you must and tell them what you changed.
- **When the owner sends a map's JSON back, it replaces the file** (boot camp:
  `src/content/scenarios/boot-camp.json`, then run its test). Blocks go one per file, listed in
  `src/content/blocks/index.ts`.
- **`npm run gen:buildings` overwrites** the house, street, warehouse and depot blocks. Change the floor
  plans or the tool, not those files.
- **Changed a layout?** Raise `MapDef.rev`. → [determinism](determinism.md)
- **Blocks join where their edge tiles match,** heights included. Where a cliff is the only way on, a ramp gets
  cut (`src/gen/heights.ts`). Every block you can walk onto needs an entrance.
- **Heights are painted** (the editor's Height tab), apart from the kind of ground. Keep roads level: vehicles
  can't climb. Try them on `?mission=sniper-range&go=1`.
- **Mounted guns** are an item in the editor (`gun`) and `mountedGuns` in a hand-made map; a squad member with
  `gun: '<id>'` starts on it. All three are at the HQ's outdoor range: `?mission=hq-vehicles&go=1`.
- **Prefer general over made for one map.** Late squads, triggers, countdowns and fire zones work for any
  mission: look in `MapDef` and `SquadDef` (`src/sim/world/map.ts`) before adding something.

**Boot camp** is a scenario: open it at `?scene=editor&open=boot-camp`. Sarge's lines are *cues* placed on
the map and played by `src/app/course.ts`, so layout and words change together. Its enemies
use Easy's AI (`TRAINING_TUNING`); everyone's stats are the real game's. The old course
(`?mission=basic-training&go=1`) is on its way out.

**Real battles** (`docs/history/`): laid out from maps and records, smaller than life, one battle per
mission, with a briefing and preset loadouts. The history file lists sources and liberties taken. Every
photo needs an entry in `src/content/credits.ts` and a look for [symbols](no-nazis.md).

**The HQ** is one base of several maps, edge to edge. A road leaving one must meet the next one's.

**The WW2 campaign** is one board of the missions' own tiles (`src/content/campaigns.ts`): say where each goes and
which roads and rivers cross the country between. South is up, as in the landings. A mission no campaign lists
shows up as a skirmish.

**Starting over lives on the campaign maps**, not in the HQ, which only picks the campaign. A won battle
replays as a skirmish: it never changes the campaign. Restarting clears saved runs but not best times.

**The random campaign** is carved out of one big board, so a level's way out is the next one's way in.

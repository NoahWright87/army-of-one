# PHASE26 — Fire

Two fire classes and the fire they bring ([D222]–[D226]).

## Tasks

- [x] Heat grid: adds up to a maximum, dies down by ground, spreads by flammability and pays for it.
- [x] Bushes, crates, sandbags and drums feed it and are used up; burnt bush hides nobody.
- [x] Soldiers catch fire; turrets, bunkers and vehicles are scorched.
- [x] Tanks stamp it out; rain and snow kill it.
- [x] Molotov and Flamethrower: sim, recording and echoes, AI, auto-aim, touch, HUD, role cards.
- [x] Embers from existing blasts; oil drums; firelight in fog, rain and snow.
- [x] AI runs out of fire and walks round it.
- [x] Placeholder drawing and sounds; `?mission=fire-range&go=1`.

## Notes from implementation

- Fire is sim state, not recorded: echoes replay their throws and sprays, and the fire follows
  from those (hashed rolls on tick and cell, no randomness). So killing the thrower earlier, or
  dousing a fire with a tank, changes what burns later.
- Both weapons throw globs of burning fuel (`src/sim/entities/fire-glob.ts`), which light only what
  they land on or hit. A glob's flight time is fixed, so its speed is what decides how far it goes.
- Only objects make new heat, and they run out, so every fire ends.
- Fire hurts turrets, bunkers and bridge charges only when our side lit it, like rockets.
- Arena, 6 v 6 against riflemen in town and indoors: both classes lose nearly every fight, as six
  Grenadiers do (six Shotgunners too, bar 25 % indoors). They are specialists; not tuned further.
- The soldier figures reuse the Grenadier's and Bazooka's; the drum is a placeholder image.
- The flames' look is in `fire-layer.ts`; nothing there affects play.

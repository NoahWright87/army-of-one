# PHASE25 — Arrivals

How reinforcements reach the battlefield ([D210]–[D215]). Before this, the HQ showed boats,
trucks and parachutes, but battles only ever used parachutes (only mission 5 and the HQ had a
`transport`), and everyone landed on the exact same spot.

## Tasks

- [x] Remove map rotation (the old screen-fitting idea; owner: rip it out).
- [x] `SpawnPointDef.arrival`: kind, entry line, width, spawn / vehicle / disembark gaps;
      `transport` stays as mission 5's authored form and reads as road / beach.
- [x] Pure spot layout (`src/sim/world/arrivals.ts`): planned spread order, drop circle, lanes,
      landing places; never off walkable ground.
- [x] Pure schedule (`src/timeline/arrivals.ts`): rides, seats front to back, vehicle slots,
      echoes fixed; the owner's [D211] example as a test.
- [x] Records carry the arrival ticket (`SoldierRecord.arrival`); the live soldier spawns at its
      spot and takes control when off the ride.
- [x] Rendering: one ride per batch, passengers hop off in seat order, the ride leaves after its
      last seat; parachutes and run-ins land at their spots.
- [x] Respawn screen: vehicles greyed out where they can't arrive ("Not available for airdrop";
      Tank at a beach).
- [x] Editor: an entrance's settings (type, width, gaps) and its entry line.
- [x] Campaign spawns come from blocks' entrances (with their settings); a captured exit uses
      its entrance's settings; parachute fallback only where a level has no entrance.
- [x] Retire the `objective` item.
- [x] An official block with a beach entrance.

## Notes from implementation

- **Hand-built maps are unchanged.** A spawn point without `arrival` (Breach, basic training,
  the HQ) keeps everyone on its exact spot and no ticket, so scripted lives and basic training
  play as before. Mission 5's `transport` spawns read as road/beach with width 0 (rides and
  seats, no spreading). Generated levels (campaign, `gen-`, Play a block) always set `arrival`.
- **Where things live.** Spot layout and defaults: `src/sim/world/arrivals.ts` (`arrivalOf`,
  `arrivalSpot`, `spreadIndex`, `canArriveAs`); schedule: `src/timeline/arrivals.ts`
  (`planArrival`), used by `deriveSpawnOptions` (infantry) and `optionForRole` (the picked role,
  `Game.arrivalFor`); the sim places the live soldier with `arrivalPlacement`
  (`src/sim/world/spawn-points.ts`): their spot, or the nearest open ground within 3 nav cells,
  or the spawn point. Tuning: `ARRIVAL` in `tuning.ts`.
- **Records.** `SoldierRecord.arrival` / `InProgressLife.arrival` / `LiveSpec.arrival` (all
  additive; older saves have none and count as a ride of their own at their spawn tick).
  Echoes still spawn at their recorded first waypoint, so nothing recorded moves.
- **Drawing.** `ridePose` / `ticketPose` in `src/render/run-in.ts`; the battle scene draws one
  truck/boat per ride (`SessionDriver.rides`) and the live soldier from `liveArrival`. During
  the countdown arrivals run on the countdown's clock, so a 0:00 deploy still shows the boat
  coming in. Known: the shoreline art is drawn over the boat (depth), as in the HQ drill.
- **A drawn line ends where the ride stops**, and passengers step out ahead of that
  (`ARRIVAL.stepOutM`); with no line the ride stops `dropBackM` short of the spawn point.
- **Campaign spawns.** `region.ts` looks up the block entrance nearest each crossing (within
  `carve.entranceReach` + 1) and copies its settings; a captured exit keeps the type, width and
  gaps but comes in from behind (our side), not along the entrance's line. The old `approach`
  run-in paths were never drawn and are gone.
- **Objectives.** The editor no longer offers the objective piece; existing blocks keep theirs
  (Play a block / `gen-` levels still read the first one), so nothing old breaks.
- **Official blocks.** The river mouth's west entrance is a beach landing (boats from the sea
  onto the sand); the road checkpoint's entrances are roads; the open field's are run-ins.
  Generated map revision unchanged: no entrance moved.
- **Not done.** Multiplayer companions use the option's infantry ticket even when the other
  player picks a vehicle; the respawn timeline still shows the infantry entry time for a
  vehicle (the vehicle's own slot is used when deploying).

- Replays (results card, shared `#replay=` links) draw arrivals too: `ArrivalSprites`
  (`src/render/phaser/arrival-sprites.ts`, shared with the battle scene) fed by
  `recordedArrivals` (`src/render/recorded-arrivals.ts`) from the run's soldier records. Most
  soldiers enter at 0:00, so their boat / truck / parachute comes in during the lead-in, before
  the tape begins: the replay opens with a short pre-roll that holds the world at 0:00 (those
  soldiers hidden) while they come in. The replay camera frames soldiers on their way in.

# PHASE25 — Arrivals

How reinforcements reach the battlefield ([D210]–[D215]). Before this, the HQ showed boats,
trucks and parachutes, but battles only ever used parachutes (only mission 5 and the HQ had a
`transport`), and everyone landed on the exact same spot.

## Tasks

- [ ] Remove map rotation (the old screen-fitting idea; owner: rip it out).
- [ ] `SpawnPointDef.arrival`: kind, entry line, width, spawn / vehicle / disembark gaps;
      `transport` stays as mission 5's authored form and reads as road / beach.
- [ ] Pure spot layout (`src/sim/world/arrivals.ts`): planned spread order, drop circle, lanes,
      landing places; never off walkable ground.
- [ ] Pure schedule (`src/timeline/arrivals.ts`): rides, seats front to back, vehicle slots,
      echoes fixed; the owner's [D211] example as a test.
- [ ] Records carry the arrival ticket (`SoldierRecord.arrival`); the live soldier spawns at its
      spot and takes control when off the ride.
- [ ] Rendering: one ride per batch, passengers hop off in seat order, the ride leaves after its
      last seat; parachutes and run-ins land at their spots.
- [ ] Respawn screen: vehicles greyed out where they can't arrive ("Not available for airdrop";
      Tank at a beach).
- [ ] Editor: an entrance's settings (type, width, gaps) and its entry line.
- [ ] Campaign spawns come from blocks' entrances (with their settings); a captured exit uses
      its entrance's settings; parachute fallback only where a level has no entrance.
- [ ] Retire the `objective` item.
- [ ] An official block with a beach entrance.

## Notes from implementation

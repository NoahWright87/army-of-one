# Normandy: Utah Beach, 6 June 1944

The first mission laid out from a real battle ([D255]). Map: `src/content/maps/normandy.ts`, play it
at `?mission=normandy&go=1`. Up the screen is inland (west), so right is north.

## Why Utah

It is the American beach with paratroopers dropped straight behind it, whose job was the ends of
the very roads the landing needed. So one map holds the beach, the drop and the link-up.

## What is real

| On the map | In 1944 |
|---|---|
| Two beaches, Uncle Red and Tare Green | The two landing beaches of the day, south and north of Exit 2 (the boats came in about 2,000 yards south of the plan) |
| Three concrete bunkers in a sea wall, trenches, mortars, a command post, mines | Strongpoint WN5 at la Madeleine: a casemate with a 5 cm gun at its south end, open gun pits, a mortar pit, a command bunker, a low masonry sea wall |
| Rows of stakes, tank traps, Belgian gates | The rows of obstacles on the sand (hedgehogs, slanted stakes, "Element C") |
| Gaps in the sea wall; steel gates across the road that open once WN5 falls | Engineers blew gaps in the wall, and the two Belgian gates at the mouth of Exit 2 |
| A flooded belt with two causeways and a marsh track | The Germans flooded the fields behind the dunes; only narrow causeways crossed them, and two regiments waded |
| A muddy ford and a wrecked tank halfway along Exit 2 | The culvert was blown and covered by an anti-tank gun; a knocked-out swimming tank was pushed off the road |
| Pouppeville and Houdienville at the inland ends | Pouppeville (Exit 1) is where airborne and seaborne troops first met |
| Very wide parachute scatter | Only 10 of 81 planes found Drop Zone C |
| Four howitzers in an L of trench, machine guns at their backs, a manor beyond a lane | The battery at Brécourt Manor, attacked by a handful of the 101st: three guns facing the beach, one facing north |
| The last objective: the crossroads at Sainte-Marie-du-Mont | Taken by the 101st as the 4th Division came in from the beach. The division's lead regiment ended the day a few miles further, near les Forges |

## What is not

- **Scale.** About 73 m × 131 m stands for several kilometres. Distances and field sizes are squeezed.
- **How hard it is.** The real Utah was the lightest of the American beaches (the 4th Division lost
  197 men). The fire here is closer to Omaha's, because that is the scene the owner asked for.
- **The flak.** Light anti-aircraft guns were found further inland (the battery at
  St-Martin-de-Varreville). They stand right behind the bunkers here, as asked for.
- **Machine guns**: one in each bunker. WN5 had more weapons, of more kinds.
- **The howitzers** shoot like any other gun turret; they don't shell the beach.
- **The buildings** are invented; only where they stand follows the maps. So is the order of battle.
- The four objectives can be done in any order, and all are needed.

## Sources

- US Army official history, *Utah Beach to Cherbourg* (1948), chapters 1–3 and maps V, 6 and 8:
  <https://www.ibiblio.org/hyperwar/USA/USA-A-Utah/>
- WN5 plan and inventory: <https://atlantikwall.co.uk/location/wn05-la-madeleine-plage-utah-beach>
- Brécourt: <https://en.wikipedia.org/wiki/Br%C3%A9court_Manor_assault>,
  <https://warfarehistorynetwork.com/article/screaming-eagles-at-brecourt-manor/>
- <https://en.wikipedia.org/wiki/Utah_Beach>

The maps themselves are not in the repo; only what was read off them.

## Doing another battle

1. Find the staff map and one good account; list the five or six things people remember.
2. Squeeze them into 50 tiles or so of width, contact within seconds of every spawn.
3. Paint the ground with a function (`groundAt`) and `scenarioContent`; place the rest in code.
4. Missing pictures: add them to `src/content/props.ts` (`where: 'battlefield'`); a gun can wear one
   with `TurretDef.prop`.
5. Test it like `src/sim/__tests__/normandy.test.ts`: reachable, under fire in time, can be won.

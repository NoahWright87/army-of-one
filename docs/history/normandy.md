# Normandy (Utah Beach, 6 June 1944)

The first mission laid out from a real battle ([D255]). Map: `src/content/maps/normandy.ts`, play it
at `?mission=normandy&go=1`. Up the screen is inland (west), so right is north.

## Why Utah

It is the American beach with paratroopers dropped straight behind it, whose job was the ends of
the very roads the landing needed. So one map holds the beach, the drop and the link-up.

## What is real

| On the map | In 1944 |
|---|---|
| Two beaches, Uncle Red and Tare Green | The two landing beaches of the day, south and north of Exit 2 (the boats came in about 2,000 yards south of the plan) |
| Three concrete bunkers in the sea wall, trenches, mortars, a command post, mines | Strongpoint WN5 at la Madeleine: a casemate with a 5 cm gun at its south end, open gun pits, a mortar pit, a command bunker |
| Rows of stakes, tank traps, Belgian gates | The rows of obstacles on the sand (hedgehogs, slanted stakes, "Element C") |
| No way through the sea wall until you blow one; steel gates across the road that open once WN5 falls | Engineers blew gaps in the wall, and the two Belgian gates at the mouth of Exit 2 |
| A flooded belt with two causeways and a marsh track | The Germans flooded the fields behind the dunes; only narrow causeways crossed them, and two regiments waded |
| A muddy ford and a wrecked tank halfway along Exit 2 | The culvert was blown and covered by an anti-tank gun; a knocked-out swimming tank was pushed off the road |
| A few mines on the sand, beside the obstacles; minefields in the dunes and on Exit 1 | "Only a few mines were found on the beach, attached to the obstacles" (the official history). The minefields were in the dunes and by the strongpoints |
| Pouppeville and Houdienville at the inland ends | Pouppeville (Exit 1) is where airborne and seaborne troops first met |
| A wide drop into empty fields beyond the town, and a walk to the fight | Drop Zone C lay in open fields inland of Sainte-Marie-du-Mont; only 10 of 81 planes found it |
| Four howitzers in an L of trench, machine guns at their backs, a manor beyond a lane | The battery at Brécourt Manor, attacked by a handful of the 101st: three guns facing the beach, one facing north |
| The last objective: the crossroads at Sainte-Marie-du-Mont | Taken by the 101st as the 4th Division came in from the beach. The division's lead regiment ended the day a few miles further, near les Forges |

## What is not

- **Scale.** What lies where, and in which order, follows the maps. The distances don't:

  | | Real, about | Here |
  |---|---|---|
  | Each landing beach, side to side | 900 m | 73 m (both: 145 m) |
  | Sand to cross, by the tide | next to nothing to 730 m | 37 m |
  | Flooded belt | 1.5–3 km | 58 m |
  | Beach to Sainte-Marie-du-Mont | 5 km | 220 m |

  So the beaches are about a twelfth of their real width and the way inland about a twentieth. A
  machine gun here reaches about 26 m, not hundreds: 37 m of sand is as deep as the bunkers can
  cover. The fights are 50 m or more apart, out of sight and mostly out of earshot of each other.
- **The sea wall** has five sandbag stretches with oil drums behind them, so that a few shots open a
  gap (owner's call). The rest is concrete, as it was.
- **How hard it is.** The real Utah was the lightest of the American beaches (the 4th Division lost
  197 men). The fire here is closer to Omaha's, because that is the scene the owner asked for.
- **The flak.** Light anti-aircraft guns were found further inland (the battery at
  St-Martin-de-Varreville). They stand right behind the bunkers here, as asked for.
- **Machine guns**: one soldier with one in each bunker. WN5 had more weapons, of more kinds.
- **The flak and the howitzers** don't shoot. They are there to be destroyed; their crews fight.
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
2. Leave room: 50 m or more between fights. Empty ground is cheap, soldiers and bullets aren't.
   Paratroopers land in open fields with nobody in sight.
3. Paint the ground with a function (`groundAt`) and `scenarioContent`; place the rest in code.
4. Missing pictures: add them to `src/content/props.ts` (`where: 'battlefield'`); a thing
   to blow up can wear one with `ObjectiveDef.prop`. No turrets: a Machine Gunner in a squad with
   `hold`, and a `fireZone` for ground it keeps raking.
5. Test it like `src/sim/__tests__/normandy.test.ts`: reachable, under fire in time, can be won.

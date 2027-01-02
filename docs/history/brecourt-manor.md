# Brécourt Manor (behind Utah Beach, 6 June 1944)

Map: `src/content/maps/brecourt.ts`, play it at `?mission=brecourt&go=1`. Up the screen is south, so
left is east, toward the beach.

Four howitzers were shelling the men coming off Utah Beach. At about 08:30, some seven hours after the
jump, Lieutenant Richard Winters was sent with whoever could be found to silence them: about a dozen men
at first, some twenty in all by the end. It is the small attack that did it: machine guns kept the
garrison's heads down while the others took one gun after another along the trench.

## What is real

| On the map | In 1944 |
|---|---|
| Four howitzers joined by a trench that bends, in an L: three facing east, one north | The same, 10.5 cm guns; the trenches zigzagged from pit to pit |
| They fire over your head until you wreck them | They were firing at Utah Beach and the causeway off it |
| You start at one end and work along | The guns were taken in order, one to four |
| Hedgerows all round; an open field behind, with machine guns across it | The field was ringed by hedgerows, and machine guns (four of them) protected the guns |
| Two grenades wreck a gun | A block of TNT down the barrel, set off with a grenade |
| Dog Company runs in once you hold the first gun | Men kept joining. Lieutenant Speirs brought some of D Company, who took the last gun |
| A lane at the far end, and the manor beyond it | The same |
| Houses at the near edge | Le Grand Chemin, where the battalion had gathered |
| It ends with the fourth gun | With the guns wrecked they withdrew. Tanks from the beach came later and met no resistance |

## What is not

- **Parachutes at 08:30.** The jump was in the night, all over the countryside, and the men walked to this
  fight. Here you land close by, so that it starts at once.
- **The scale.** The field is about 60 m across, and every distance is squeezed the same way.
- **How many.** About 30 Germans here; the sources say 50 or 60.
- **Who was in the manor.** One source has heavy machine-gun fire from it, the other says no Germans held
  it. Here there is a gun at its gate, and men come out of it once two howitzers are gone.
- **Where exactly** the hedges, gateways, machine guns and buildings stood, and what the manor looks like.
- **The bazooka** isn't in either account.
- **The map** of the area's guns found at the second howitzer, the most valuable thing they brought back, is
  left out.

## Sources

- <https://en.wikipedia.org/wiki/Br%C3%A9court_Manor_assault>
- <https://warfarehistorynetwork.com/article/screaming-eagles-at-brecourt-manor/>

They disagree on numbers, on the German unit and on who was in the manor.

## Doing another battle

1. Find the staff map and one good account; list the five or six things people remember.
2. Leave room between fights, out of sight and earshot of each other. Empty ground is cheap, soldiers and
   bullets aren't. But contact should come within seconds of landing.
3. Paint the ground with a function (`groundAt`) and `scenarioContent`; place the rest in code.
4. Missing pictures: add them to `src/content/props.ts` (`where: 'battlefield'`); a thing
   to blow up can wear one with `ObjectiveDef.prop`. No turrets: a Machine Gunner in a squad with
   `hold`, and a `fireZone` for ground it keeps raking.
5. Test it like `src/sim/__tests__/brecourt.test.ts`: reachable, under fire in time, can be won.

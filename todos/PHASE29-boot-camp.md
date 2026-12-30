# PHASE29 — Boot camp: basic training for the six classes

Rulings [D304], [D305], [D306]–[D310]; open questions [Q84]–[Q87]. New players get this course; the old one is
still at `?mission=basic-training` ([Q85]).

## Tasks

- [x] Course as one scenario file: `src/content/scenarios/boot-camp.json` (`?mission=boot-camp&go=1`).
- [x] Sarge's lines as `cue` items on the map; doors opened by targets, a flag or a dead squad.
- [x] All of it in the scenario editor (Logic tab), playable from there.
- [x] Armored targets, burnable trees.
- [x] Tests of the way through (no bot fights) (`src/sim/__tests__/boot-camp.test.ts`, `src/app/course.test.ts`).
- [ ] Owner's tweaks; then make it the first visit's mission and delete the old one ([Q85]).
- [ ] Join the road to the larger HQ map.
- [ ] Loadouts unlocking over time in the HQ.

## Tweaking it

`?scene=editor&open=boot-camp` (or File → templates → Boot camp). On the Logic tab a **cue** is a
line of Sarge's: when it plays (walk in, linger, get hurt, die, respawn, shoot, or something happens),
what he says, where he stands, the arrows and painted key, and the class to suggest on the next
respawn. A gate's inspector says what opens it. **Play** tries it; copy or download the JSON to hand
it back, then it replaces the file above.

## Notes from implementation

- `CourseDirector` (`src/app/course.ts`) plays any scenario's cues; nothing in it knows this course.
  A cue's painted key and arrows light up only once he gets to it, and go out at its `until`.
- `training: true` on a scenario: money is no object and nothing is saved.
- **Second round (owner played it).** Machine Gunners in bunkers instead of turrets: squads that `hold`
  with a `fireZone` ([D256]), both now set per squad in the editor (Enemies tab). They sit past their
  range, so a hit does ~10 instead of 14. A gunner must stand right at his slit or it eats his bullets.
  The zone has to include the ground where the gun's range ends, not just the trench.
- The grenade target is lit through the fog (a cue's `light`). The far one is 10.6 tiles from the bags
  behind a 0.25-tile slit: braced takes 1.9 s, holding fire unbraced 2–5 s, tapping 2.7 s.
- A `spray` cue is for firing without bracing; `of` makes it wait for its lesson.
- **Third round (owner played it).** No sprint in the trench: Sarge says cover keeps you safe, and a
  `shoot` cue gets angrier the longer you fire at the bunkers. New order: trench, hallway, Heavy, bunker.
- Hallway: a grenade does at most 90 to a soldier's 100, so it takes two (echoes throw theirs again).
  A gunner more than 0.45 tiles from his sandbags isn't dug in and stops being deadly; the editor puts a
  squad's soldier 0.35 tiles east of its marker.
- A cue's `as` limits it to one class; a `die` cue's `offer` suggests its class every time, so the hallway
  alternates Support and Infantry. A lit `stepOut` sign also shows the hand (`src/ui/coach/pointer.ts`).
- **Fourth round (owner played it).** No oil drum: two shields and two grenades clear the hallway.
  Sarge's death and respawn lines take turns (`from` / `to` on a cue), and the class he suggests is
  already picked on the card (`CourseDirector.onSuggest`). Chain link fences north of the trench; Sarge
  says how to climb out.
- Recon comes right after the first flag (that flag is the respawn, so nobody runs the road twice). The
  target is 18 tiles from the window: a rifle's bullets do nothing past 17, and real walls stop grenades.
  The hallway got a dogleg, or a Recon would shoot the gunners from the yard, out of their range.
- The end: bunker, a switch behind it, then the camp (a machine gun, two in the brush, four about the
  huts). Headless, one soldier never clears it, nine who just walk in and shoot always do. Its last gate
  opens when the three `camp-*` squads are dead.
- "Play again" starts a course over (`CourseDirector.restart`): Infantry, nothing unlocked.
- The camp made the map 26 tiles wider on its west side; `boot-camp.test.ts` counts x from the old edge.
- Sarge's second and third lines used to be dropped as stale while he was still on the first one.
- Fog, every battle: a bush no longer hides itself, only what's past it (`groundVisibility`).
- The course's other squad is SMGs: riflemen throw frag grenades, which killed newcomers.
- The last house has a boarded wooden front so fire opens it, and spans the field so nobody can hide
  behind it. With brick there, the squad sat out the fire in a corner and the door never opened.
- Shared files touched: `damage.ts`, `shots.ts`, `fire.ts`, `map.ts`, `block.ts`, `assemble.ts`,
  `tuning.ts`, `loadouts.ts`, `main.ts`, the editor.
- **Fifth round (owner edited it).** Walls and bushes are painted Concrete Wall and Bush tiles (four thin
  walls are left as pieces: the slit of the far target and the hallway's dogleg). Painting over a bush or
  trench piece now removes it.
- The editor was slow because every pan or zoom frame drew the whole map again. Now those frames only
  slide pictures with CSS (`slideFrame` in `editor-view.ts`): the last sharp frame over a coarse one of the
  whole map. It's drawn sharp again when the view rests.
- Painting was slow for the same reason, not because of the blending: each tile drew a 16×16 patch of
  ground and the whole screen again, rebuilt the side panel and saved the whole map. Now only the tiles
  near the brush are drawn (`drawPatch`, `ScenarioGroundCache.changed`), the panel waits for the end of
  the stroke and the draft is saved after a pause.
- The editor can duplicate a piece (**D**: settings included, one step along) and resize stamps (Size ×).
- First visits go to this course. Finishing it offers "Report to HQ", with Play again beside it.
- Whether a fight is fair or fun is the owner's call, not bots' (2026-12): the camp and hallway tests
  only check that beating the soldiers opens the gate.
- **Sixth round (the owner's own layout).** His file, with Sarge's lines and the north added; nothing of his was
  moved, and `cue-4`'s first line is now said on the way to the flag. Notes above about the old layout are history.
- The north's squads all have `arrives: flag-yard-2`. There from the start, the house and trench fights would
  wake them and the trucks would be on their rounds for nobody. New: `BlockGroup.arrives` (reserve +
  `reinforce`), set per squad in the editor's Enemies tab.
- New on a cue: `by` (an NPC says it), `one` (one line at random), and `of` / `until` take a piece of cover
  or a squad. A drum in the middle (`cover-2`) stands for the whole row: they go up together.
- A cue's `stand` without an `until` lets Sarge come along again once you leave its area.
- Grenades failed at the barriers for two reasons: a half wall's 15 % roll, and the target itself, which bounced
  a perfect throw back against the wall for 192 of its 200 HP. Now one good throw does it.
- Right after the barrels blow, sprinting through the fire costs most of your health and walking kills you;
  after about 12 seconds it's out. Sarge's lines count on that.
- `garden-wall-*` keeps the patrolling truck off the lawn (vehicles take the quickest way, [D266]).
- "TANKS!" was shouted for any vehicle that arrived; now only for tanks.
- **Seventh round (owner played it).** Range order: open targets → "more west, behind the concrete" → a grenade
  and a Molotov → "one left, step out, come back as Recon" (before the climb) → ladder. It works either way
  round. The second concrete row is gone, the four targets there have 100 HP like the rest (were 200), and
  the back one (`target-1`) stands half a tile nearer, so a Molotov reaches it.
- New on a cue: `of` and `until` can list several things (all of them), any moment can have an `of`, and
  two moments: `throw` (you threw something) and `empty` (your gun ran dry). An `event` cue is silent
  once its `until` is done. New floor sign: `reload`.
- Infantry's kit and the ladder slide are game-wide: [D307], [D308].
- **Eighth round.** Off the range, Sarge runs ahead with arrows to the door, then north into the hall. The hall is
  grass, with a bush in front of a slit into the house's middle room. Sarge offers quiet (Recon: bush, slit,
  silenced pistol) or loud (shield, then shotgun). Five riflemen inside, not seven close-quarters men. The slit
  fills the wall (1 tile deep) so nobody can stand in it, and `cqc-2`'s patrol stays off it: guards who walked right
  up to it found you in the bush. New floor sign: `swap`.
  The house's squads have the new `noGrenades` order (editor: a checkbox on the squad), or one comes through the slit.
- **Ninth round.** The trench's guns were placed facing away from it, and a fire zone only swept where they faced:
  they face it now, and a gun facing away from its zone sweeps the zone's middle (any map). `mg-4` holds its post.
- The house has four guards (`cqc-1`…`cqc-4`, one each) who hold their posts, so a Recon echo's recorded shots
  still hit when later soldiers make a noise. Roaming guards had moved by then.
- New cue moment `saved`: someone you lost lives (or, with `as`, someone of that class can be resumed). Sarge says so
  and the respawn view points at them. In the house: shield, shotgun, pick up whoever was saved, Recon at the
  window inside the door, Infantry with something to throw.
- **Tenth round.** The side door is now a two-soldier plan Sarge walks you through: at the lever, step out and come
  back as a Heavy; gun set up (`mg-set`), step out, back to whoever is at the lever; gun ready, open the door; dead,
  back on the gun. `mg-1`…`mg-4` have `noGrenades`.
- New on a cue: moments `brace` (you've set up here) and `echoSet` (an earlier soldier of yours is set up here),
  `who` (a `saved` cue points at whoever ended their life at that other cue, each time), `not` (not for this class),
  and `of` / `until` can name another cue ("he's said that").
- The marker to go in at glows for as long as the respawn view is open. It used to go dark once it was selected
  or when the timeline redrew, and never lit before the first flag.
- Back on the gun, you wait until the door opens at the time it did before: as long as the first soldier dawdled
  at the lever.
- **Eleventh round (played through in a browser).** Without a `saved` cue the respawn view points at the newest flag: it
  used to point at anyone lost and saved since, rooms back. A cue's floor sign shows only to the class it's for. In
  the house, the shotgun lines follow a lost Shield, however many lives that took.
- **Twelfth round (the owner's answers).** New cue moment `prone` (you lie down here; angrier line by line), used at the
  perch; `to` now also limits a `stay` cue. The perch paints the brace control. The Recon opens the house door and a
  shield goes in to save them; anyone waiting outside is told to hold until the door opens. The gunner is told to keep
  firing blind, and after a while to step out and mop up as the other soldier (or a new shotgunner). Dying past the
  barrels gets you heckled for being slow; getting singed tells you health comes back.
- By design: the Molotov is the backup for a missed grenade. The friendly guard's art comes later.

# PHASE29 — Boot camp: basic training for the six classes

Rulings [D268], [D269]; open questions [Q84]–[Q87]. The old basic training is untouched and still
what new players get ([Q85]).

## Tasks

- [x] Course as one scenario file: `src/content/scenarios/boot-camp.json` (`?mission=boot-camp&go=1`).
- [x] Sarge's lines as `cue` items on the map; doors opened by targets, a flag or a dead squad.
- [x] All of it in the scenario editor (Logic tab), playable from there.
- [x] Armored targets, burnable trees.
- [x] Naive-player tests (`src/sim/__tests__/boot-camp.test.ts`, `src/app/course.test.ts`).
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

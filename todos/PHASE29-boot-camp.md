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
line of Sarge's: when it plays (walk in, linger, get hurt, die, respawn, or something happens),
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
- The course's squads are SMGs, plus those bunkers: riflemen throw frag grenades, which killed newcomers.
- The last house has a boarded wooden front so fire opens it, and spans the field so nobody can hide
  behind it. With brick there, the squad sat out the fire in a corner and the door never opened.
- Shared files touched: `damage.ts`, `shots.ts`, `fire.ts`, `map.ts`, `block.ts`, `assemble.ts`,
  `tuning.ts`, `loadouts.ts`, `main.ts`, the editor.

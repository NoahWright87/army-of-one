# PHASE29 — Boot camp: basic training for the six classes

Rulings [D255], [D256]; open questions [Q84]–[Q87]. The old basic training is untouched and still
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
- Enemies here are SMGs only: riflemen throw frag grenades, which killed newcomers.
- The last house has a boarded wooden front so fire opens it, and spans the field so nobody can hide
  behind it. With brick there, the squad sat out the fire in a corner and the door never opened.
- Shared files touched: `damage.ts`, `shots.ts`, `fire.ts`, `map.ts`, `block.ts`, `assemble.ts`,
  `tuning.ts`, `loadouts.ts`, `main.ts`, the editor.

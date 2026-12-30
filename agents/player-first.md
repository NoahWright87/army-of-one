# The player comes first

What matters most in this repo is how it feels to a real player: someone coming in cold, not a perfect
user, and not you.

- **They won't read much.** A few words, at a glance, while something shoots at them. If a feature
  needs a paragraph, it isn't done.
- **They want fun, fast.** Every app on their phone competes for their attention. Never make them
  wait, wander or guess.
- **Make it hard to mess up by accident.** If they walk at a ladder, they climb it. Dying because the
  controls were fussy isn't difficulty.
- **Hand them the winning move and let them play it out.** Teach with the game itself: a station that
  can only be passed one way beats any tooltip. Rails are fine if it feels like they're doing it.
- **Text on screen costs them the action.** Prefer an icon, a color or a soldier's shout.

## Judging a flow

- Play it as that person: no teleporting, no scripting around problems, no perfect aim. Where would
  they hesitate, miss the point or die for no reason? Say what you saw, and what you didn't test.
- Say it, then stop: the owner decides if it's fun or fair. You can't lose this game, respawns are
  endless, so "can a bot win this?" is rarely the question.
- For guided content, add a headless "naive player" test that does only the obvious thing
  (`src/sim/__tests__/boot-camp.test.ts`).

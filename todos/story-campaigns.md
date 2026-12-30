# Story campaigns, veterans and spawn timers

What the owner and an agent agreed on in 2026-12. Not built. The work is split up in GitHub issues,
starting at [#111](https://github.com/NoahWright87/army-of-one/issues/111). Delete a part once it's built.

- **Story campaigns on a world map, beside the random ones.** You pick where to fight from pins on
  a world map. Only a few are open at first (the D-Day missions); winning opens more, and in time whole
  new fronts. You don't have to finish a front to open the next. Each mission has a briefing, and
  uniforms, flags and preset loadouts based on the real battle. Random campaigns stay and work the same
  way, without briefings and history; terrain, props, soldiers and guns made for the story make them
  better too. The HQ's campaign table offers the WW2 campaign or a random one, others later (bugs or
  aliens, an invaded California). One of each can be in progress at once.
- **Winning unlocks things.** A mission you've won in the campaign can be played as a skirmish, with
  any colors, loadouts and flag. Gear you come across in the campaign becomes available for your own
  classes. A setting tucked away where few will look unlocks everything, for testing.
- **Armies look the part, but vaguely.** Red uniforms and lots of high-capacity SMGs for the Soviets,
  green uniforms and strong rifles for the US in Europe, more flamethrowers in the Pacific. Flags are
  recognizable, not exact, the US one included (solid blue, a red stripe, a white star, say). See [no-nazis](../agents/no-nazis.md).
- **Veterans.** Everyone alive when you win joins that front's roster and can be deployed by name in
  later missions; tapping a class shows the top one or two, with more behind them. They keep the gear
  they had. They gain experience for what they did, damage taken from enemies included (it counts less
  than damage dealt), and get promoted. Levels give small boosts to everything about the soldier: health,
  speed, reload time, vision and so on. Never damage: that's the gun. Bigger perks come later. Dead
  when you win is dead for good. Veterans don't move between fronts. They cost nothing and wait for the
  same timers as anyone else. Random campaigns have them too, instead of reserves. Don't guard
  much against farming experience: it ruins your grades.
- **The level-up screen shows everybody.** An MVP is featured; every other survivor is a bar filling
  up with a name and rank, however long the list; the fallen follow with grey bars.
- **Grades are for bragging.** A letter per mission, against a "par". What counts is how many
  soldiers you spawned in total, not how many died; time may count the same way. The exact rules are still
  open. A won campaign mission can't be replayed for a better grade. The map shows your best, perhaps
  with its replay; finishing a campaign shows a report with every grade.
- **Spawn timers replace money.** Each class has its own timer at each spawn point: common Infantry
  is as good as always ready, stronger classes take longer, vehicles longest. Units don't pile up: once
  ready, a class stays at one until you use it. Spawn points set their own timers and who can come (a highway
  brings vehicles faster; a factory makes tanks and no soldiers). Usually timers start fresh on a new map
  (no tanks in the first minute) and ready at a captured point; a mission or an entry point can say
  otherwise. Rides still group infantry. Money, income, bounties and tech points go, in random
  campaigns too.
- **How the timers look.** A spawn point's letter sits on the timeline at its earliest entry. A
  class that's ready says NOW; one that isn't has a grey radial fill and "+00:05", and can still be
  picked: the timeline slides to when it would arrive and an arrow shows where.
- **Survival, and no losing.** Holding something until a timer runs out can be a mission's goal or a step
  in one (capture a point, hold it, and then tanks arrive or new entry points open). If what you're
  defending falls, that's like dying: you respawn or take over an echo and prevent it. There is no
  losing, only degrees of winning. This is one general system of "when this, then that", which the map
  editor should eventually be able to edit.
- **Enemies can get reinforcements** where a mission asks for it, by the same timer rules as you. They and the
  autopilot prefer the units with long timers. In "hold" missions they start close, keep coming, look for
  fights and join each other's. Taking or destroying where they come from speeds up the countdown or wins
  early.

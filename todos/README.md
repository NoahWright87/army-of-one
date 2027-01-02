# What's next

New work usually starts from a [GitHub issue](https://github.com/NoahWright87/army-of-one/issues). This
page holds what has no issue. Delete a line when it's done.

Bigger plans: story campaigns, veterans and cooldowns
([#111](https://github.com/NoahWright87/army-of-one/issues/111)) and
[everything drawn from 3D](3d-art.md).

## Ready to pick up

**Campaign**
- Veterans for two players, and for the autopilot, which never sends any.
- Red arrows into the levels you can attack; a skippable animation of what changed after a win.
- A report after each level and one for the whole campaign that fits one screen (#131), real time played included.
- The level panel in plain words instead of block counts and budgets.

**Respawn view**
- Watching *is* resolving: only offer what the replay has reached, so "History shifted" can go.
- Play backwards; jump far ahead without a hitch; captures on the scrub bar; a phone pass (pinch zoom,
  card placement).
- A soldier who stepped out looks the same as one who was saved.

**Battle**
- Show where a hit came from.
- Enemies choose stances (#46), and use levers and gates.
- Walls muffle sound. Soldiers taking cover from fire they can't place.
- Grenades and mortar shells ignore painted heights, and flames mostly do.
- Vehicles find their way as if they were as wide as a soldier.
- The timeline doesn't show it when enemies retake a flag.
- Gear that's planned but not built: `PLANNED_EQUIPMENT` in `src/content/loadouts.ts`.
- A hospital flag that speeds up healing.

**HQ and boot camp**
- Remove the old basic training; show the new course on the HQ's board.
- Loadouts that open up over time.

**Results and sharing**
- Accuracy, and slowing down for big moments in the replay.
- Short links, a weekly campaign on one seed, leaderboards, playing alongside someone else's echoes.
  Share links exist but are hidden (`?share=1`).

## For the owner to decide

Each works today as a first guess, so nothing is waiting.

- Should roads lead out of the ranges on foot, or only the EXIT button?
- A lying soldier is drawn twice as long as he can be hit. OK?
- Do loadouts shape the enemy's side too (#90)? For now some Riflemen carry grenades.
- Should campaign levels have armored targets that only explosives hurt, like boot camp's?
- Omaha's 88s don't fire. Should they?
- Two rockets kill a tank at Pegasus Bridge, far more elsewhere. Is the bazooka too weak?
- Can you sneak right up to touching someone? Now they notice you just before.
- Should the AI look for high ground? It only uses it when it's there. Its Snipers and Scouts don't get
  Recon's senses either.
- Do trenches stay a thing of their own, or does a painted ditch replace them?
- Should the enemies' plans know you can come over a wall? For now they only climb to get somewhere.
- Who aims for the head? For now Snipers do, and everyone else for the body.
- Speech in the world: font, sizes and timings, in `?scene=textlab`.
- Sharing: can you take over another player's soldiers, and does everyone start a weekly campaign equal?

## Known and accepted

- Closing the page hard can lose the last few seconds.
- Soldiers killed with a dev key aren't killed again in replays, so they come back as O's.
- The pacing bots never go back to a saved soldier, so their numbers are worse than a player's.
- Bots and old tests still use some features no mission does any more, such as traffic.

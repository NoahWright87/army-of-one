# Classes, weapons, vehicles, enemies

Mostly traps: things that look right and aren't.

**A loadout is a role id.** The player's soldiers have ids like `kit:recon/sniper/pistol/ghillie/boots`,
vehicles `kit:tank/lightCannon/light`. So never write `roleId === 'tank'`: use `baseRole`, `lookRole`,
`hasGear`, `roleDef` (`src/content/roles.ts`), `vehicleOf` and `driveOf`. Enemies, the arena and
autoplay still use the plain roles, so your bug won't show there.

**A veteran is a role id with a tag:** `kit:tank/cannon/heavy@3.2.17.42` (level, rank, name, number), so recordings
and replays carry their boosts. Never compare role ids or look for one in `map.roles` without `recruitId` or
`rosterKey`. Boosts go through `veteranBoost`, never on damage. Who joins and what they earn:
`src/timeline/veterans.ts`.

**Guns have variants.** An LMG is still `mg` to the sim. Get its numbers from
`gunStats(tuning, gun, roleId)` or `shellStats`, never from `tuning.mg` directly.

**One rule for armor, one for sight, one for cover.** Everything that takes damage goes through
`src/sim/combat/armor.ts`; what anyone sees, player's fog and AI alike, through
`src/sim/world/vision.ts`; cover and hiding places multiply what's there. Add to the rule, don't make
an exception for one unit.

**A new weapon** needs a row in `armor.pierce` and `loadout.weaponSpeed`, and the weapon lab's
`OTHER_WEAPONS` if it isn't a gun.

**Height is one question to ask, not rects to check.** `src/sim/world/elevation.ts` knows how high a place
is (painted heights, hills, towers); `terrainClear` says whether land hides two people from each other.
Sight, bullets, blasts and auto-aim all ask it. A painted step down or up of one is climbed (not in heavy
armor, not by vehicle), more is a wall.

**Climbing cover is on purpose, and dangerous** (`src/sim/world/cover-climb.ts`). People also walk into cover
to hide behind it and slide along it, so it takes a straight push for a while, and shooting calls it off.
The AI climbs only where its path does, and paths pay dearly for it. Cover that must hold people in needs
`noClimbing` on the map.

**Headshots are the head you see.** Any gun, both sides. Where head and body are is measured on the 3D model
(`src/sim/entities/head.ts`), so after changing a pose or helmet run `npm run bake:soldiers -- --points`.
A sniper's shot in line with a foe skips partial cover, for players and echoes only: from enemies, no cover
would save you.

**Cooldowns count soldiers, not time.** A class can come to a spawn point again once enough others were
sent, from anywhere. Jumping around the timeline never changes that. Ask `cooldownLeft`
(`src/timeline/cooldowns.ts`). It counts in id order, so new soldiers' ids must go up in the order of
play. The first of each class takes half, and a captured point counts from when it was taken. Maps and spawn points can change their `cooldowns`; set `scale: 0` where they would only annoy.

**Sounds travel.** A test that makes a noise must run some ticks before anyone hears it.

**Player and AI inputs differ.** The player chooses stance, weapon and reload. The AI and scripted tests
are on automatic. Old scripted tests use `CLASSIC_TUNING`, which has no enemies.

**Enemies sense, they don't read minds.** They notice after a moment, know roughly where from, and can
be snuck up on. If an enemy reacts to something it couldn't have seen or heard, that's a bug. Give
squads a sensible `facing`: they don't see behind them. Mortars only shell what someone on their side
sees.

**Tuning the AI:** `npm run arena` plays set-ups where one side should win; run it before and after. Knobs
that look harmless alone can lose fights together, so try them combined. Spreading out usually costs
fights, because concentrated fire wins them, and what works outside often fails indoors.

**Starter gear only.** Lessons and missions can't count on anything a new player doesn't start with.

**When the owner sends JSON from the weapon lab** (`?scene=weapons` → Copy JSON): each entry in
`changes` is a path into `DEFAULT_TUNING`. Set it to `now`. If the number there isn't `was` any more,
ask.

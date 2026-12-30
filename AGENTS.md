# AGENTS.md

Guidance for AI coding agents (Claude, Codex, etc.) working in this repo. Humans are welcome too.

## What this is

**Army of One** is a top-down 2D browser shooter. You control one soldier per life. When you die,
your past lives replay as **echoes** alongside your next soldier. If a later soldier saves an
earlier one, that earlier soldier's lane ends in an **O**, and you can resume them at a later
respawn. Read these before doing anything substantial:

1. `army-of-one-product-design.html`: the product vision (authoritative for gameplay/UX intent).
2. `docs/DECISIONS.md`: the product owner's rulings on top of that doc. **Where they conflict,
   DECISIONS.md wins.**
3. `todos/README.md` and the phase doc you were assigned.

## Player experience comes first

The most important thing in this repo is how it feels to a real player. Design, build and test for
**the player coming in cold**: not a perfect user, and not you.

- **They won't read much.** A few words, at a glance, while something is shooting at them. If a
  feature needs a paragraph to be understood, it isn't done.
- **They want fun, fast.** Every app on their phone is competing for their attention. Get them to
  the good part quickly; never make them wait, wander or guess.
- **Hand them the winning move and let them play it out.** Teach with the game's own mechanics
  (a station that can only be passed one way beats any tooltip). Guided ("on rails") is fine as
  long as it feels like they're the one doing it.
- **Playtest as that player, honestly.** Don't teleport, script around problems, or play
  perfectly when judging a flow. Ask: how much did I have to steer vs. how much did the game lead
  me? Where would a newcomer hesitate, miss the point, or die "by accident"? Report what you saw,
  including what you didn't test.
- For guided content, back it with headless "naive player" tests that do only the obvious thing
  and assert the intended outcome (`src/sim/__tests__/basic-training.test.ts` is the pattern),
  plus a browser run of a bot that only follows what's on screen.

## Ground rules

- **Do not invent gameplay rules.** The product owner is opinionated. If a task needs a
  player-facing decision that isn't in DECISIONS.md or your phase doc, stop and ask. If you can't
  ask, implement the smallest reasonable version behind a clearly named tuning flag, then add the
  question to the "Open questions" section of `docs/DECISIONS.md` and mention it in your PR. Truly
  obvious things ("should bombs explode?") don't need asking.
- **Tuning numbers are not decisions.** Speeds, HP, radii, timings, etc. go in
  `src/content/tuning.ts` with a `// TUNE` comment. Pick something sensible and move on. No
  gameplay numbers hidden as constants in `src/sim/` (move strays into tuning when you touch
  them). Write distances in metres with `meters()` (`src/content/units.ts`: 1 m = 44 world
  units, a soldier is ~0.5 m across); the sim itself stays in world units.
- **Art, audio and copy are placeholders.** See "Placeholder content" below. Don't spend effort on polish.
- **No Nazi symbols, anywhere** ([D280]): not in art, flags, historical photos, maps or copy. Look at
  every picture before you commit it. Before anything that earns money, read [D281].
- **Stay inside your phase's file ownership.** Parallel phases (`PHASE03-a`, `PHASE03-b`, …)
  list the directories they own. If you must touch a shared file, keep the change minimal and
  call it out in your PR description.

## Architecture rules (non-negotiable)

- `src/sim/`, `src/timeline/`, `src/persistence/`, `src/contracts/` and `src/content/` are **pure TypeScript**. No imports from
  `phaser`, no DOM/`window`/`document`, no `Date.now()`, no `performance.now()`. (Persistence
  receives a storage interface; the browser `localStorage` adapter lives in `src/app/`.) This is
  enforced by ESLint `no-restricted-imports`/`no-restricted-globals`. The sim must run headless
  under Node (Vitest and `tools/` CLIs) and must survive a future move to a 3D renderer.
- **Battle time is an integer tick count** (`Tick`, 60 ticks per second, see
  `src/sim/core/time.ts`). Never accumulate floating-point seconds in sim logic.
- **The sim is deterministic.** The same initial state plus the same live inputs and the same
  recordings must produce the same result, tick for tick. No `Math.random()` in the sim. We avoid
  randomness entirely by recording outcomes (e.g. "fired from (25.2, 54.8) at 43.7°") rather than
  re-deriving them. If randomness is ever truly needed, use the seeded PRNG in
  `src/sim/core/rng.ts`. Iterate entities in stable (id) order. Don't iterate `Set`/`Map` built from
  unordered sources when order affects outcomes.
- **The renderer only reads sim state.** `src/render/` draws a read-only view of the world and turns
  device input into a `SoldierInput` per tick. The UI never mutates the sim directly.

## Directory map (target layout; grows phase by phase)

```
src/
  sim/            pure TS simulation (core/, world/, entities/, combat/, recording/, attempt/)
  timeline/       pure TS truth model: lanes, X/O, spawn options
  persistence/    pure TS save/load (versioned schema)
  contracts/      shared types used across modules (mission.ts)
  content/        maps, tuning.ts, strings.ts, asset manifest
  render/phaser/  Phaser scenes, renderer, input adapter
  ui/             DOM/SVG overlays (respawn timeline screen, HUD overlays)
  app/            bootstrap + game-flow state machine wiring everything together
tools/            Node CLIs (placeholder generators, headless sim / benchmark)
assets/placeholder/  generated placeholder PNG/WAV files
docs/             decisions and design notes
todos/            phase plans
```

## Placeholder content

The real art direction is **collectible miniatures on gold/silver bases, seen from straight above**
([D116]–[D121]). If you are drawing or generating that art, start at `docs/art/README.md`; the spec
is data in `src/content/miniatures.ts` and `npm run check:art` verifies it. Hooking it into the renderer
is `todos/PHASE16-miniatures.md`.

Everything a human or image/audio model will later replace must be easy to find:

- Placeholder files are named `PLACEHOLDER__<key>.<ext>` (e.g. `PLACEHOLDER__soldier_live.png`,
  `PLACEHOLDER__sfx_rifle_shot.wav`) and live in `assets/placeholder/`.
- Every asset has an entry in `src/content/assets.ts` (the manifest): key, file, kind, size,
  what it represents, a short **replacement brief** (a prompt-like description of the real
  asset), and `status: 'placeholder' | 'final'`. Code references assets **by key only**, never by path.
- Placeholders are produced by `npm run gen:placeholders` (scripts in `tools/`) so they can be
  regenerated. Generated files are committed.
- All player-facing text lives in `src/content/strings.ts`. No string literals shown to players
  anywhere else. Entries are marked placeholder until a human finalizes copy.

## Commands

(Created in PHASE01; keep this list current.)

```
npm install
npm run dev               # Vite dev server
npm run build             # typecheck + production build to dist/
npm run test              # Vitest (headless)
npm run lint              # ESLint + Prettier check (Markdown is not Prettier-formatted)
npm run lint:purity       # proves the pure-module lint rules still fire
npm run format            # Prettier write
npm run gen:placeholders  # regenerate placeholder PNG/WAV + assets/ASSETS.md + docs/art/PROPS.md
npm run gen:buildings     # floor plans -> src/content/blocks/{house,street,warehouse,depot,base-depot}*.json
npm run sim -- --ticks N  # headless sim CLI (tools/sim-cli.ts)
npm run sim -- --script breach-naive  # scripted scenario on mission-03, prints events (--list)
npm run sim -- --scenario rescue   # PHASE03-a: X → rescue → O → resume chain (also: chain, bench)
npm run sim -- --scenario economy  # PHASE11: plays autoplay lives, prints the money (--lives a,b --enemies)
npm run sim -- --scenario pacing  # PHASE16: bots brute-force campaign levels, print lives/time to win
                          # (--seeds 11,42 --levels 3 --difficulty easy,normal,hard --cap 120 --json)
npm run gen -- --seed N  # PHASE13-b: print a generated level (--budget B, --ground; --coverage N sweeps seeds)
npm run arena            # arena scenarios headless: win rates vs what should happen (--stats, --only,
                          # --tactics left|right|none, --ab: squad-tactics AI vs the old one; custom: --left rifleman:5 --right ...;
                          # --tac k=v,field.k=v: tactics knobs to try, comma-separated in one flag; --map file|id: an arena map)
npm run check:art                  # checks the miniature art in assets/miniatures/ (docs/art/; --sheets, --priority N, --require)
npm run render:soldiers            # 3D soldier -> sprite layers in art-source/soldiers/ (needs Chrome; docs/art/SOLDIER-LAB.md)
npm run bake:soldiers              # 3D soldier -> the game's sprites in assets/soldiers/ (needs Chrome; --only, --preview, --points: only re-measure muzzles, joints and heads)
npm run bench -- --echoes 25,50,100,200,400  # PHASE05-b army benchmark (mission-03; --hitscan: bullets off)
                          # (--life lo,hi bot life seconds, --naive = optimizations off, --json f)
```

In the browser: `/` is the HQ overview ([D255]–[D257]): one base drawn from above, the logo above it.
Basic training is on the left, the indoor range on the right, Mission Command, Records and the R&D Lab
down the middle and the outdoor range (long guns, vehicles) along the bottom ([D260]; signposts by road
exits label themselves, `exitSigns` in `src/app/area-main.ts`). The maps sit edge to edge with their roads;
walking into a road's entrance at a map edge crosses to the neighbour (`hqWalkTarget`). You click an area and fly into it with the campaign's camera flight (pages load in an
iframe, `&from=hq`, `hqFrame()`; `src/app/hq-main.ts`, `src/content/hq-areas.ts`). The areas' maps
are editor scenarios in `src/content/hq/` (in the editor's library), with **HQ stations**
(`src/content/hq-stations.ts`, editor Props tab) that open like signs. `?scene=hub&area=command|records|lab`
is a walk-around area (`src/app/area.ts`, `area-main.ts`; the truck ride is in `AreaDriver`), and
`?mission=hq-range&go=1` / `hq-vehicles` are the ranges (spawn screen, every class free, Respawn
button). Friendly NPCs (`src/content/npcs.ts`, drawn by `npc-pose.ts`) and named props are placeable
in the editor's Props tab. NPCs talk as you walk up ([D258]: `src/app/hq-chatter.ts`, lines
`npcsay.<context>.<n>` in strings.ts; an NPC near a station uses `npcsay.station.<id>.*`);
`src/app/hq-life.ts` draws the chatter, the troopers' classes, your flag and the orders board.
`?scene=hub&old=1` is the old PHASE18 HQ. `?scene=title` is the old title menu and the game flow (title →
respawn screen → lead-in → battle → …, PHASE04); `?mission=<id>` also goes to the game
(`&go=1`: straight in, with a "← HQ" button).
`/?scene=gallery` renders every entity/soldier state from a fixture (visual test page),
`/?scene=sandbox` is the old free-play battle, `/?screen=respawn&fixture=<name>` the respawn
screen dev page. Hotkeys: `` ` `` debug overlay, `F2` settings panel (display/debug options,
game flow, sim tuning; saved in localStorage), `F4` play the countdown overlay, `X` (or the pause card's Step out) leaves the live soldier alive, its lane ending in an O
(PHASE24, [D181]), `R` / `Space`
quick redeploy on the death beat or respawn screen (PHASE06-c; a fresh mission skips the empty
respawn screen). `Esc` / `P` (or the ⏸ button) pauses a live battle: no battle time passes, then a 3-2-1
resume; it also auto-pauses when the tab is hidden, the phone locks or the window loses focus
(`src/render/pause-model.ts`, `src/ui/hud/pause-overlay.ts`). Perf knobs: `display.renderScale`, `display.antialias`, `debug.maxCatchUpSteps`
(see `docs/perf.md`, PHASE06-c).

Dev tools (dev builds, or add `?dev=1` to any build, e.g. `vite preview`):

- `K` kills the live soldier; `[` / `]` sim speed ×0.25…×4; a DEV bar (top right) with Kill,
  Reset mission and Timeline JSON; `?debugTimeline=1` opens the raw lanes/observation panel.
- Autoplay plays scripted lives (`src/app/autoplay-lives.ts`) through the real flow:
  `?dev=1&autoplay=breach-slow,breach-snipe-die,breach-resume-win`. `name*N` repeats; `&fast=1` plays them
  headless (not drawn); `&autowait=1` waits for the scrubber before each deploy;
  `&continue=1` continues the save instead of starting over; `&autodelay=ms`. In the console:
  `__aoo.autoplay('breach-naive*3')`, `__aoo.lives` (list), `__aoo.kill()`, `__aoo.controller`.
- `&resolveWorker=0` runs the background resolve on the main thread instead of a Web Worker.
- Stress mode (PHASE05-b): `?stress=100` plays 100 seeded bot lives (`src/sim/bots/`) through
  chained attempts, then opens the respawn screen so you can play among them (`&stressSeed=n`
  for another army). It replaces the saved mission. The debug overlay shows sim/render ms,
  sprite count and soldiers by role; `__aoo.services.perf` has the same numbers. See
  `docs/perf.md`.
- Missions: mission-03 "Breach" (PHASE06-a) is the default mission ([D31]) and the template
  for new ones: mostly vertical, one direction, contact within seconds. mission-04 "Compound"
  (PHASE07-c, `?mission=mission-04`) is the indoor cover proof of concept ([D38]).
  Normandy ([D255], `?mission=normandy&go=1`, `src/content/maps/normandy.ts`) is the first mission from a
  real battle: `docs/history/normandy.md` has the sources, the liberties taken and how to do another.
  `ObjectiveDef.prop` gives a thing to blow up a picture of its own. `SquadDef.fireZone` ([D256]): ground
  its Machine Gunners rake while any of ours is on it; `heavyGuns` ([D299], [D300], `tuning.heavyGuns`) makes its MGs and
  Mortars see or reach further, less accurately. AI Mortars only shell what someone on their side sees (`spottedFor`). No turrets in new missions.
  Omaha Beach ([D270], `?mission=omaha&go=1`, `src/content/maps/omaha.ts`) is the first of the D-Day series:
  one battle a mission. `CoverDef.charge` is an explosive that opens wire without starting a fire,
  `SpawnArrival.onFoot` keeps vehicles off an entrance, `mist` in the map's doc is smoke.
  Pegasus Bridge ([D271]–[D273], `?mission=pegasus&go=1`, `src/content/maps/pegasus.ts`) shows how to
  bring enemies in later: `SquadDef.reserve` + `MapTrigger.reinforce`, `order: { kind: 'advance' }`,
  `SquadDef.objective` (must die to win), `hold` with `advance` (runs to a gun and digs in), and the `glider`
  arrival. `MapTrigger.say` ([D292])
  puts words over a thing on the map; `MapTrigger.unless` ([D293]) stops waves while a flag is ours.
  `flare: true` on a squad's member ([D294]) gives it an alarm flare (`src/sim/ai/flare-gun.ts`,
  `src/sim/world/flare.ts`), which `MapTrigger.when.flare` answers.
  `MapDef.boats` ([D295], `src/sim/entities/boat.ts`): a gunboat on a path, crewed by a squad whose soldiers
  ride at fixed deck spots (`SoldierState.deck`).
  `countdown` and `theyRetreat` on a trigger ([D296], `src/sim/world/retreat.ts`): a clock on the HUD, then the
  enemy leaves by `MapDef.exits`; a `reserve` squad with `team: 'player'` is help for us (`viewRole: 'ally'`).
  Preset loadouts ([D297]): `MapDef.roles` from `src/content/army-loadouts.ts`; without it a map uses the player's.
  Lost WebGL context: `src/app/graphics-recovery.ts` holds the battle, saves, waits, and reloads only if it stays lost.
  Briefings ([D268]): a mission with an entry in `src/content/briefings.ts` opens with one
  (`src/ui/briefing/`); pictures in `assets/briefing/`, a photo also needs an entry in `credits.ts`
  naming its file.
  The HQ's missions table (and the old HQ's skirmish sign) offers Continue / Start over ([D269], `missionsInProgress`); `&go=1&new=1` drops
  the saved run and starts fresh.
  mission-01/02 were removed; `?mission=` with any other id (or an old remembered pick) falls
  back to Breach, and old saves for removed missions are ignored. The title-screen picker only
  shows with more than one mission.
- Battle tape + one continuous view (PHASE19, `todos/PHASE19-tape.md`): every run records the
  whole world (`src/sim/tape/`); replays play the tape; runs are glued to it until the player
  takes control (`sim/tape/align.ts`). F2 → Game → `flow.inWorldRespawn` (on): dying turns the
  battle scene into the respawn view (`BattleScene.enterRespawn`, `src/render/time-clock.ts`,
  `src/ui/inworld/`): lettered chevrons on the timeline, circles on spawns and saved soldiers,
  time glides, deploying continues in the same scene (`adopt`). `__aoo.checkDrift()` re-simulates
  and reports the first difference with the tape. Share links are hidden (`?share=1`). Basic
  training uses it too (its coach points at the chevrons, the card's classes and DEPLOY).
- Which build is this? The HQ's **BUILD** sign (dev corner, next to DEV) shows version, commit,
  branch and build time (`vite.config.ts` stamps `__AOO_BUILD__`; `src/app/build-info.ts`).
- HUD and controls ([D260]–[D264]): bottom left your silhouette (health, rank and name), bottom middle
  the 💬 chat radial (`src/ui/hud/chat-radial.ts`, options in `chat-model.ts`; keyboard: hold **Q**),
  bottom right the gun in hand (tap or **R**: reload), the other one (tap, or **1** / **2**: swap) and
  the scope's eye. Rarely used things are actions on the pause card (`PauseOverlay.addAction`).
  Switches: `src/ui/hud/interact-hint.ts` (**E**, or tap the hint). Hold **G** / **T** to aim a throw.
  The player's inputs carry `autoReload: false` (no idle reload) and `aimingThrow` (no shooting).
- Minimap and echo forecast ([D267]): `src/timeline/forecast.ts` (pure: the next N seconds of each
  recording, and how the lane ends), drawn by `src/ui/minimap/` (corner map; `pause-map.ts` is the big
  one on the pause card) and `src/render/phaser/forecast-layer.ts` (on the ground, off by default).
  Look and sizes: `src/content/forecast.ts`.
- Settings ([D265]): players get a small screen from the pause card (`PlayerSettingsScreen`, rows in
  `main.ts`, `src/app/player-settings.ts`); everything else is the dev list on F2 (`SettingsPanel`).
- Stances and the weapon swap (PHASE20, [D160]): manual by default. **Z** (touch: tap the move
  stick) braces on cover / goes prone (Sniper) / deploys (Machine Gunner) / stands up. Nobody
  fires while settling or swapping. F2 → Controls has auto stance / auto weapon (the old
  stand-still behaviour, an "A" by the icon; the AI and scripted inputs are auto). Sim:
  `stepStance` in `src/sim/combat/guns.ts`, tuning `tuning.stance`/`brace`, the recorded `stance`
  action; UI: `src/ui/hud/loadout-hud.ts`, `src/render/input/loadout-controls.ts`.
- Cover and roles (PHASE07-c): partial cover is `map.cover` (materials in `tuning.cover`);
  roles are picked on the respawn screen (keys 1–9, then 0; since PHASE27 as six classes, below; PHASE24 added the free SMG, the Scout, the Engineer (2: sandbags; spots hidden mines), the Mortar (Z sets up, then lobs) and the Medic (regen aura), [D178]–[D186]; PHASE12-a added Sniper, Shield,
  Shotgunner and Bazooka; PHASE12-b the Gun truck and Tank). The Grenadier throws at the cursor;
  grenades, rockets and shells fire at once, then reload ([D159]). Guns have spread + recoil (`src/sim/combat/guns.ts`); the
  reticle grows with the current cone. The Machine Gunner deploys by choice ([D160]; auto mode mounts by standing still at cover).
- Enemies (PHASE07-d): maps' `squads` spawn AI soldiers (`src/sim/ai/brain.ts`, role
  personalities in `roles.ts`, `tuning.ai`). Dev autoplay runs without them unless `&enemies=1`;
  `&enemies=0` turns them off anywhere. Scripted tests use `CLASSIC_TUNING` (no enemies).
  Shift sprints (touch: RUN); no firing while sprinting ([D49]).
- Vehicles (PHASE12-b): roles 8/9 are the Gun truck and the Tank (`tuning.drive`, `tuning.shell`):
  compass controls, the vehicle turns first. One armor rule for everything
  (`src/sim/combat/armor.ts`, `tuning.armor`); cover breaks (`tuning.cover.materials` hp/armor).
  Mission 5 "Armored Push" (`?mission=mission-05`) is the long vehicle mission. No map uses
  traffic lanes any more ([D75]): enemy gun trucks patrol the roads. Role icons (placeholders)
  live in `src/content/role-icons.ts` and show on soldiers and the respawn screen.
- Economy (PHASE11): money is a function of battle time (`src/timeline/economy.ts`,
  `tuning.economy`, role `cost` in `roles.ts`). The respawn screen shows a money strip and what
  each spawn can spend; the HUD shows the balance. F2 → Sim tuning → `economy.enabled` turns it
  off.
- Classes and loadouts (PHASE27, [D227]–[D237], `todos/PHASE27-loadouts.md`): the player deploys
  six classes with a loadout. **A loadout is a role id** (`kit:recon/sniper/pistol/ghillie/boots`),
  so use `baseRole` / `lookRole` / `hasGear` / `roleDef` (`src/content/roles.ts`) instead of comparing
  `roleId` to a role name. Data and rules: `src/content/loadouts.ts` (`PLANNED_EQUIPMENT`: not built
  yet); numbers: `tuning.loadout`, `tuning.magazine`. The screen (`src/ui/loadout/`) opens from the
  campaign map (locked after the first attack) and the HQ's gun rack, skirmish and campaign signs; picks are in localStorage
  `army-of-one.loadouts.v1`. **R** reloads (or tap the weapon icon); hold **G** to aim a frag grenade,
  **T** a Molotov. An LMG, a revolver, a silenced pistol… is a **variant** of a basic gun
  (`tuning.loadout.variants`): the sim and recordings still say `mg` or `pistol`, so get a gun's
  numbers with `gunStats(tuning, gun, roleId)` (`src/content/gun-stats.ts`), never `tuning.mg`.
  A vehicle has one too ([D239]): `kit:tank/lightCannon/light` (`parseRig`; use `vehicleOf(id)`,
  `driveOf` and `shellStats`, never `roleId === 'tank'`), numbers in `tuning.loadout.vehicles`.
  Enemies, the editor, the arena, basic training, `?autoplay=` and `?stress=` use the old roles.
- Weapon lab ([D238]): the HQ's DEV sign, or `?scene=weapons`: every weapon on the range, its
  numbers changed live (`src/ui/weapon-lab/`; which numbers are whose: `weapon-lab-model.ts`), and
  **Copy JSON**. Changes are kept in localStorage (`army-of-one.weapon-stats.v1`) and count in every
  battle on that device except co-op ones and the arena. **When the owner sends that JSON:** each
  entry of `changes` is a path into `DEFAULT_TUNING` (`src/content/tuning.ts`), already in its units.
  Set it to `now`; if the number there isn't `was` any more, ask. A new weapon needs a row in
  `armor.pierce` and `loadout.weaponSpeed`; a non-gun one also in the lab's `OTHER_WEAPONS`.
- Twin-stick touch aiming (issue #79, [D216]–[D218], [D260], [D261]), the default touch scheme: aim
  stick bottom right (inner ring aims, outer fires, tap fires at the auto-aim target; sticks stay
  where you leave them), throw buttons in an arc beside it (`THROWABLES`), the 👁️ scope for Sniper/Mortar (drag anywhere to aim, the aim stick becomes FIRE, [D307]) with the cone mask (`SCOPE_RADIUS`); tuning in
  `src/content/touch.ts`, rules in `src/render/input/twin-aim.ts`, wiring in `touch-input.ts` /
  `src/ui/touch/touch-controls.ts`. Nothing new is recorded: it all becomes aim/fire/stance/swap.
- Sniping, high ground, senses ([D304]–[D307]): try them on `?mission=sniper-range&go=1`. A sniper shot in line
  with a foe skips partial cover, trenches and bushes (`marksman` in `src/sim/combat/shots.ts`; players and
  echoes only, [Q93]). Headshots are for every gun and both sides (`tuning.critical`, [D308]),
  where the picture has the head, and the body ([D313]: `headOf`, `bodyOf` in `src/sim/entities/head.ts`; places measured on the 3D model into
  `src/content/soldier-heads.json`: after changing a pose or helmet run `npm run bake:soldiers -- --points`). Height: `src/sim/world/elevation.ts`
  (`map.hills` you walk up, `map.raisedGround`), numbers in `tuning.elevation`; ask it, don't check rects. Noises
  travel (`carrySounds`, then `listen`, in `senses.ts`): a test that makes a noise must run some ticks before
  anyone hears it. Class sight and hearing: `tuning.loadout.classes`.
- Red reticle and grip ([D310]): `src/render/input/aim-cue.ts` (whom the next shot would hit, led for runners; the
  hold on them for mouse, stick and scope), numbers in `src/content/aim-assist.ts`. Uphill is slower: `climbSpeed`
  ([D309]). A recording must move the AI's aim the same as the live life did: use `moveFraction`.
- Painted heights ([D311]): `map.heights` (`src/sim/world/height-map.ts`, half steps, -2 to +3; `cliffsOf` is where
  they're too steep to walk). One-step cliffs are climbed (`ledge.ts`; not in heavy armor or by vehicle), higher ones are
  walls. `terrainClear` (`elevation.ts`) says whether land hides two people from each other: the AI, the fog
  (`SightFan.hidden`), auto-aim, bullets and blasts all ask it. Look: `src/render/terrain/relief.ts`, `src/content/relief.ts`.
  Paint them in the editor's Height tab ([D314]: `BlockDef.heights`). Blocks join only where heights match too
  ([D315]: a height is part of an edge's tile, `readProfile` in `src/gen/edges.ts`); cliffs too high to climb split
  ground for carving, and `connect` cuts ramps through them (`src/gen/heights.ts`).
  Try it on the sniper range. `MapDef.range` ([D312]) makes a map a practice range: free classes, a Respawn and a
  Loadouts button, and every deployment starts afresh.
- Fog of war and sight cones ([D219], [D220]): `src/sim/world/vision.ts` is what a soldier sees
  (50° clear, 90° dim and 20% further, `tuning.vision`; walls, cover, smoke and weather count), for
  the AI (`perceive` in `brain.ts`) and the player's fog alike. `src/render/fog/` keeps who sees what
  (`fog-model.ts`) and draws the dark (`fog-layer.ts`, look in `src/content/fog.ts`); only the battle
  scene uses it (the respawn view included), not replays, the arena or the HQ. F2 → Display → "Fog of war" turns the
  drawing off. The dark fades in slowly on a small CPU grid pinned to the world (`fog-grid.ts`,
  [D242]), looked at ~30 times a second; noises in the dark draw rings (`sound-ripples.ts`,
  `ripple-layer.ts`, `SOUND_RIPPLES` in `src/content/fog.ts`, [D243]); blasts off screen sound
  muffled when their wave arrives (`src/render/distant-sounds.ts`, [D245]). A map's enemies need a sensible `facing`: they no longer see behind them, and turn
  at `ai.turnDegreesPerSecond` ([D221]). Words the
  player must read on the floor go in the session's `beacons`.
- Controls (PHASE07-b): touch devices get on-screen controls + auto-aim by default; F2 → Controls
  switches scheme/auto-aim/auto-fire, touch aiming (tap-to-aim or stick, PHASE12-d) and
  auto-aim per role. Emulate a phone in Playwright with `devices['iPhone 13']`. PHASE18 [D158]:
  in tap mode, touching the reticle drags the aim, elsewhere is the move stick; while moving, a
  second finger aims there and fires while held (no fire button); `__aoo.touch` is the controls. Look reach / scope zoom per class:
  `src/content/camera.ts`.
- Sharing (PHASE12-e, [D79]): `src/app/share.ts` packs a run into `#replay=…` links (the save
  format, deflated); `src/app/replay-library.ts` keeps the last 3 wins per mission for the
  title screen's list. Open any `/#replay=…` link to watch it.
- Map editor (PHASE13-a, [D80]–[D88]; blocks and scenarios merged): the title screen's "Map
  editor" link, `?scene=editor` or `?scene=scenario` (no Phaser). One editor for **blocks** (pieces
  of random levels) and **scenarios** (`kind: 'scenario'`: a whole map of any size, starting
  spawns, no budget, never in the level pool). Mobile-friendly layer tabs: Ground (paint), Build
  (walls, gates, ladders, raised ground, cover), Props, Weather (mist coats, ground mist), Logic
  (spawn, capture, objective, lever), Enemies (squads: rally points + roster, [D92]/[D93];
  turrets, mines), File (type, name, size, edges, budget, problems, save/play, library, HQ /
  basic training templates). **Play** opens `?mission=editor-preview` (a block, at the budget
  slider's budget) or `?mission=scenario-preview` (a scenario, `src/gen/scenario.ts`); "← Editor"
  goes back. "My blocks & scenarios…" is the library (localStorage; official blocks in
  `src/content/blocks/`). Format: `src/gen/block.ts` (v4; old scenario layouts convert via
  `layoutToBlock` in `src/gen/scenario-layout.ts`); budget: `src/gen/budget.ts`. The editor
  sizes scenarios in tiles and blocks in whole 15×15 level slots, 1–4 each way ([D164]).
  Walls, cover, gates and ladders are drawn as lines (the drag sets the length, the thickness is
  fixed), props and practice targets are stamps at their game size, areas are drag-to-size
  (`src/ui/editor/piece-shapes.ts`, sizes in `src/content/editor-pieces.ts`).
- Big blocks (PHASE22, [D163]–[D170], `todos/PHASE22-big-blocks.md`): boards place the HQ and
  start, then big blocks biggest first, then 1 × 1 fill (`src/gen/grow.ts`); each block has
  `maxCount` (max copies per map, default no limit). After growing, big blocks sit on the board
  as 15×15 slices (`src/gen/big.ts`, `GrownCell.big`) sharing one id prefix; items keep their full
  size and may hang over a slice edge (read in board coordinates). Carving keeps a big block in
  one level (`carveBoard`'s `bigs`).
- Arrivals (PHASE25, [D210]–[D215], `todos/PHASE25-arrivals.md`): an entrance's inspector in the
  editor picks parachute (default) / run in / road / beach, a width and gaps, and an entry line.
  Spawn points carry it as `arrival`; rides seat 4 (truck) / 6 (boat), fill front to back and come
  a vehicle gap apart; spots spread in a planned order. No vehicles by parachute, no Tank by boat
  (greyed out on the respawn screen). Try it: `?mission=arrivals&go=1` (one spawn of each kind, no enemies, shoot the bunker to win), or Play the river mouth block (beach). Hand-built maps
  without `arrival` are unchanged.
- Ground and speed (issue #67, [D266]): `TERRAIN_SPEED` in `tuning.ts` is × speed per painted ground,
  on foot / on wheels / on tracks; `src/sim/world/ground.ts` reads it. `groundCost` makes the AI's
  vehicles drive the quickest way (`findPath`'s `extra`), not the shortest.
- Fire (PHASE26, [D222]–[D226], `todos/PHASE26-fire.md`): Molotov and Flamethrower; heat on a
  32-unit grid (`src/sim/world/fire.ts`, state in `fire-state.ts`, what the view and sight rules
  read in `fire-view.ts`), burning fuel in flight in `src/sim/entities/fire-glob.ts`, numbers in
  `tuning.fire` / `molotov` / `flame`. Oil drums are the
  `drum` cover material (`src/sim/entities/drum.ts`). Drawn by `src/render/phaser/fire-layer.ts`.
  Try it: `?mission=fire-range&go=1` (`&enemies=0` to just burn things).
- Real floor plans: `src/gen/floorplan.ts` turns a plan traced in feet (walls, doors, windows,
  furniture; `src/content/floorplans/*.json`) into ordinary block items (`tuning`:
  `BLOCK_TUNING.floorPlan`). Try it: `?mission=suburb&go=1` (`src/content/maps/suburb.ts`, three
  houses on a street, [Q81]). Don't commit the drawings themselves.
  `npm run gen:buildings` (`tools/gen-buildings.ts`) turns the plans into campaign blocks
  ([D248]–[D252]): lots with half a road along their edge (`house-*`, `street-*`, [D250]), `warehouse`, and `depot-*` / `base-depot-*`, 15-tile
  chunks of one hall whose open ends (`GXC…CXG`) only match each other. It overwrites those JSON
  files. Under a roof, a tile counts as walkable for carving unless solids fill half of it
  (`boardTiles`), so `src/gen/__tests__/buildings.test.ts` walks into every room.
- Props ([D251]): `src/content/props.ts` names every piece of furniture (size in feet, front at the
  picture's bottom edge, how it plays). A block's wall, cover or bush item takes `prop` and `facing`.
  Add one there, run `npm run gen:placeholders`: it makes the labelled placeholder and
  `docs/art/PROPS.md`, the list of models to find.
- Roofs ([D253]): `FogLayer.renderRoofs` draws them and cuts them open along our soldiers' sight;
  while you're under one, they're all off.
- Big maps stay quick ([D254], `docs/perf.md` → Neighborhoods): ask the grid about one place
  (`coverGrid(standingCover(world))`, `wallGrid(map.walls)`; `src/sim/world/rect-grid.ts`), never loop
  over every wall. Static art goes in `drawStatic` (skipped off screen by `static-cull.ts`), leafy
  shapes in `foliage-layer.ts` as pictures: Phaser re-cuts `Graphics` curves every frame. Enemies far
  from all our soldiers only `stroll`.
- Entrances and capture points (PHASE23, [D171]–[D173], `todos/PHASE23-entrances.md`): every
  walkable block has `entrance` points on its edges (Logic tab). Playing a block (and a random
  level's bottom row) deploys you there. In the campaign, seams are cut through entrances
  (`carve.entranceCost` / `closedCost`, `BoardTiles.entrance`), only crossings through an entrance
  are kept (`openCrossings` in `world.ts`; one is opened where a level would be cut off, with a
  warning), and levels are numbered by how you reach them. Blocks' capture points are kept, all
  required, no two within `carve.captureSpacingBlocks` blocks nor `carve.captureFromWayTiles` of a
  way in or out (`world.captures`); no key position. Most official blocks carry one ([D174]).
  Levels whose ways bunch are merged or thinned (`carve.minWaySpread`, `minWayGap`, [D175]).
- Block sets and export ([D177]): the campaign map's ⚙ panel picks Official / Official + mine /
  Only mine before the first attack (`CampaignState.blockSet`, `withBlockSet`, `campaignBlocks`);
  My blocks' **Export all** / **Import…** read and write `blocksToBundle` / `parseBundle`
  (`src/gen/block.ts`). To make a handed-over set official: split it into
  `src/content/blocks/<id>.json` and list them in its `index.ts`.
- Seed tag ([D176]): preview builds show the campaign seed and level under the pause button
  (`src/ui/hud/seed-tag.ts`; F2 → Debug → "Show seed"; `BuildInfo.preview` from `vite.config.ts`).
- Generated levels (PHASE13-b): `?mission=gen-<seed>` (or `gen-<seed>-<budget>`) stitches official
  + your valid blocks (`src/gen/level.ts`); the title screen's "Random mission" link and the
  editor's "Play a random level" pick a seed. `starter-*` blocks are placeholders.
- Campaign (PHASE13-d, [D106]–[D110]): the title screen's main button. `?scene=campaign` is the
  campaign map (`src/app/campaign-main.ts`, `src/ui/campaign/`); state is `src/gen/campaign.ts`
  (one campaign in localStorage). Levels are carved by terrain (`src/gen/carve.ts`); crossings
  between them are spawns (from held ground) and objectives (into the rest), see
  `src/gen/region.ts`. Attack opens
  `?mission=world-<seed>-<level>-<budget>-h<held…>&from=campaign` (`h`: neighbours held).
  The camera moves from the board to the battle's spawn view without rotating ([D107]).
  "Back to the campaign" ends the replay and zooms out. Maps never rotate (old `-r` ids are dropped). Your saved blocks are only used with `pool=mine`.
  PHASE14 ([D116]–[D126]): one level at a time (the active level, Resume only); money,
  income and reserves (survivors as free spawns, by class) carry over
  (`src/gen/campaign-result.ts`, `applyLevelSettings` in `src/app/campaign-storage.ts`); level
  tags (Elite enemies, Income+) and enemy funds that grow with battle time.
  PHASE16 ([D127]–[D135]): shorter levels (`carve.levelBlocks`), a level is won by a majority of
  its exits (`map.objectiveGroups`), regeneration (`soldier.regen`), and Easy/Normal/Hard per
  campaign (`src/content/difficulty.ts`, picked on the campaign map before the first attack).
  [D136]: only exits are capture points (`carve.extraCapturePoints`; ingress points in
  `src/gen/ingress.ts` are off), many weaker enemies (`ai.enemyHpScale`/`enemyDamageScale`),
  exits guarded (`carve.exitGuardWeight`, `exitHoldRadius`).
  PHASE17 ([D137]–[D145]): enemies rush when they outnumber you and flee when outnumbered,
  heal and regroup (`tuning.ai`); a level is won by every exit + a key position (entries you
  hold start green) or by killing every enemy (`map.winByKillAll`); flag/helmet icons on the
  HUD; walled bases are breached into play (`breachPockets`); tech points (hidden, buy
  nothing since [D230]); soldiers' bullets fly (`tuning.bullets`, `stepBullets`), slow
  and weaken past their range and land ([D146]); near misses alert the AI, who lay down covering
  fire (`ai.suppress*`).
  PHASE21 ([D161], `todos/PHASE21-senses.md`): enemies react to hits and near misses after a
  short delay and only know the direction (`ai.hurtReactSeconds`, `nearMissReactSeconds`,
  `nearMissBearingError`); they hear gunfire, impacts, blasts and cries (`tuning.senses`,
  `src/sim/ai/senses.ts`) and gain *heat* that fades: enough wakes sleepers, sends idle
  soldiers to look, alarms the squad; the view carries an alert level (`SoldierView.alert`) and the chatter says what they notice (`bark.uneasy/contact/alarm/whoa/standDown`). Distances in tuning are metres (`src/content/units.ts`).
- Basic training (PHASE18, [D155], [D156]): the old course, now only at
  `?mission=basic-training&go=1`. The very first visit to `/` goes to boot camp, below (localStorage
  `aoo:bt:sent`; clear it to be sent again). After that `/` is the HQ. `?scene=hub` opens the HQ.
  It uses the real game's stats ([D157]): fix a station by level design or a real stat tweak,
  never tutorial-only tuning.
- Boot camp (PHASE29, [D269], `todos/PHASE29-boot-camp.md`): the new basic training,
  `?mission=boot-camp&go=1`, opened by the HQ's training sign and a player's first visit ([Q85]). It is a scenario file
  (`src/content/scenarios/boot-camp.json`) edited at `?scene=editor&open=boot-camp`: Sarge's lines are
  `cue` items, a gate's `opens` rule says what opens it (targets, a flag, a dead squad). Any scenario
  can use both; `src/app/course.ts` plays them. A cue can be an NPC's (`by`), say one line of several (`one`), point at a soldier to go back to (`saved` + `who`)
  and wait for things (`of`, `until`: one or several, cover and squads too); a squad's `arrives` keeps it off the map until its rule. **When the owner sends its JSON back**, it replaces
  the file; then run `boot-camp.test.ts`.
- Map revisions: bump `MapDef.rev` when a layout change would break old recordings; saves from
  another revision are dropped on boot instead of replayed.
- Words in the world (PHASE18, [D147]–[D152]): `?scene=textlab` (also linked from the arena) to
  try signposts, speech markup and soldiers' chatter, and tune the look. Code in
  `src/render/worldtext/`, tuning in `src/content/world-text.ts`, names in
  `src/content/soldier-names.ts`, lines in strings.ts (`bark.*`, `sign.*`). Chatter runs in every
  battle (F2 → Display turns it off); it is not recorded.
- Soldier lab: `?scene=soldier-lab` (dev nav in the arena and text lab): the posable 3D soldier that
  sprites are rendered from, its gear and its sprite layers (`docs/art/SOLDIER-LAB.md`). three.js is
  only loaded there. Other people's work we use is listed in `src/content/credits.ts`.
- 3D soldiers in battle ([Q78], `docs/art/SOLDIER-LAB.md` → In the game): F2 → Soldiers. What is baked
  and who wears what: `src/content/soldier-pack.ts`; drawing: `src/render/soldier-pack/`. Rebake after
  changing a pose, gear or action. Vehicles: `src/content/vehicle-pack.ts`, models in
  `src/render/soldier3d/vehicles.ts`. Falls (a recorded ragdoll) and body parts:
  `src/content/soldier-deaths.ts`. What's left (strafing, better models, props): `todos/PHASE28-3d-art.md`.
- Dev arena (PHASE17, [D142]): the title screen's "Dev" link, or `?scene=arena`: soldiers per
  side by role, HUMAN / CPU presets, barrier buttons (each kind off / left / right / both halves,
  at fixed mirrored spots), GO, 🔁 auto-repeat with a running tally, and 20 headless fights for
  win rates
  (`src/gen/arena.ts`). It also has terrain layouts (woods, rubble, trenches, town, indoors, roads and mud;
  `src/gen/arena-terrain.ts`; [D209]: or an **arena map** drawn in the editor, `kind: 'arena'`,
  `ArenaConfig.map`, `src/gen/arena-doc.ts`; the layouts open there as templates, ✏️ in the arena,
  "Fight on it in the arena" in the editor; official ones in `src/content/arenas/`), a large field, minefields (💣), a per-side ⛺ dig in and 🧠 squad
  tactics (the default AI since [D201], `src/sim/ai/tactics.ts`, `tuning.ai.tactics`; the button switches a side to the old AI,
  [Q73]), a per-side 🌡 that draws that team's heat map, written by the battle and fading ([D202], `src/sim/ai/field.ts`, `tuning.ai.tactics.field`; soldiers take the least exposed way, back off past their courage or hunker down, and look into danger they sense, [D203];
  red danger and blue opportunity in stripes; rings on picked spots), a 🎛 Tuning tab that changes the tactics AI's numbers (heat map, cover and concealment as multipliers ([D208], `placeVisibility`), per-role auras, courage, spots, out of combat; distances in metres) live, for one side or both (`src/ui/arena/tuning-tab.ts`, `ArenaConfig.tune`, `retuneArenaWorld`; [D206], [D207]), and a 🧪 Scenario menu of set-ups where one side should win (`src/gen/arena-scenarios.ts`;
  `npm run arena` plays them all; findings in `docs/ai-arena-report.md`). No arena-only AI: both squads share an X of 9 rally points (corners,
  arm midpoints, middle) and each soldier starts at a random one on its half. The AI can drive either side (`SquadDef.team`, `SquadDef.skill`).
  Spawn points carry an `arrival` (PHASE25): new soldiers and echoes come in by parachute, on
  foot, by truck or by boat during the lead-in (`src/render/run-in.ts`, drawn by the battle scene).
- World map generator (PHASE13-c): `?scene=world[&seed=N]` (title-screen link). The whole board
  (`src/gen/world.ts`), regenerate at will (R, ◀ ▶), click a block or level for details, a budget
  slider, a sketch and **Playtest** (`?mission=world-<seed>-<level>[-<budget>]`). Overlays are
  checkboxes; "Block connections…" opens the graph ([D104]).
- Tile matching ([D101]–[D103]): blocks join where their edge tiles match (exact types, ±1
  place; `src/gen/edges.ts`); boards grow from the HQ and the start in turns, and a path is cut
  where needed (`src/gen/grow.ts`). Rocks and Concrete Wall tiles are solid.
- Results (PHASE07-a): winning shows the results card over a full-mission replay (scene
  `replay`). Quickest way there: `?dev=1&autoplay=breach-slow,breach-rescue,breach-resume,breach-win&fast=1`. Breach autoplay: `?dev=1&autoplay=breach-slow,breach-rescue,breach-resume,breach-win`
  (rescue → O → resume → forward capture → win from the Forward Post), or `breach-solo` (one
  life); `breach-capture&fast=1` captures the Forward Post, then deploy at it yourself. More
  stories (gate interruption, mines, make it worse) are listed in `src/app/autoplay-lives.ts`.

Before pushing: `npm run lint && npm run lint:purity && npm run test && npm run build` must pass.

`src/content/` is also lint-restricted as pure. It holds data (maps, tuning, strings, the asset
manifest) that the headless sim and tools import.

## Working with phase docs

- Phase docs in `todos/` are your brief. Check off tasks (`- [x]`) as you complete them and add
  short implementation notes under a `## Notes from implementation` heading at the bottom: what
  you changed from the plan and why, plus anything the next phase must know.
- A finished phase's doc is deleted once its leftovers are in `todos/README.md`; `PHASEnn` in this
  file and in code is only a label then (git history has the doc).
- When something lands, update its phase doc's boxes and the "Still open" table in
  `todos/README.md`.
- If a phase has a **⛔ DECISION GATE**, don't implement the gated part until the gate is
  resolved in `docs/DECISIONS.md`.
- Keep commits focused; write descriptive messages. Never include model names in commits or code.

## Testing expectations

- Sim, timeline and persistence code gets unit tests (Vitest). Determinism gets explicit tests
  (run the same scenario twice and compare world-state hashes).
- Prefer scenario tests that script a live soldier's inputs headlessly and assert on outcomes,
  e.g. "S1 dies at the turret; S2 destroys the turret; replay; S1 survives → lane ends in O".
- Rendering/UI code: keep logic in testable pure functions; manual verification in the browser is
  fine for visuals.

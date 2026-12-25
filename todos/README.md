# Phase Plan

Each `PHASEnn.md` is a self-contained brief for one agent. Phases with the same number and a
letter suffix (`PHASE03-a`, `PHASE03-b`, …) **can run in parallel**. They own disjoint
directories and share only what earlier phases (or a contract doc) already defined.

Read `AGENTS.md` and `docs/DECISIONS.md` before starting any phase.

## Start here (for a fresh session)

**Status (2026-12-24):** everything through PHASE27 is built and on `main`, except the leftovers
below; PHASE28 (3D art) is in progress. `docs/DECISIONS.md` is the truth; the phase docs of built
phases are history, and the finished ones are deleted (see below). New work usually starts from a GitHub issue.

**Still open in the phase docs** (`grep -rn '\- \[ \]' todos` lists every box):

| Doc | What's left |
|---|---|
| [14](PHASE14.md) | Campaign map arrows and return animation, After Action Report, one-screen final report, real time played |
| [16 art](PHASE16-miniatures.md) | Optional animation hooks (old art; PHASE28 replaces it) |
| [18](PHASE18.md) | Owner's picks in the text lab ([Q61], [Q62]); signs in the map editor (issue #36) |
| [20](PHASE20-stances.md) | Enemy AI choosing stances (issue #46); basic training for stances ([Q69], issue #68) |
| [21](PHASE21-senses.md) | More chatter, heat debug overlay, sound through walls |
| [24](PHASE24-units.md) | The stepped-out O's own look, step out in co-op, playtests |
| [27](PHASE27-loadouts.md) | `PLANNED_EQUIPMENT`, campaign upgrades ([D230]) |
| [28](PHASE28-3d-art.md) | Strafing, better models, props, textures |
| [In-world respawn](POC-inworld-respawn.md) | Reverse playback, a phone pass, captures and objectives on the scrub bar |

Not started: [08](PHASE08.md) and [10](PHASE10.md) (deferred), [09](PHASE09.md) and
[15](PHASE15.md) (sketches; link sharing from 15 is built but hidden).

**Small leftovers from the finished phases** (nobody is on them; an issue or the owner decides):

- HUD: a damage indicator that shows where a hit came from.
- Results: accuracy (hits aren't recorded; the replay could count them), slowing down for big moments.
- Vehicles: paths treat them as wide as a soldier ([Q44]); no autoplay stories for Mission 5.
- Enemies don't use levers or gates.
- A Hospital point that boosts regeneration.
- The pacing bots (`--scenario pacing`) never rewind, resume an O or use forward spawns, so their
  numbers are an upper bound (seed 42, level 8 is an outlier for that reason, not a bad level).

**Known quirks, on purpose or accepted:** a hard close of the page can lose up to the last 5 s of
battle; soldiers killed with a dev tool (`K`) aren't killed again on replay, so their lanes turn
into O's; a soldier is `wallRadius` wide against walls but only `blockerRadius` against others.

**Finished phase docs** (01–07, 11–13, the pacing half of 16, and 17) were deleted on 2026-12-24;
rows without a link below. `PHASEnn` in code comments is just a label for when something was built.
To read an old one: `git log --all --oneline -- todos/PHASE04.md`, then
`git show <commit before the deletion>:todos/PHASE04.md`.

The owner's working rules: when unsure about an
option, make it a setting; don't invent gameplay rules (ask, or flag them in Open questions);
minimal dependencies.

## The goal of phases 01–04

The design doc's first milestone, verbatim:

> The moment the player sees a soldier they previously watched die now survive, become an O on
> the timeline, and later continue under direct control.

The hard, novel problem is **recording lives and replaying them faithfully, for as many deaths as
the player wants**. Combat is deliberately simple. Polish waits.

## Phases

| Phase | Title | Depends on | Parallel with | Detail |
|---|---|---|---|---|
| 01 | Scaffold, conventions, sim skeleton | — | — | Built |
| 02-a | Headless world & combat sim | 01 | 02-b | Built |
| 02-b | Presentation: renderer, input, HUD, placeholders | 01 | 02-a | Built |
| 03 contract | Shared types for 03-a/b/c | 02 | — | Built |
| 03-a | Recording, echo playback, snapshots | 02-a | 03-b, 03-c | Built |
| 03-b | Timeline truth model & respawn screen | 03 contract | 03-a, 03-c | Built |
| 03-c | Persistence & autosave | 03 contract | 03-a, 03-b | Built |
| 04 | **The loop**: die → echo → rescue → O → resume | 03-* | — | Built |
| 05-a | Capture points & forward spawns | 04 | 05-b | Built |
| 05-b | Army-scale stress harness & performance | 04 | 05-a | Built |
| 06 plan | **Streamline** (playtest feedback): overview + shared rules | 05 | — | Built |
| 06-a | Linear "straight shot" mission + fast pacing | 05 | 06-b, 06-c | Built |
| 06-b | Revealed map: respawn-screen map + in-game minimap | 05 | 06-a, 06-c | Built |
| 06-c | Snappy flow + frame-rate pass | 05 | 06-a, 06-b | Built |
| [06 single mission](../docs/DECISIONS.md) | Breach is the only mission ([D31]) | 06 | — | Done (PR #16) |
| 07 plan | **Replayable & playable anywhere**: overview | 06 | — | Built |
| 07-a | Results screen + full-mission after-action replay | 06 | 07-b | Built |
| 07-b | Auto-aim + touch controls (phone-playable) | 06 | 07-a | Built |
| 07-c | Variety: cover, roles (Grenadier), indoor mission; MG/mortar next | 06 | 07-a, 07-b | Built |
| 07-d | Enemy soldiers: same soldiers, AI-driven; finite traffic | 07-c | — | Built |
| [08](PHASE08.md) | Multiplayer snapshot experiment | 07, 09 | — | **Deferred** |
| [09](PHASE09.md) | More missions, art pass, 3D spike | 07 | — | Sketch |
| [10](PHASE10.md) | Lazy outcome-tested recording simplification | 07 | — | **Deferred** |
| 11 | **Economy**: money on the timeline, income, bounties, costs | 07 | — | Built |
| 12-a | More roles: Sniper, Shield, Shotgunner, Bazooka | 11 | — | Built |
| 12-b | Vehicles, unified armor, breakable cover, Mission 5 | 11, 12-a | 13 | Built |
| 13 | **Map blocks**, generated levels, world map: overview ([D80]–[D91]) | 11 | — | Built |
| 13-a | Block format + block editor MVP (`?scene=editor`) | 12-b | — | Built |
| 13-b | Budgets, rotate/flip, one generated level, block library | 13-a | — | Built |
| 13-c | World map board: frame, fill, carve, objectives; generator viewer | 13-b | — | Built |
| 13-d | Random campaign, terrain carving, crossings, run-in ([D106]–[D115], notes in 13-c) | 13-c | — | Built |
| [14](PHASE14.md) | **Campaign**: carry-over, world map story, reports ([D116]–[D126]) | 13-d | — | 14-a built (carry-over); 14-b partly, 14-c open |
| [15](PHASE15.md) | Sharing: weekly seed, leaderboards, replays, async co-op | 13, 14 | — | Sketch |
| [16 art](PHASE16-miniatures.md) | **Miniature pieces**: layered gold/silver-base soldiers and vehicles ([A116]–[A127]); art brief in `docs/art/` | 12-b | art delivery | All 49 files delivered; layers integrated; combat/terrain/UI continuation in docs/art/COMBAT-ENVIRONMENT.md |
| 16 | **Pacing & difficulty**: shorter levels, weaker AI, regen, Easy/Normal/Hard, pacing benchmark ([D127]–[D135]) | 14-a | 14-b, 14-c | Built |
| [Campaign autopilot](CAMPAIGN-AUTOPILOT.md) | Watch the existing soldier AI play through the campaign in the normal browser flow | 14 | — | Built |
| 17 | **Making fights matter**: aggressive AI, dev arena, win rule, icon HUD, tech points, touch, flying bullets ([D137]–[D145]) | 16 | — | Built |
| [18](PHASE18.md) | HQ, basic training, words in the world, touch and look rework ([D147]–[D159]) | 17 | — | Built |
| [19](PHASE19-tape.md) | Battle tape and one continuous view (in-world respawn) | 18 | — | Built |
| [20](PHASE20-stances.md) | **Stances and the weapon swap**: manual braced / prone / deployed, weapon icon ([D160]) | 19 | — | Built |
| [21](PHASE21-senses.md) | **Enemy senses**: noise, hearing, heat, reaction delays, visible chatter ([D161]) | 17 | — | Built; more chatter and a debug overlay open |
| [22](PHASE22-big-blocks.md) | **Big blocks**: blocks of 1–4 slots each way ([D163]–[D170]) | 13-d | — | Built |
| [23](PHASE23-entrances.md) | **Entrances and capture points** ([D171]–[D177]) | 22 | — | Built |
| [24](PHASE24-units.md) | **More units**: rifle/SMG split, Shotgunner and Grenadier buffs (built); step out, Scout, Engineer, Mortar, Medic ([D178]–[D186]) | 20, 21 | — | Built; small leftovers |
| [25](PHASE25-arrivals.md) | **Arrivals**: entrance types (parachute, run in, road, beach), rides with seats and gaps, spread-out landings ([D210]–[D215]) | 23 | — | built |
| [26](PHASE26-fire.md) | **Fire**: Molotov and Flamethrower, spreading fire, burning objects and soldiers, oil drums, firelight ([D222]–[D226]) | 24 | — | built |
| [27](PHASE27-loadouts.md) | **Classes and loadouts**: six classes, weapon / armor / gear picked before a campaign, magazines ([D227]–[D237]) | 24 | — | built |
| [28](PHASE28-3d-art.md) | **Everything drawn from 3D**: soldiers (built); strafing, better models, vehicles, props, textures | 27 | — | Soldiers built; the rest planned |
| [29](PHASE29-boot-camp.md) | **Boot camp**: basic training for the six classes, drawn in the scenario editor ([D268], [D269]) | 26, 27 | — | built; waiting for the owner's tweaks |

Later phases are intentionally thin. Flesh out phase N+1 when phase N lands, using its
"Notes from implementation".

## Conventions for phase docs

- **Owns:** the directories the phase may create/modify freely. Touching anything else should be
  minimal and called out in the PR.
- **Tasks:** checkboxes. Check them off as you go.
- **Acceptance:** what must be demonstrably true for the phase to be done (tests + manual checks).
- **⛔ DECISION GATE:** parts that wait for the product owner. See `docs/DECISIONS.md` → Open questions.
- **Notes from implementation:** appended by the implementing agent at the end.
- **When a phase is finished:** move what's left into this file, then delete its doc.

# Phase Plan

Each `PHASEnn.md` is a self-contained brief for one agent. Phases with the same number and a
letter suffix (`PHASE03-a`, `PHASE03-b`, …) **can run in parallel**. They own disjoint
directories and share only what earlier phases (or a contract doc) already defined.

Read `AGENTS.md` and `docs/DECISIONS.md` before starting any phase.

## Start here (for a fresh session)

**Latest (2026-11-25):** the phases below the stacked-PR list are long built. The newest are
PHASE18 (HQ, basic training, touch and look rework), PHASE19 ([battle tape](PHASE19-tape.md) and
the in-world respawn) and [PHASE20](PHASE20-stances.md) (stances and the weapon swap). The status
paragraphs below are history; `docs/DECISIONS.md` is the truth.

**Status (2026-10-31):** phases 01–06 are built, plus the single-mission change ([D31]). They sit
in a stack of PRs on GitHub, each based on the previous one and each with a GitHub Pages preview
(`.github/workflows/pr-preview.yml`):

#1 docs → #9 preview workflow (to `main`) → #2 01 → #3 02-a → #4 02-b → #5 03-c → #6 03-a →
#7 03-b → #8 04 → #10 05-a → #11 05-b → #12 06 plan → #13 06-a → #14 06-b → #15 06-c →
#16 single mission → #17 this plan.

**Next:** PHASE07 ([overview](PHASE07.md)) is built in one branch: 07-c (cover, Grenadier,
Machine Gunner, recoil, Compound), 07-b (touch + auto-aim) and 07-a (results + replay); see each
doc's notes. 07-d added enemy soldiers with AI ([D44]–[D48]). Open questions [Q18]–[Q27] wait
for the owner. Base new work on the top of the stack (or on
`main` once the stack is merged).

**Next (2026-11-16):** PHASE14, the campaign basics ([D116]–[D126]): money, income, enemy
strength (by battle time), reserves and unlocks carry over; the world map tells the story between
levels; After Action Report and a one-screen final report. A continuous campaign is parked.

**Then (owner session 2026-11):** the owner set the next direction ([D51]–[D58]): an economy
on the timeline (PHASE11, built: see its notes), four new roles (12-a, built), vehicles + armor + Mission 5 (12-b, built), seeded generation of levels and the
world map (13), campaign and progression (14), and sharing: weekly seed, leaderboards,
replays, async co-op (15). A later owner session (2026-11) reshaped 13 ([D80]–[D91]):
levels are stitched from human-authored 15 × 15 blocks with tagged edges, a budget decides how
much of each overfilled block spawns, and the world map is a Carcassonne-style board carved
into levels. 13-a (the block editor) is built first so the owner can author blocks and check
the direction. PHASE09's missions/art/3D tracks still stand; generated missions
(13) may replace most hand-made ones.

How work has gone so far: parallel agents per letter part, each verified (lint, purity check,
tests, build, plus a Playwright browser check against a Pages-style sub-path build), then
stacked as PRs for the owner to review in batches. The owner's working rules: when unsure about an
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
| [01](PHASE01.md) | Scaffold, conventions, sim skeleton | — | — | Full |
| [02-a](PHASE02-a.md) | Headless world & combat sim | 01 | 02-b | Full |
| [02-b](PHASE02-b.md) | Presentation: renderer, input, HUD, placeholders | 01 | 02-a | Full |
| [03 contract](PHASE03-CONTRACT.md) | Shared types for 03-a/b/c | 02 | — | Full |
| [03-a](PHASE03-a.md) | Recording, echo playback, snapshots | 02-a | 03-b, 03-c | Full |
| [03-b](PHASE03-b.md) | Timeline truth model & respawn screen | 03 contract | 03-a, 03-c | Full |
| [03-c](PHASE03-c.md) | Persistence & autosave | 03 contract | 03-a, 03-b | Full |
| [04](PHASE04.md) | **The loop**: die → echo → rescue → O → resume | 03-* | — | Full |
| [05-a](PHASE05-a.md) | Capture points & forward spawns | 04 | 05-b | Full |
| [05-b](PHASE05-b.md) | Army-scale stress harness & performance | 04 | 05-a | Full |
| [06 plan](PHASE06.md) | **Streamline** (playtest feedback): overview + shared rules | 05 | — | Full |
| [06-a](PHASE06-a.md) | Linear "straight shot" mission + fast pacing | 05 | 06-b, 06-c | Full |
| [06-b](PHASE06-b.md) | Revealed map: respawn-screen map + in-game minimap | 05 | 06-a, 06-c | Full |
| [06-c](PHASE06-c.md) | Snappy flow + frame-rate pass | 05 | 06-a, 06-b | Full |
| [06 single mission](../docs/DECISIONS.md) | Breach is the only mission ([D31]) | 06 | — | Done (PR #16) |
| [07 plan](PHASE07.md) | **Replayable & playable anywhere**: overview | 06 | — | Full |
| [07-a](PHASE07-a.md) | Results screen + full-mission after-action replay | 06 | 07-b | Built |
| [07-b](PHASE07-b.md) | Auto-aim + touch controls (phone-playable) | 06 | 07-a | Built |
| [07-c](PHASE07-c.md) | Variety: cover, roles (Grenadier), indoor mission; MG/mortar next | 06 | 07-a, 07-b | First slice built |
| [07-d](PHASE07-d.md) | Enemy soldiers: same soldiers, AI-driven; finite traffic | 07-c | — | Built |
| [08](PHASE08.md) | Multiplayer snapshot experiment | 07, 09 | — | **Deferred** |
| [09](PHASE09.md) | More missions, art pass, 3D spike | 07 | — | Sketch |
| [10](PHASE10.md) | Lazy outcome-tested recording simplification | 07 | — | **Deferred** |
| [11](PHASE11.md) | **Economy**: money on the timeline, income, bounties, costs | 07 | — | Built |
| [12-a](PHASE12-a.md) | More roles: Sniper, Shield, Shotgunner, Bazooka | 11 | — | Built |
| [12-b](PHASE12-b.md) | Vehicles, unified armor, breakable cover, Mission 5 | 11, 12-a | 13 | Built |
| [13](PHASE13.md) | **Map blocks**, generated levels, world map: overview ([D80]–[D91]) | 11 | — | Planned |
| [13-a](PHASE13-a.md) | Block format + block editor MVP (`?scene=editor`) | 12-b | — | Built |
| [13-b](PHASE13-b.md) | Budgets, rotate/flip, one generated level, block library | 13-a | — | Built |
| [13-c](PHASE13-c.md) | World map board: frame, fill, carve, objectives; generator viewer | 13-b | — | First slice built |
| 13-d | Random campaign, terrain carving, crossings, run-in ([D106]–[D115], notes in [13-c](PHASE13-c.md)) | 13-c | — | Built |
| [14](PHASE14.md) | **Campaign**: carry-over, world map story, reports ([D116]–[D126]) | 13-d | — | Planned |
| [15](PHASE15.md) | Sharing: weekly seed, leaderboards, replays, async co-op | 13, 14 | — | Sketch |
| [16 art](PHASE16-miniatures.md) | **Miniature pieces**: layered gold/silver-base soldiers and vehicles ([A116]–[A127]); art brief in `docs/art/` | 12-b | art delivery | All 49 files delivered; layers integrated; combat/terrain/UI continuation in docs/art/COMBAT-ENVIRONMENT.md |
| [16](PHASE16.md) | **Pacing & difficulty**: shorter levels, weaker AI, regen, Easy/Normal/Hard, pacing benchmark ([D127]–[D135]) | 14-a | 14-b, 14-c | Planned |
| [Campaign autopilot](CAMPAIGN-AUTOPILOT.md) | Watch the existing soldier AI play through the campaign in the normal browser flow | 14 | — | Built |
| [17](PHASE17.md) | **Making fights matter**: aggressive AI, dev arena, win rule, icon HUD, tech points, touch, flying bullets ([D137]–[D145]) | 16 | — | Built |
| [18](PHASE18.md) | HQ, basic training, words in the world, touch and look rework ([D147]–[D159]) | 17 | — | Built |
| [19](PHASE19-tape.md) | Battle tape and one continuous view (in-world respawn) | 18 | — | Built |
| [20](PHASE20-stances.md) | **Stances and the weapon swap**: manual braced / prone / deployed, weapon icon ([D160]) | 19 | — | Built |
| [21](PHASE21-senses.md) | **Enemy senses**: noise, hearing, heat, reaction delays, visible chatter ([D161]) | 17 | — | Steps 1–4 built (first pass); more chatter and a debug overlay open |
| [24](PHASE24-units.md) | **More units**: rifle/SMG split, Shotgunner and Grenadier buffs (built); step out, Scout, Engineer, Mortar, Medic ([D178]–[D186]) | 20, 21 | — | 24-a built; 24-b…e planned |
| [25](PHASE25-arrivals.md) | **Arrivals**: entrance types (parachute, run in, road, beach), rides with seats and gaps, spread-out landings ([D210]–[D215]) | 23 | — | built |
| [26](PHASE26-fire.md) | **Fire**: Molotov and Flamethrower, spreading fire, burning objects and soldiers, oil drums, firelight ([D222]–[D226]) | 24 | — | built |
| [27](PHASE27-loadouts.md) | **Classes and loadouts**: six classes, weapon / armor / gear picked before a campaign, magazines ([D222]–[D227]) | 24 | — | built |
| [28](PHASE28-3d-art.md) | **Everything drawn from 3D**: soldiers (built); strafing, better models, vehicles, props, textures | 27 | — | Soldiers built; the rest planned |
| [29](PHASE29-boot-camp.md) | **Boot camp**: basic training for the six classes, drawn in the scenario editor ([D255], [D256]) | 26, 27 | — | built; waiting for the owner's tweaks |

Later phases are intentionally thin. Flesh out phase N+1 when phase N lands, using its
"Notes from implementation".

## Conventions for phase docs

- **Owns:** the directories the phase may create/modify freely. Touching anything else should be
  minimal and called out in the PR.
- **Tasks:** checkboxes. Check them off as you go.
- **Acceptance:** what must be demonstrably true for the phase to be done (tests + manual checks).
- **⛔ DECISION GATE:** parts that wait for the product owner. See `docs/DECISIONS.md` → Open questions.
- **Notes from implementation:** appended by the implementing agent at the end.

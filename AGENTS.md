# AGENTS.md

**Army of One** is a top-down 2D browser shooter (TypeScript, Phaser, Vite). You control one soldier
per life. When you die, your past lives replay as **echoes** beside your next soldier. Save one of
them and their lane ends in an **O**: you can carry on as them later.

This page is what every session needs. Everything else is in small files below: **open the ones that
fit your task, skip the rest.**

## Always

- **The player comes first.** They come in cold, won't read much and want fun fast.
  → [player-first](agents/player-first.md)
- **Don't invent gameplay rules.** The owner is opinionated. If a task needs a player-facing decision
  nobody has made, ask. If you can't, build the smallest version behind a tuning flag and say so in
  the PR. Numbers aren't decisions: pick something sensible and move on.
- **Whether it's fun, fair or winnable is the owner's call.** Check that things work; don't try to
  win fights to prove a point.
- **No Nazi symbols, anywhere.** → [no-nazis](agents/no-nazis.md)
- **The sim is deterministic and pure.** No randomness, clocks, DOM or Phaser in `src/sim`,
  `src/timeline`, `src/persistence`, `src/contracts`, `src/content`. → [determinism](agents/determinism.md)
- **The renderer only reads.** `src/render` draws a view of the world and turns devices into a
  `SoldierInput` per tick. The UI never changes the sim directly.
- **Every gameplay number goes in `src/content/tuning.ts`** with a `// TUNE` comment, distances in
  `meters()`. **Every word a player sees goes in `src/content/strings.ts`.** Assets are used by key,
  from `src/content/assets.ts`.
- **Write down why, not what**, next to the code, and only when it isn't obvious.
  → [writing-docs](agents/writing-docs.md)
- Never put model names in commits or code.

## Read when…

| You're working on… | Read |
|---|---|
| anything about echoes, the timeline, respawning or winning | [core-ideas](agents/core-ideas.md) |
| the sim, recordings, saves, replays, generated maps | [determinism](agents/determinism.md) |
| classes, weapons, vehicles, damage, sight, enemy AI | [gameplay-code](agents/gameplay-code.md) |
| missions, the editor, blocks, the campaign, the HQ, boot camp | [maps-and-missions](agents/maps-and-missions.md) |
| pictures, sounds, 3D soldiers, words on screen | [art-and-text](agents/art-and-text.md) |
| anything that runs every tick or frame | [performance](agents/performance.md) |
| trying it out: links, hotkeys, autoplay, headless tools | [dev-tools](agents/dev-tools.md) |
| tests, pushing, pull requests, previews, deploys | [checks-and-ci](agents/checks-and-ci.md) |
| what to build next | [todos](todos/README.md) |

The long-term vision is `army-of-one-product-design.html`. Where it and the game disagree, the game
is newer.

## Where things are

```
src/sim/          the simulation: core, world, entities, combat, ai, recording, attempt, tape
src/timeline/     which lives happened, X and O, spawn options, money
src/gen/          blocks, generated levels, the world map, scenarios, the arena
src/persistence/  saves
src/contracts/    types shared between modules
src/content/      data: tuning, strings, assets, roles, loadouts, maps, blocks, HQ
src/render/       Phaser scenes, input, fog, sound, 3D soldier sprites
src/ui/           DOM and SVG on top: HUD, respawn view, editor, campaign, briefings
src/app/          bootstrap and game flow, wiring it all together
tools/            Node command-line tools
assets/           pictures and sounds       docs/  art specs, history sources, measurements
```

## Commands

```
npm install
npm run dev               # play it (Vite)
npm run format            # Prettier
npm run lint && npm run lint:purity && npm run test && npm run build   # all must pass before pushing
```

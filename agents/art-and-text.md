# Art, sound and words

**Everything is a placeholder until a human says otherwise.** Don't polish it; make it easy to replace.

- Every picture and sound has one entry in `src/content/assets.ts`: what it is and a short brief for
  whoever makes the real one. Code uses the key, never the path.
- Placeholder files are called `PLACEHOLDER__<key>.<ext>`. `npm run gen:placeholders` makes them, and
  writes `assets/ASSETS.md` and `docs/art/PROPS.md`: don't edit those two by hand.
- Furniture and props: add to `src/content/props.ts`, then run the same command.
- All player text is in `src/content/strings.ts`, short enough to read while being shot at.
- **Everything is seen from straight above and must work at any angle,** so no light from one side
  and no shadows painted in. → `docs/art/README.md`

**Soldiers and vehicles are 3D models baked to sprites.** The game never loads three.js, only the lab
does (`?scene=soldier-lab`). After changing a pose, gear or an action, run `npm run bake:soldiers`:
nothing fails if you forget, the game just keeps the old pictures. → `docs/art/SOLDIER-LAB.md`

**Other people's work** goes in `src/content/credits.ts`. This repo is public: a pack that lets you ship
a game often doesn't let you hand out its files, so commit only what the license allows.

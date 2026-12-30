# PHASE28 — Everything drawn from 3D

The soldiers are done ([#88](https://github.com/NoahWright87/army-of-one/pull/88),
[#89](https://github.com/NoahWright87/army-of-one/pull/89)): posable 3D models, baked to small
sprites, painted in any colors as they load. This is what remains to bring the rest of the game to
the same look. How it all works: `docs/art/SOLDIER-LAB.md`.

**The rule:** 3D models are the source, sprites are what ships. The game never loads three.js; only
the lab does. Terrain stays as it is.

## Built

- [x] Every soldier on foot, ours and theirs: four armors, every
      weapon, sidearm and piece of gear in the loadouts, Grenadiers and Molotov throwers.
- [x] Idle, walk, jog, sprint, crawl, go prone, stand up, fire, reload, throw, fallen.
- [x] Colors per class with custom pickers (issue #57), enemies in one set of colors.
- [x] Live soldier in the loadout screen. F2 → Soldiers: old or 3D art, frame rate, detail.

## Before the old soldiers can go

- [x] Merged (#86, #88, #89), and #87's gear icons (the rest of #87 isn't needed).
- [x] Tried on a phone by the owner, a full arena with lots of explosions: runs fine.
- [x] On for everyone (owner, 2026-12-24).
- [ ] Delete the old figures, `pilot-miniatures.ts` and the "Soldier art" setting.
- [ ] ⛔ **Owner:** a prone soldier is about twice as long as his hitbox ([Q78]).
- [ ] Weapons, sidearms and classes still show symbols in menus (role icons). Gear and armor have
      pictures: `src/content/gear-icons.ts`, `assets/gear/`, sources of the newer ones in
      `docs/art/gear-icons/`.
- [ ] The text lab (a dev page) still draws plain discs.

## Soldiers: next

- [ ] **Strafing and walking backwards.** In the paid (Pro) edition of the animation pack we already use:
      Quaternius's Universal Animation Library, 8-way jog and crouch on the same skeleton. Until then,
      sideways is the standing pose and backwards is the walk in reverse. To add: put the clips in
      `animations.glb`, list them in `soldier-clips.ts`, add moves in `PACK_MOVES`, pick them by angle
      in `motion.ts` (`SIDEWAYS`). Each direction adds pictures of the legs only.
- [ ] **Better clothes, guns and gear.** Every gun and piece of gear is a function in `gear.ts` / `worn.ts` that
      returns shapes plus where the hands go, so models can be swapped one at a time. A replacement needs
      separate parts per material (that is how colors find them) and, for guns, a loose magazine.
- [ ] **Moves without pictures:** swapping weapons, throwing frag from the belt, climbing, building
      sandbags, being hit, being on fire.
- [x] **Ways to die** (2026-12): seven falls recorded from a ragdoll, body parts, dropped guns. Still
      open: burning to death, and the dead lose their loadout gear (pouches, runners).
- [ ] **Shadows.** Still one soft blob under everyone, too short for a prone soldier.
- [ ] Co-op: each player sees their own colors on everyone. Colors would have to be sent along.

## Vehicles

Stand-ins are in (2026-12): Gun truck, Tank and sidecar motorcycle, each with both bodies, both
weapons and a wreck, in army colors, in battle and on the loadout screen's Vehicles tab.

- [ ] **Better models.** They are boxes and cylinders in `src/render/soldier3d/vehicles.ts`. A real
      model needs a hull per body and a gun per weapon, with the gun's pivot at the origin; the mount
      and tread length are in `src/content/vehicle-pack.ts`, the muzzle in `mountMuzzle`. Then
      `npm run bake:soldiers -- --only vehicle_tank`.
- [ ] Crew: the posed soldier, seated. Now simple dolls in the vehicle's colors.
- [ ] Damaged versions, short of a wreck.
- [ ] The arrival truck and boat are still painted images.

## Props

**Furniture, yard and depot props to find: `docs/art/PROPS.md`** (generated from
`src/content/props.ts`; the placeholders have their names on them, [D251]).

Cover, crates, fences, trees, bushes, rocks, flags, turrets, mines, levers, gates, bridges, buildings.

- [ ] **Start with the turret:** base, gun and wreck are already three images, so it proves the path.
- [ ] ⛔ **Owner: light and shadow.** Soldiers turn, so they are lit from straight above. Props that never
      turn could have a sun and cast shadows, which looks better, but must match across all of them.
- [ ] One image per prop at a few turns and sizes; broken versions where the game has them. Flags and
      trees could sway: a short loop, shared by all of them.
- [ ] Things that stretch (walls, sandbags, fences) are tiled today; bake them as tiles with ends.
- [ ] Roofs and tall things: the camera is straight above, so height only shows through shadow.

## Textures

- [ ] GPT can paint textures, not models: it needs a flat picture of the unfolded model (a UV layout) to
      paint on. The simple shapes have no useful one yet, so do this **after** the models are settled.
- [ ] Paintable areas must stay grey (`PAINT_WHITE` is full brightness) or the colors won't come out as
      picked.
- [ ] A sheet has 32 colors (`PACK_COLORS`). Fine for flat shapes; check that textures survive it, and
      raise it if not (the format allows up to 255 / `INDEX_STEP`, so lower that too).
- [ ] At 32 px a soldier, bold shapes and light-dark contrast show; fine texture turns to noise. Test at
      game size first.

## Assets and licenses

- [ ] **This repo is public.** Many paid packs (Humble Bundle's included; check each one's license) let you
      ship a game made with the models but not hand the models out. Committing them here would do that.
      Keep such sources outside the repo and commit only the baked sprites, after checking the license
      allows that too.
- [ ] A credits page in the game: names and licenses are in `src/content/credits.ts`; earlier fonts, sounds
      and art still have to be added.

## Housekeeping

- [ ] The baked images are about 8 MB and every full bake adds that to the repo's history again. If that
      starts to hurt, bake in CI instead of committing them.
- [ ] Bake check: nothing fails if someone changes a pose and forgets `npm run bake:soldiers`. Store a
      hash of the inputs in `pack.json` and test it.
- [ ] Split `world-renderer.ts` (issue #78): the soldier drawing is a good first piece.

## Notes from implementation

- Baked more HQ and battlefield props using pinned CC0 KayKit models, existing Kenney parts and
  original editable GLBs in `assets/models/codex-generated/`.
- Added a desk topple strip for review and a seeded offline bake for both explosion sheets.
- Replaced Normandy’s remaining named props and oil drums, plus Omaha’s shingle bank and landing craft.
- Added replay-aware wreck sprites and five destruction bursts for named cover and oil drums.

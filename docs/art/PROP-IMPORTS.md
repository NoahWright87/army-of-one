# Bringing a model into Army of One

See [creator credits](CREDITS.md), the [inventory](PROPS.md) and [before and after sheet](props-comparison.png). Each pair shows the old label on the left and the bake on the right, at native resolution.

1. Match the footprint, era and facing in `src/content/props.ts`. Leave the cover material, collision, destruction and facing rules there alone.
2. Check the creator's release and every material, image and animation. Keep a copy of the pack license. CC0 covers commercial use, modification, public redistribution of models and distribution of rendered sprites. Skip unclear rights, trademarks and paid content. No logo rights were established for these packs, so HQ uses text.
3. Copy just the models and dependencies into `assets/models/<pack>`. KayKit files come from each pinned repository's `addons/kaykit_*/Assets/gltf` and its parent LICENSE.txt. Furniture Bits uses sibling BIN files and one shared texture. Dungeon Remastered embeds its texture in each GLB. No other dependencies or separate licenses were found.
4. Extend `tools/asset-provenance.ts` with a pinned source, verification date, files and changes. Its exported manifest joins the recipe uses to the creator registry. To inspect it run `node --import tsx --input-type=module -e "import {manifest} from './tools/asset-provenance.ts'; console.log(JSON.stringify(manifest,null,2))"`. Add active artists to `src/content/suppliers.ts` with their official HTTPS page and a short description. HQ reads that registry directly. Check the sign southeast of the lobby spawn on a narrow screen.
5. Map the source in `tools/prop-recipes.ts`. Give each part a rectangle in sprite pixels from top left, height, elevation and quarter turns. The front faces down (+Z). Use the center as anchor. Keep total height below the soldier camera's 2.3 m clearance at 100 px/m. The stage fits each mesh to the rectangle and reserves five pixels across each axis for ink. The soldier renderer supplies orthographic projection, overhead lighting, depth creases, outline and 4× sampling. No extra shadow layer. Existing cover drawing rotates the sprite at runtime.
6. Run `npm ci`, `npm run render:props` (set CHROME_PATH for Chromium), then `npm run gen:placeholders` and `npm test`. Review the regenerated credits, PNGs, index and inventory. Remove obsolete outputs. Inspect `?scene=gallery&props=1` for scaling and turns. Browser builds exclude model textures from the eager image glob.

## Kenney imports

The three supplied ZIPs include CC0 licenses at their roots, retained beside the models with whitespace normalized. Furniture Kit 2.0 uses self-contained GLBs from `Models/GLTF format`. Building Kit 1.0 and Car Kit 3.1 use `Models/GLB format` and each needs its own `Textures/colormap.png`. No separately licensed dependencies were found. Reference these models as `kenney/<kit>/<basename>` in recipes. Keep the two palettes separate.

The optional tint multiplies material color. Pitch in degrees exposes front details from above, including the washer and dryer doors. Closed shelving doubles as steel files. The parked vehicle uses a muted pickup with cargo, and the lift holds a flatbed with a spare wheel. These are stylized stand-ins, not historical replicas. Modern sports cars, police vehicles and electronics were excluded.

| Source archive | SHA-256 |
|---|---|
| kenney_furniture-kit.zip | `e67652d0932cee41683f74711c03d3e192a2af9979ef8e6b237711f5482d46b0` |
| kenney_building-kit.zip | `2740ef5772fb5fb3d7aab881db22d129f6b68afe711b1a79e6d5e9e19cf3eec6` |
| kenney_car-kit.zip | `fac7dacac5c7874348cf19729af3ef205f3d366493edaf0a827d93f4fdf3d0c4` |

## HQ and battlefield props

The additional single bed and chair models come from the same pinned CC0 KayKit Furniture Bits
release listed in [the credits](CREDITS.md). The bunk stacks two bed meshes with Kenney posts,
and the lab bench, training bars and sentry booth reuse parts from the existing packs.

Editable, self-contained GLBs for the briefing board, pew, field radio, footlocker, gravestone
and server rack are in `assets/models/codex-generated/`. Their parts are named and have separate
transforms. Use the corresponding recipes to rebake them with the same overhead camera.

## Normandy and Omaha

Normandy's beach obstacles, tank wreck, gun objectives and oil drums are baked from original
CC0 GLBs in `assets/models/codex-generated/`. The same asset pass supplies Omaha's shingle bank
and wrecked landing craft. The recipes keep the map's authored footprints and facings.

The [landing craft ramp strip](landing_craft-ramp.png) shows six angles at half scale from the
same overhead camera. The original GLB keeps the bow ramp as a separately named hinge group.
Omaha uses the still sprite with the ramp lowered.

## Motion study

[Armchair](armchair-topple.png), [sofa](sofa-topple.png) and [desk](desk-topple.png) show six samples of the same forward fall, accelerating about the front ground edge. Each cell preserves the standing center. The desk uses 168 px cells to fit its full sweep. These strips stay in documentation. The cushions also demonstrate a material tint.

For future replayable falls, store prop ID, preset, direction and start tick, then sample the clamped tick offset and hold the last frame. Size the padded cell for the swept bounds. Use side hinges for gates and a center pivot plus a translation curve for tumbling crates. Broken parts and collapse need authored fracture groups and an explicit collision transition. No simulation or tape changes here.


## Destruction sprites

The prop converter also writes the wrecks in `assets/props-damaged/` and the five-row
`assets/effects/prop_break.png` sheet. `src/content/prop-destruction.ts` assigns each supported
prop to a burst. The converter poses the fitted original parts for wrecks, and renders the
fragments, paper, sparks, smoke or water from the same overhead camera. The new toilet uses an
editable CC0 original in `assets/models/codex-generated/` and is available in the Props tab.

Each cover piece still has the HP and armor of its material. When existing damage destroys it,
the renderer shows its wreck in place, clears the cover shadow and plays one pooled burst.
Oil drums also play their existing explosion. Wrecks follow the recorded destroyed-cover set.
Burst playback is sampled by battle tick, and quiet scrubbing shows the wreck state.

Review `?scene=gallery&destruction=1` to see intact poses, every burst style, and the wrecks.

## HQ NPCs

The prop converter also bakes HQ NPCs and Sarge into `assets/npcs/` from the existing soldier
mannequin, clothes, equipment and poses. The scientist uses a skinned lab coat over fatigues.
Patrols and joggers have eight-frame loops, with a separate still for the editor. The HQ rotates
the sprites to face their existing movement and firing directions.

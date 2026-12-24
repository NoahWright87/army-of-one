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

## Motion study

[Armchair](armchair-topple.png) and [sofa](sofa-topple.png) show six samples of the same forward fall, accelerating about the front ground edge. Each 144 px cell preserves the standing center. These strips stay in documentation. The cushions also demonstrate a material tint.

For future replayable falls, store prop ID, preset, direction and start tick, then sample the clamped tick offset and hold the last frame. Size the padded cell for the swept bounds. Use side hinges for gates and a center pivot plus a translation curve for tumbling crates. Broken parts and collapse need authored fracture groups and an explicit collision transition. No simulation or tape changes here.

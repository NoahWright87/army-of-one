# Soldier lab: sprites from a 3D soldier

`?scene=soldier-lab` shows a posable 3D soldier and the sprites it produces. One body, one camera
and one light mean every pose and piece of gear lines up and is truly seen from above.

`npm run render:soldiers` writes every pose to `art-source/soldiers/` (ignored by git): one PNG and
one paint mask per layer, plus `<pose>_all` (the layers stacked) and `<pose>_whole` (the soldier
drawn in one go). It fails if the stack is missing parts of the whole. It uses your installed Chrome;
set `CHROME_PATH` if it isn't found.

**Nothing here is in the battle yet.** The body is a flat-colored mannequin and the gear is made of
simple shapes: they are for judging pose, size and layering before any texture work.

## How it fits together

| What | Where |
| --- | --- |
| Poses: where feet, gun, chest and head go | `src/content/soldier-poses.ts` |
| Joints, hands on the gun, clothing | `src/render/soldier3d/rig.ts` |
| Rifle, helmet, vest kit, colors, paint regions | `src/render/soldier3d/gear.ts` |
| Layers, outline, masks | `src/render/soldier3d/sprite-renderer.ts`, `ink.ts` |

Hands go to the grips each gun declares, so a new gun needs no new pose.

## Sizes

Every pose uses 100 px per metre, so a helmet is the same size standing and prone. A standing
soldier fits the usual 128×128 canvas with the helmet on the center. **A prone soldier needs
256×256**, and its center is the lower back, so the game must accept a second canvas size before
prone layers can be used. The sprites face +x, and masks use the red / green channels as primary /
secondary, like the modular loadout art.

## The body

`assets/models/quaternius/mannequin.glb` is the mannequin from Quaternius's Universal Animation
Library (CC0, license beside it) with the animations removed. The copy came from a GitHub mirror of
the pack (`tilakpatell/tilakverse-assets`).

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

## Animations and sprite sheets

The lab plays the 42 animations in `src/content/soldier-clips.ts` and turns them into sprite sheets
at 8, 12 or 16 frames a second. **Save sheet** gives the soldier drawn whole in the gear he has on,
the paint mask, and a JSON file with the frame size, count and speed (the numbers Phaser's
spritesheet loader needs). **Save each layer** makes one sheet per layer, for swapping gear. In bulk:

```
npm run render:soldiers -- --clips Walk_Loop,Roll   # or --clips all (several minutes)
```

Frames are 128, 192, 256 or 384 px square, whichever is the smallest that fits the whole animation,
always at the same 100 px per metre with the soldier's feet around the center.

The pack has no rifle animations. With the rifle on, the rig keeps both hands on it and takes the
rest of the body from the clip; the `rifle` field says whether the gun stays pointed ahead (`aim`)
or moves with the chest (`carry`). Pistol, sword and similar clips play with empty hands.

Layers are stacked in a fixed order, which suits an upright soldier. In clips that turn him over
(Roll, Death01, swimming), use the whole-soldier sheet.

## The body

`assets/models/quaternius/` holds the mannequin and animations from the **free (Standard) edition** of
Quaternius's Universal Animation Library (CC0, license beside them), split into two files and slimmed
down: `mannequin.glb` without animations, `animations.glb` without the body, finger tips or scaling.
The official site couldn't be reached when they were added, so they came from a copy at
`github.com/Code430Packs/Art-Sources` (release `ual1-standard-v1`). The paid edition has 120+ clips
on the same skeleton, including crawling and strafing in every direction.

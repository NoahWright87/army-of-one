# 3D soldiers: made in 3d-to-2d, drawn here

The posable 3D soldier (poses, animations, guns, armor, gear, falls, vehicles) and the tool that turns him into
sprites are in their own repo: **[NoahWright87/3d-to-2d](https://github.com/NoahWright87/3d-to-2d)**. Its
[soldier kit guide](https://github.com/NoahWright87/3d-to-2d/blob/main/docs/SOLDIER-KIT.md) explains him, and
[his page](https://noahwright87.github.io/3d-to-2d/soldier.html) (was `?scene=soldier-lab`) shows him.

This repo has the list of what to bake, the baked sprites, and the code that draws them.

| What | Where |
| --- | --- |
| What gets baked, and who wears what | `src/content/soldier-pack.ts`, `soldier-gear.ts`, `soldier-deaths.ts`, `vehicle-pack.ts` |
| That list as the JSON the tool reads | `tools/soldier-bake-list.ts` |
| Which version of the tool | `SPRITE_TOOL_VERSION` in `tools/sprite-tool.ts` |
| Numbers both sides must agree on | `src/content/soldier-art.ts` (the bake stops if they differ) |
| Drawing | `src/render/soldier-pack/` |

## Changing the soldier

1. Change him in a checkout of 3d-to-2d and try it here: `SPRITE_TOOL=../3d-to-2d npm run bake:soldiers -- --only wear_light`.
2. Push that change to 3d-to-2d, and put its full commit in `SPRITE_TOOL_VERSION`.
3. `npm run bake:soldiers`, look at the result, commit the sprites.

Bake on a computer with a graphics card: another renderer gives slightly different pixels, and every sheet
would show up as changed.

3d-to-2d is public. Models and animations may only go there if their license lets anyone pass them on.

## In the game

F2 (the gear on a phone) → **Soldiers**: old or 3D art, 24 / 12 / 8 frames a second, high or low
detail, and the enemy's colors. Our colors are per class, picked in the loadout screen
(`class-colors-store.ts`). Changes show at once. 3D is the default.

`npm run bake:soldiers` renders what `src/content/soldier-pack.ts` lists into `assets/soldiers/`
(`--only <sheet>` for some of them, `--preview dir` to also get them in color) and prints how big
each sheet is. **Run it again after changing that list, or moving to a newer version of the tool.**

- **Pieces.** Legs and upper body are separate pictures. The chest is pinned in place, so any frame
  of the legs fits any frame of the arms: reloading on the run needs no pictures of its own.
  Sprinting and going prone move everything, so there each piece is rendered per frame.
- **Files.** `wear_<armor>` has the body, vest and helmet; `arms_<armor>_<gun>` has the arms with
  the gun (one piece, because the arms' shape depends on the gun); `worn` has the loadouts' gear
  (the tool's `src/soldier/worn.ts`), one layer that fits every armor. Frames are trimmed, equal ones
  are stored once, and a sheet has 32 colors. Its pixels are color numbers and the palette is in
  `pack.json`, with how much of each color is army paint, so painting an army changes 32 numbers.
- **Loading.** `atlas.ts` paints and stacks a look on one canvas, without Phaser, so menus can use
  it. `soldier-art.ts` does that when a soldier wearing it turns up in a battle, and says so when it
  isn't ready yet; the old art is drawn until then.
- **Loadout screen.** `src/ui/loadout/preview-model.ts` runs the real sim with one soldier in it, so
  the preview's fire rate, spread and reloads are the game's. Tapping him goes through what his
  class can do; tapping a weapon or sidearm puts it in his hands. Hidden while the old art is on.
- **Which picture.** `motion.ts` works it out from speed, facing, shots and stance. It only reads the
  battle. Walking sideways uses the standing pose (no strafing clips yet); backing away plays the
  steps in reverse.
- **Kneeling.** Braced on cover, or set up with a machine gun, a soldier is on one knee (`kneeling` in
  the view). Only the legs change, so every gun fires and reloads from there. The pack's own crouch
  is hard to tell from standing when seen from above, so the pose is ours (`kneelPose`).
- **Deaths.** The bake drops a ragdoll for each fall and records it; no physics runs in the game. To add
  one, describe it in the tool's `src/soldier/deaths.ts`, put it in `FALLS_BY_WAY`
  (`src/content/soldier-deaths.ts`) and rebake with
  `--only death_light,death_medium,death_heavy,death_ghillie`. `death.ts` picks by the shot's
  direction and the soldier's id, so replays match, and may mirror it.
- **Blasts.** `pieces_<armor>` has the body in 11 pieces, the helmet and a stump, and `pack.json` says
  where each piece's joints are. `dismember.ts` hangs them together like a paper doll. The blast's
  `havoc` (0 to 1: damage to spare, how near, how big; `BLAST_CASUALTY.havoc` in tuning) decides how
  many joints snap and how much is only blood. What still hangs together flies as one and flops. The
  sim only labels it; who dies doesn't change.
- **Muzzles.** The bake measures every gun's muzzle on the model and stores it in `pack.json`. The
  game fires from a soldier's middle along his aim, but he holds his gun 17 cm to the right, so
  `barrel.ts` shifts the drawing to put the barrel on the aim line: he turns around his gun. Shots,
  flashes and flames start at the muzzle. Hits and cover are unchanged. `npm run bake:soldiers --
  --points` measures muzzles and joints again in seconds, without rendering.
- **Vehicles.** `src/content/vehicle-pack.ts` lists them; the stand-in models are in the tool's
  `src/soldier/vehicles.ts`. One sheet each: hull per body (tracks and wheels as a loop paced
  by distance, `vehicle-motion.ts`), gun per weapon (a short recoil), and wrecks. The gun turns on
  its mount by the aim. Plain `tank`, `truck` and `sidecar` (enemies) look as the player's start out.
- **Still the old art:** the arrival truck and boat, and the other pictures in menus. What remains is listed in
  `todos/PHASE28-3d-art.md`.

Measured with 200 running soldiers in 10 looks, in a container without a graphics card: 0.2 ms a
frame to place them with the old art, 0.5 to 0.7 ms with this. Textures: 26 MB at 12 fps, 44 MB at
24, 7 MB at 12 with low detail. The debug overlay (F2 → Debug) shows the current number.

## Army colors

Three colors, picked by the player and put on after rendering: primary (uniform, helmet shell), secondary (cuffs,
straps, pouches, helmet band) and tertiary (armbands, stars, pack badges). The tool marks which part is which.
`paintArmy` in `src/content/army-colors.ts` uses the same formula as the tool: grey 100 comes out as the exact color
picked, and darker grey as its shadow.

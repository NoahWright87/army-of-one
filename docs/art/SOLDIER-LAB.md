# Soldier lab: sprites from a 3D soldier

`?scene=soldier-lab` shows a posable 3D soldier and the sprites it produces. One body, one camera
and one light mean every pose and piece of gear lines up and is truly seen from above.

`npm run render:soldiers` writes every pose to `art-source/soldiers/` (ignored by git): one PNG and
one paint mask per layer, plus `<pose>_<armor>_all` (the layers stacked) and `<pose>_<armor>_whole` (the soldier
drawn in one go). It fails if the stack is missing parts of the whole. It uses your installed Chrome;
set `CHROME_PATH` if it isn't found.

The game can draw these soldiers in battle: see **In the game** below. The body is a flat-colored
mannequin and the gear is made of simple shapes, a foundation for textures to go on later.

## How it fits together

| What | Where |
| --- | --- |
| Poses: where feet, gun, chest and head go | `src/content/soldier-poses.ts` |
| Joints, hands on the gun, clothing | `src/render/soldier3d/rig.ts` |
| Guns, helmets, vest kit, and what takes which army color | `src/render/soldier3d/gear.ts` |
| Layers, outline, masks | `src/render/soldier3d/sprite-renderer.ts`, `ink.ts` |

Hands go to the grips each gun declares, so a new gun needs no new pose.

## Sizes

Every pose uses 100 px per metre, so a helmet is the same size standing and prone. A standing
soldier fits the usual 128×128 canvas with the helmet on the center. **A prone soldier needs
256×256**, and its center is the lower back, so the game must accept a second canvas size before
prone layers can be used. The sprites face +x, and masks use the red / green channels as primary /
secondary, like the modular loadout art; see Army colors for the third.

## Animations and sprite sheets

The lab plays the 43 animations in `src/content/soldier-clips.ts` and turns them into sprite sheets
at 8, 12, 16, 24 or 30 frames a second. **Save sheet** gives the soldier drawn whole in the gear he has on,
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

`Go_Prone`, `Stand_Up` and `Crawl` are not from the pack: they are blended between our own poses
(`dropPose` and `crawlPose` in `soldier-poses.ts`).

## In the game

F2 (the gear on a phone) → **Soldiers**: old or 3D art, 24 / 12 / 8 frames a second, high or low
detail, and the enemy's colors. Our colors are per class, picked in the loadout screen
(`class-colors-store.ts`). Changes show at once. 3D is the default.

`npm run bake:soldiers` renders what `src/content/soldier-pack.ts` lists into `assets/soldiers/`
(`--only <sheet>` for some of them, `--preview dir` to also get them in color) and prints how big
each sheet is. **Run it again after changing a pose, the gear or an action.**

- **Pieces.** Legs and upper body are separate pictures. The chest is pinned in place, so any frame
  of the legs fits any frame of the arms: reloading on the run needs no pictures of its own.
  Sprinting and going prone move everything, so there each piece is rendered per frame.
- **Files.** `wear_<armor>` has the body, vest and helmet; `arms_<armor>_<gun>` has the arms with
  the gun (one piece, because the arms' shape depends on the gun); `worn` has the loadouts' gear
  (`src/render/soldier3d/worn.ts`), one layer that fits every armor. Frames are trimmed, equal ones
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
- **Deaths.** `src/content/soldier-deaths.ts` lists the falls: a shove per joint and how long the legs
  hold. The bake drops a ragdoll (`src/render/soldier3d/ragdoll.ts`) for each and records it; no
  physics runs in the game. To add one, add a line there, put it in `FALLS_BY_WAY` and rebake with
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
  --points` measures muzzles, joints and heads again in seconds, without rendering.
- **Heads.** The bake also measures where the head is in every pose (`src/content/soldier-heads.json`): the
  game's headshots go there.
- **Vehicles.** `src/content/vehicle-pack.ts` lists them; the stand-in models are in
  `src/render/soldier3d/vehicles.ts`. One sheet each: hull per body (tracks and wheels as a loop paced
  by distance, `vehicle-motion.ts`), gun per weapon (a short recoil), and wrecks. The gun turns on
  its mount by the aim. Plain `tank`, `truck` and `sidecar` (enemies) look as the player's start out.
- **Still the old art:** the arrival truck and boat, and the other pictures in menus. What remains is listed in
  `todos/3d-art.md`.

Measured with 200 running soldiers in 10 looks, in a container without a graphics card: 0.2 ms a
frame to place them with the old art, 0.5 to 0.7 ms with this. Textures: 26 MB at 12 fps, 44 MB at
24, 7 MB at 12 with low detail. The debug overlay (F2 → Debug) shows the current number.

## Army colors

Three colors, picked by the player and put on after rendering: primary (uniform, helmet shell),
secondary (cuffs, straps, pouches, helmet band) and tertiary (armbands, stars, pack badges). Which part
is which is set per piece of gear in `gear.ts`, so masks are never traced by hand.

Every sprite, layer and sheet is saved three ways:

| File | What it is |
| --- | --- |
| `<name>.png` | Painted in the colors chosen in the lab |
| `bare_<name>.png` | Finished, with paintable parts in grey: the one to recolor |
| `mask_<name>.png` | How much of each pixel is primary (red), secondary (green), tertiary (blue) |

`paintArmy` in `src/content/army-colors.ts` puts colors on a bare sprite. It uses the same formula as
`recolorPixels` in the modular loadout work, plus the third color; grey 100 comes out as the exact
color picked, and darker grey as its shadow.

## The four armors

The ids are the loadouts' (`light`, `medium`, `heavy`, `ghillie`). A helmet hides most of a soldier from
straight above, so each armor has its own outline and color blocks rather than its own details:

| Armor | What sets it apart at 32 px |
| --- | --- |
| Light | Beret flopped to one side with hair showing, bare forearms, thin vest with pockets, no pack |
| Medium | Helmet cut away over headphones, small pack |
| Heavy | Grey plates over both shoulders and the back, big striped helmet, pads on elbows, knees and shins |
| Ghillie | Leaves from head to shin, no clean edge; primary at three strengths, streaked with secondary, flecked with tertiary |

Hard parts are in `armor.ts`, clothing in `rig.ts` (`dress`), leaves in `leaves.ts`. Every pose, animation
and gun works with all four. Armor changes the body and arms as well as the vest (rolled sleeves,
shoulder plates, leaves), so all four layers are made per armor: `<pose>_<armor>_<layer>.png`.

Before and after: `docs/art/review/soldier-lab-armors.png`.

## Fire and reload

`src/content/soldier-actions.ts` keyframes what the gun, left hand and magazine do. Actions play on
top of any pose or animation (prone reload, reload while walking), and work for every gun, because
each gun says where its magazine is. `--actions` renders them for both still poses.

## The guns and riot helmet

`gear.glb` holds a carbine, SMG and sniper rifle from Quaternius's Ultimate Gun Pack and the helmet of
the SWAT character from his Ultimate Modular Men (both CC0), scaled to fit, with loose magazines split off.
They came from copies at `github.com/sudarsan2507-hue/last_ligth` and `github.com/ncpawlak/streetlawgame`.
The service rifle, shotgun, machine gun, bazooka, flamethrower, shield, the other headgear and all the
armor are simple shapes made in code. A standing soldier with the
sniper rifle needs a 192×192 canvas; the other guns fit in 128×128.

## The body

`assets/models/quaternius/` holds the mannequin and animations from the **free (Standard) edition** of
Quaternius's Universal Animation Library (CC0, license beside them), split into two files and slimmed
down: `mannequin.glb` without animations, `animations.glb` without the body, finger tips or scaling.
The official site couldn't be reached when they were added, so they came from a copy at
`github.com/Code430Packs/Art-Sources` (release `ual1-standard-v1`). `climb.glb` is one clip (`ClimbUp_1m`) of the free edition of his **Universal Animation Library 2** (also
CC0), slimmed the same way; the owner downloaded it from the official site. The paid edition of the
first library has 120+ clips on the same skeleton, including crawling and strafing in every direction.

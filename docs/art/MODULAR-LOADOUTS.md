# Modular infantry artwork

The modular artwork lives in [assets/loadout](../../assets/loadout/). It follows the
existing baseless, overhead miniature style. The original light rifleman still assembles
pixel-for-pixel in its default colors.

## Layer contract

| Property | Value |
| --- | --- |
| Source sprites | 128×128 RGBA PNG, with a common pivot at (64, 64) and +x forward |
| Draw order | Standing uniform or ghillie, held weapon pose, helmet. Prone uses a separate arms-and-rifle pose underneath the flat torso and headgear. |
| Weapon pose | One layer with both sleeves, hands, the held weapon and its visible details. Sidearm artwork is shared across classes. |
| Figure scale | 100 art px per logical soldier diameter, with the existing 1.6× figure multiplier |
| Color mask | Same-size RGB PNG. Red marks primary, green marks secondary, and blue reserves tertiary. Black preserves the underlying paint. |
| Grid icon | 64×64 RGBA PNG, centered silhouette inside approximately 53×53 px |

Keep the sleeve roots attached at the shoulders and let the helmet occlude arms where
they overlap. Future reload poses can replace the whole weapon layer while keeping the
uniform and armor registered. The loadout menu cycles primary, equipped sidearm, and
Recon's prone pose. The prone torso lies flat. One leg extends straight back. The other thigh angles outward and its boot tucks inward, following the overhead pose reference. Light trousers, reinforced medium trousers and leaf-covered ghillie trousers each have separate artwork. Its three rifle silhouettes share the prone arm stance. These are still poses for review. The battlefield continues to use
the existing standing appearance selection from the recorded kit ID. Gear choices stay
in the loadout data and UI and have no layer on the figure.

## Paint regions

Trace masks along the edges of the painted parts as full shapes. Use the source art's
shading inside each region. The primary color covers sleeves, the helmet shell and most
whole ghillie leaves. The shell and primary leaves use a darker tint. Secondary covers
cuffs, helmet brims and webbing, visible weapon straps where authored, and a smaller
group of whole ghillie leaves. Patches, insignia and magazines use the reserved tertiary
channel as their artwork is authored. Skin, barrels, wood and bare metal keep their
original paint. The two available selectors are saved per class on the current device.

The portrait and battlefield use the same paint compositor. Modular enemies use the
same layers with fixed charcoal and slate shades. Full-figure legacy sprites retain
their original paint until they have individually authored parts. Missing required
layers fall back to the legacy figure. Missing masks leave the corresponding layer
unpainted.

## Adding or reviewing art

1. Create the weapon pose or clothing PNG and trace its masks against the same canvas.
   Add the keys in `src/content/loadout-art.ts` and regenerate `assets/ASSETS.md`.
2. Review the figure at phone preview size and at gameplay size. Tap the portrait in
   Loadouts from `/?scene=campaign` to inspect each applicable pose.
3. Use `/?scene=gallery&loadout=1` to check the existing standing combinations, facing,
   team colors and legacy fallback through the game renderer.

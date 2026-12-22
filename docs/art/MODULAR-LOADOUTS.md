# Modular infantry artwork

Issue #84 pilots one infantry body, three armor weights and three interchangeable weapons.
The source layers and 64×64 icons live in [assets/loadout](../../assets/loadout/).
They follow the existing baseless infantry renderer and overhead miniature art direction.

## Layer contract

| Property | Value |
| --- | --- |
| Figure layer | 128×128 RGBA PNG, including empty space |
| Pivot and facing | (64, 64) in canvas coordinates, with +x forward |
| Attachment | Body and helmet on the center pivot. Weapon grips follow the right flank near y=78. The weapon defines the off-hand grip, so author its hands alongside it. |
| Draw order | Existing scene shadow, optional medkit pack, body and webbing, armor, weapon or shield, hands, helmet, existing combat overlays. The helmet occludes the arms wherever their silhouettes meet. The ghillie cape and hood substitute for body, webbing and helmet. |
| Figure scale | 100 art px per logical soldier diameter, with the existing 1.6× figure multiplier |
| Animation | Still layers. The renderer rotates the assembled figure as one image and applies the existing movement interpolation, echo opacity, fog and hit flash. Fallen soldiers use the existing casualty art. |
| Palette | Olive and khaki for allies, slate for enemies. Weapon geometry and hands are shared. |
| Transparency | Leave at least 2 px clear around the canvas. Keep cast shadows and background out of each layer. |
| Grid icon | 64×64 RGBA PNG, centered silhouette inside approximately 53×53 px. Review at 32×32 CSS px on a dark tile. |

The light kit uses the original rifleman’s uniform, webbing, helmet and grip pixels. Medium and heavy armor add plates to that silhouette. The ghillie layer retains the original sniper’s ragged strips and hood, with the original gun removed so a held weapon can be composited separately. The shield reuses the original shield arc and forward grip silhouette. The medkit pack attaches behind the body.

## Issue #83 handoff

The art IDs in [loadout-art.ts](../../src/content/loadout-art.ts) are provisional references
that the catalog can store independently of class and item IDs.

| Catalog field | Pilot artwork IDs |
| --- | --- |
| Armor | `light`, `medium`, `heavy`, `ghillie` |
| Held weapon | `semi_auto_rifle`, `drum_smg`, `assault_rifle`, `shield`, `scoped_rifle` |
| Visible accessory | `medkit` |
| Equipment icon | `medkit`, `frag_grenade`, `binoculars`, `gear_placeholder` |

The loadout menu and battlefield share `artForLoadout`. Rifle, SMG, shield and sniper loadouts
use the modular layers, and medkits add a visible pack. The SMG uses the available drum
sprite. Weapons without modular art keep their original full figure. Recorded soldiers
derive art from their recorded kit ID. Soldier views may provide an explicit
`loadoutArt` override for review fixtures. Unknown IDs and missing required layers use
the role sprite. A missing accessory layer is skipped. The renderer caches assembled textures by armor, weapon, palette
and visible accessory. Shared texture pages draw the assembled figures in the same batch.

For grid tiles, resolve the PNG with `optionalAssetUrl(loadoutIconKey(id))`. Unknown IDs use the
generic supply-crate illustration. Keep the item's own text label visible. If the placeholder
image is unavailable, the label still identifies the tile.

## Adding art

1. Author the full transparent canvas. Name the PNG with the matching pattern
   (`armor_<id>_ally.png`, `weapon_<id>.png`, `hands_<id>.png` or `icon_<id>.png`).
   Use one painted source for both teams. Weapon variants can share artwork IDs.
2. Register the ID and its layer names in `src/content/loadout-art.ts`. The asset manifest
   automatically picks them up. Register a weapon in the hands list only when it has a hands layer.
3. Check the result at `/?scene=gallery&loadout=1` and at phone width. The gallery exercises
   all nine pilot armor/weapon pairings, a rotating soldier that cycles weapons,
   ally/echo/enemy styling, a shield, ghillie clothing and the legacy fallback.
   Its header shows the grid icons at 32 px. Open Loadouts from `/?scene=campaign` to check
   the interactive preview as equipment changes.
4. Edit the layered PNGs in place. Use the original sprites in `assets/miniatures` as the reference
   for scale, paint, silhouette and grip position.

The assembled figures can be reused by all six classes. Class-specific body shapes, additional accessories,
held sidearms and the remaining catalog icons are follow-up artwork. The preview reflects equipment at deployment. Gear with no visible layer
keeps its existing tile and description.

## Soldier colors

The loadout screen saves primary and secondary preset choices per class on this device.
Olive green retains the hand-painted original palette. Navy blue and crimson red recolor
only the selected material. The same portrait and battlefield code uses the current local
class preference, including when drawing echoes. Palette choices are cosmetic and do not
change kit IDs, campaign saves or network messages.

A paintable 128×128 PNG has one matching RGB mask. Red weights the primary color, green
weights the secondary color, and blue is reserved. Black keeps the original pixels.
Paint the mask over fabric, helmet or armor surfaces and leave weapons, skin, and trim
clear. Register a new mask alongside the layer or legacy figure it belongs to. Missing
masks retain the original paint. Modular enemies use the same source layers with fixed
charcoal and slate-gray colors. Legacy enemy figures keep their existing art.

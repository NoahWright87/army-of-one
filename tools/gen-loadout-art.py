"""Regenerate the modular miniature pilot PNGs with Python 3 and Pillow."""
from pathlib import Path
from random import Random

from PIL import Image, ImageColor, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "assets/loadout"
SIZE = 128
AA = 3
INK = "#201b16"
STEEL = "#494d4b"
EDGE = "#94998d"
WOOD = "#835839"
SKIN = "#bf906a"


def canvas():
    return Image.new("RGBA", (SIZE * AA, SIZE * AA))


def coords(values):
    return tuple(round(value * AA) for value in values)


def box(image, bounds, color, radius=4, width=3):
    ImageDraw.Draw(image).rounded_rectangle(
        coords(bounds), radius * AA, color, INK if width else None, width * AA
    )


def oval(image, bounds, color, width=3):
    ImageDraw.Draw(image).ellipse(
        coords(bounds), color, INK if width else None, width * AA
    )


def line(image, points, color, width):
    ImageDraw.Draw(image).line(coords(points), color, width * AA)


def texture(image):
    """Small deterministic paint variation with no directional lighting."""
    image = image.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    rng = Random(84)
    for y in range(SIZE):
        for x in range(SIZE):
            r, g, b, a = image.getpixel((x, y))
            if a < 225:
                continue
            grain = rng.randrange(-8, 9)
            image.putpixel((x, y), tuple(max(0, min(255, c + grain)) for c in (r, g, b)) + (a,))
    return image


def body(uniform, seam):
    image = canvas()
    oval(image, (30, 34, 88, 96), uniform, 4)
    oval(image, (39, 35, 71, 57), uniform)
    oval(image, (40, 76, 73, 96), uniform)
    oval(image, (67, 66, 96, 85), uniform)
    line(image, (42, 51, 47, 63, 43, 78), seam, 3)
    return image


def armor(style, cloth, trim):
    image = canvas()
    if style == "ghillie":
        for x, y in [(49, 43), (38, 51), (34, 65), (40, 79),
                     (49, 88), (58, 43), (54, 55), (47, 69), (58, 83)]:
            box(image, (x - 10, y - 9, x + 11, y + 9), cloth, 5)
            line(image, (x - 6, y - 5, x + 5, y + 4), trim, 3)
            line(image, (x - 6, y + 2, x + 3, y + 7), trim, 2)
        return image
    if style == "heavy":
        for y in (32, 77):
            box(image, (40, y, 71, y + 21), cloth, 8)
            box(image, (45, y + 5, 66, y + 15), trim, 4, 0)
        box(image, (29, 48, 53, 83), cloth, 7)
    elif style == "medium":
        box(image, (31, 43, 54, 86), cloth, 8)
    else:
        box(image, (37, 41, 51, 86), cloth, 5)
    for y in ((55, 71) if style == "light" else (48, 64, 78)):
        box(image, (34, y, 48, y + 12), trim, 4, 2)
        line(image, (38, y + 5, 45, y + 5), cloth, 2)
    return image


def helmet(shell, crown, enemy):
    image = canvas()
    rim = (43, 45, 80, 84) if enemy else (44, 45, 81, 82)
    oval(image, rim, shell, 4)
    oval(image, (48, 48, 78, 79), crown, 2)
    color = ImageColor.getrgb(crown)
    for radius in range(13, 0, -1):
        lift = (13 - radius) * 2
        lit = tuple(min(255, channel + lift) for channel in color)
        oval(image, (63 - radius, 63 - radius, 63 + radius, 63 + radius), lit, 0)
    return image


def weapon(style):
    image = canvas()
    if style == "shield":
        draw = ImageDraw.Draw(image)
        draw.arc(coords((44, 29, 101, 99)), -67, 67, INK, 13 * AA)
        draw.arc(coords((44, 29, 101, 99)), -67, 67, STEEL, 9 * AA)
        draw.arc(coords((44, 29, 101, 99)), -63, 63, EDGE, 2 * AA)
        return image
    if style == "semi_auto_rifle":
        box(image, (60, 74, 108, 83), WOOD)
        box(image, (101, 75, 121, 81), STEEL, 2, 2)
        box(image, (77, 73, 96, 82), STEEL, 3, 2)
        line(image, (79, 76, 91, 76), EDGE, 1)
    elif style == "drum_smg":
        oval(image, (82, 75, 100, 93), STEEL)
        oval(image, (87, 80, 95, 88), EDGE, 2)
        box(image, (62, 74, 109, 83), STEEL)
        box(image, (62, 74, 76, 83), WOOD)
        line(image, (81, 77, 101, 77), EDGE, 2)
    else:
        box(image, (62, 73, 111, 83), STEEL)
        box(image, (108, 75, 119, 81), STEEL, 2, 2)
        box(image, (84, 79, 95, 94), STEEL, 3)
        box(image, (62, 74, 75, 84), WOOD)
        box(image, (98, 72, 109, 83), WOOD, 3, 2)
        line(image, (77, 76, 96, 76), EDGE, 2)
    return image


def hands(style):
    image = canvas()
    oval(image, (65, 72, 76, 84), SKIN, 2)
    x = {"semi_auto_rifle": 100, "drum_smg": 96, "assault_rifle": 103}[style]
    oval(image, (x - 5, 77, x + 5, 86), SKIN, 2)
    return image


def armor_icon(style, cloth, trim):
    if style == "ghillie":
        return armor(style, cloth, trim)
    image = canvas()
    draw = ImageDraw.Draw(image)
    points = [(35, 41), (49, 32), (55, 45), (73, 45), (79, 32), (93, 41),
              (87, 62), (91, 96), (37, 96), (41, 62)]
    pixels = [coords(point) for point in points]
    draw.polygon(pixels, fill=cloth)
    draw.line(pixels + pixels[:1], fill=INK, width=5 * AA, joint="curve")
    if style == "light":
        line(image, (45, 47, 52, 65, 74, 65, 83, 47), trim, 6)
    if style == "medium":
        box(image, (46, 54, 82, 77), trim, 6)
    if style == "heavy":
        box(image, (39, 47, 89, 82), trim, 6, 4)
        line(image, (44, 65, 84, 65), cloth, 4)
    box(image, (43, 82, 60, 93), trim, 4, 2)
    box(image, (68, 82, 85, 93), trim, 4, 2)
    return image


def shield_icon():
    image = canvas()
    box(image, (37, 28, 91, 101), STEEL, 14, 5)
    box(image, (45, 37, 83, 92), "#747b70", 10, 2)
    oval(image, (55, 54, 73, 72), EDGE)
    return image


def icon(image, angle=0):
    image = texture(image)
    if angle:
        image = image.rotate(angle, Image.Resampling.BICUBIC)
    image = image.crop(image.getbbox())
    image.thumbnail((53, 53), Image.Resampling.LANCZOS)
    tile = Image.new("RGBA", (64, 64))
    tile.alpha_composite(image, ((64 - image.width) // 2, (64 - image.height) // 2))
    return tile


OUT.mkdir(exist_ok=True)
FACTIONS = {
    "ally": ("#5c633e", "#78805a", "#666f42", "#7d8656", "#877854", "#b4a06c"),
    "enemy": ("#5b6466", "#767d79", "#444d50", "#677374", "#5b5852", "#91928a"),
}
for faction, (uniform, seam, shell, crown, cloth, trim) in FACTIONS.items():
    layers = {"body": body(uniform, seam), "helmet": helmet(shell, crown, faction == "enemy")}
    for style in ("light", "medium", "heavy", "ghillie"):
        colors = ("#535638", "#91845b") if style == "ghillie" else (cloth, trim)
        layers[f"armor_{style}"] = armor(style, *colors)
        if faction == "ally":
            icon(armor_icon(style, *colors)).save(OUT / f"icon_{style}.png")
    for name, layer in layers.items():
        texture(layer).save(OUT / f"{name}_{faction}.png")

for style in ("semi_auto_rifle", "drum_smg", "assault_rifle", "shield"):
    layer = weapon(style)
    texture(layer).save(OUT / f"weapon_{style}.png")
    tile = icon(shield_icon()) if style == "shield" else icon(layer, angle=25)
    tile.save(OUT / f"icon_{style}.png")
    if style != "shield":
        texture(hands(style)).save(OUT / f"hands_{style}.png")

# A generic supply crate marks gear entries whose individual artwork is pending.
crate = canvas()
box(crate, (29, 34, 99, 94), "#847555", 9, 5)
box(crate, (36, 42, 92, 86), "#a28c63", 5)
for x in (43, 79):
    box(crate, (x, 35, x + 8, 93), STEEL, 2, 2)
line(crate, (58, 63, 70, 63), INK, 5)
icon(crate).save(OUT / "icon_gear_placeholder.png")

medkit = canvas()
box(medkit, (35, 41, 93, 93), "#9b6746", 9, 5)
box(medkit, (53, 34, 75, 46), STEEL, 4)
box(medkit, (48, 55, 80, 81), "#cbc6a1", 4, 2)
box(medkit, (54, 65, 74, 72), "#7a4a3e", 2, 0)
icon(medkit).save(OUT / "icon_medkit.png")

pack = canvas()
box(pack, (19, 51, 37, 77), "#846048", 5)
box(pack, (22, 57, 32, 70), "#b6a783", 3, 2)
line(pack, (24, 64, 30, 64), "#754938", 2)
texture(pack).save(OUT / "accessory_medkit.png")

grenade = canvas()
oval(grenade, (41, 45, 88, 101), "#62694b", 5)
box(grenade, (52, 34, 77, 53), STEEL, 4)
oval(grenade, (72, 29, 92, 46), EDGE, 3)
for y in (61, 73, 85):
    line(grenade, (48, y, 80, y), "#414636", 3)
line(grenade, (64, 53, 64, 95), "#414636", 3)
icon(grenade).save(OUT / "icon_frag_grenade.png")

binoculars = canvas()
box(binoculars, (33, 55, 95, 74), STEEL)
for x in (31, 72):
    box(binoculars, (x, 38, x + 25, 89), STEEL, 8, 4)
    box(binoculars, (x - 2, 75, x + 27, 92), "#697c76", 5)
    line(binoculars, (x + 6, 48, x + 19, 48), EDGE, 2)
icon(binoculars).save(OUT / "icon_binoculars.png")

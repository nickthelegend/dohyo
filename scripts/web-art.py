"""The app's pictures from the drawings: scenes edge to edge, figures and things cut to the drawing on a clear square.
The fighters in the ring have their own script, fighter-belts.py.

    python3 scripts/web-art.py <folder with <name>.png> [name ...]      (needs Pillow, fonttools and brotli; with names, only those scenes and objects, or share-card)

Writes apps/web/public/art/<name>.webp for the drawings it finds, and says which are missing.
"""
import io
import re
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

RAW = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "apps/web/public/art"
PRODUCT = re.search(r'PRODUCT = "(\w+)"', (ROOT / "packages/sdk/src/brand.ts").read_text()).group(1)
LINE = ["Your coin pushes.", "Theirs pushes back."]
WHAT = "Sumo on live prices"
# Scenes: the longest side they are ever shown at on a wide desk, twice for sharp screens where it stays light.
SCENES = {"royale-floor": 1536, "royale-floor-tall": 1536, "ring-night": 1536, "ring-tall": 1024, "push-wide": 1536, "push-tall": 1024, "nose-to-nose": 1536, "bell-strike": 1536, "pot-night": 1536, "squad-house": 1536, "royale-ring": 1536, "tunnel": 1536, "winner": 1536, "training": 1536, "banner-shelf": 1536}
# Kaji's moods, twice the size they are shown at: 230 px at most, but these three also stand 480 px wide on a desk,
# so they have a second file for that.
KAJI = ["ready", "win", "lost", "sit", "waving", "thinking", "waiting", "searching", "cheering", "shrugging", "asleep", "sad", "storm", "refund", "setup", "rankup"]
LARGE = {"searching", "cheering", "refund"}
# Things on a clear ground, and the files they become: those keep the names and sizes of the first set, so a new drawing
# changes nothing else. The largest place shows one 150 px wide, a tab 42.
OBJECTS = {
    "hands": [("tile-clash", 640)],
    "belts": [("tile-squads", 640)],
    "three": [("tab-squads", 160)],
    "bubbles": [("tab-chats", 160)],
    "ring": [("tab-play", 160), ("tab-rooms", 160)],
    "fan": [("scroll-quill", 640)],
    "house": [("tab-home", 160), ("crest", 640)],
    "cup": [("trophy", 640)],
    "steps": [("podium", 640)],
    "crown": [("tile-royale", 640)],
    "pot": [("royale-cup", 640)],
    "scale": [("stakes-scale", 640)],
    "bell": [("bell", 640)],
    "chest": [("escrow-chest", 640)],
    "lots": [("amphora-lots", 640)],
    "payday": [("payday", 640)],
    "clappers": [("radar", 640)],
    "lock": [("reflector-shield", 640)],
    "lantern": [("oracle-lighthouse", 640)],
    "tea": [("empty", 640)],
    "cushion": [("empty-ring", 640)],
    "stand": [("laurel-empty", 640)],
    "hourglass": [("sundial", 640)],
    "tab-face-light": [("tab-face", 160)],
    "mark": [("ring-mark", 256), ("ring-mark-512.png", 512), ("ring-icon-64.png", 64)],
    **{f"rank-{i + 1}": [(f"rank-{r}", 512)] for i, r in enumerate(["straw", "bronze", "silver", "gold", "cyan", "black"])},
}
# Cut to its edges instead of a square: a stand on the floor of a royale, placed by its own outline.
EDGES = {"block": 480}
# The ring once more with a white band: on a phone it stands on the cyan Play button, where a cyan band is a hole.
WHITE = {"ring": "tab-play-white"}
MOST = 400_000


def write(im, name):
    for quality in (82, 76, 70, 62):
        im.save(OUT / f"{name}.webp", quality=quality, alpha_quality=90, method=6)
        if (OUT / f"{name}.webp").stat().st_size < MOST:
            return
    sys.exit(f"{name} stays over {MOST} bytes")


def thing(name):
    """An object in the middle of its square, as large as it goes."""
    im = Image.open(RAW / f"{name}.png").convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox())
    for file, side in OBJECTS[name]:
        k = side * 0.96 / max(im.size)
        small = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        square.alpha_composite(small, ((side - small.width) // 2, (side - small.height) // 2))
        if file.endswith(".png"):
            square.save(OUT / file, optimize=True)
        else:
            write(square, file)
            if name in WHITE and file == "tab-play":
                write(white(square), WHITE[name])


def white(im):
    """Cyan becomes rice white, as light as it was, so the ink around it stays smooth."""
    im = im.copy()
    at = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = at[x, y]
            if b > r * 1.25 and g > r * 1.25:
                k = min(1, max(g, b) / 240)
                at[x, y] = (round(242 * k), round(238 * k), round(226 * k), a)
    return im


def edges(name):
    im = Image.open(RAW / f"{name}.png").convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox())
    write(im.resize((EDGES[name], round(im.height * EDGES[name] / im.width)), Image.LANCZOS), name)


def scene(name):
    im = Image.open(RAW / f"{name}.png").convert("RGB")
    im.thumbnail((SCENES[name], SCENES[name]), Image.LANCZOS)
    write(im, name)


# The card a shared link shows: 1200 x 630, as link previews want it. The pair stands right; the name, what it is
# and the first line of the landing page left, in the app's own typefaces.
def face(family, weight, size, style="normal"):
    """A typeface of the app at one weight. Pillow reads TrueType only, so the web font is unpacked first (fonttools, brotli)."""
    font = TTFont(ROOT / f"apps/web/node_modules/@fontsource-variable/{family}/files/{family}-latin-wght-{style}.woff2")
    font.flavor = None
    raw = io.BytesIO()
    font.save(raw)
    raw.seek(0)
    f = ImageFont.truetype(raw, size)
    axes = [a["default"] for a in f.get_variation_axes()]
    f.set_variation_by_axes([weight, *axes[1:]])
    return f


def spaced(draw, at, text, font, spacing, fill="#eefbfd"):
    x, y = at
    for c in text:
        draw.text((x, y), c, font=font, fill=fill)
        x += font.getlength(c) + spacing


def share_card():
    card = Image.new("RGB", (1200, 630), "#000507")
    pair = Image.open(RAW / "share-card.png").convert("RGB").resize((1010, 673), Image.LANCZOS)
    fade = Image.linear_gradient("L").rotate(90).resize((160, 673))
    mask = Image.new("L", pair.size, 255)
    mask.paste(fade, (0, 0))
    card.paste(pair, (190, -22), mask)
    draw = ImageDraw.Draw(card)
    ring = Image.open(OUT / "ring-mark.webp").convert("RGBA").resize((72, 72), Image.LANCZOS)
    card.paste(ring, (56, 56), ring)
    spaced(draw, (142, 52), PRODUCT.lower(), face("inter", 800, 58, "italic"), -2.6)
    spaced(draw, (58, 182), WHAT, face("readex-pro", 600, 32), -0.6, "#19e6f5")
    for i, line in enumerate(LINE):
        spaced(draw, (56, 232 + i * 62), line, face("readex-pro", 600, 50), -1.5)
    card.save(OUT / "share-card.jpg", quality=88, optimize=True)


if sys.argv[2:]:
    for name in sys.argv[2:]:
        share_card() if name == "share-card" else (scene if name in SCENES else edges if name in EDGES else thing)(name)
    sys.exit()

missing = []
for name in [*SCENES, *EDGES]:
    if (RAW / f"{name}.png").exists():
        (scene if name in SCENES else edges)(name)
    else:
        missing.append(name)


def figure(pose, side, name):
    """One mood on a clear square. Feet on the lower edge, so figures side by side stand on one floor."""
    im = Image.open(RAW / f"kaji-{pose}.png").convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox())
    k = side * 0.98 / max(im.size)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.alpha_composite(im, ((side - im.width) // 2, side - im.height))
    write(square, name)


for pose in KAJI:
    if not (RAW / f"kaji-{pose}.png").exists():
        missing.append(f"kaji-{pose}")
        continue
    figure(pose, 640 if pose in LARGE else 480, f"kaji-{pose}")
    if pose in LARGE:
        figure(pose, 960, f"kaji-{pose}-960")


share_card()
print("missing:", ", ".join(missing) or "nothing")

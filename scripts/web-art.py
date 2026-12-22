"""The app's pictures from the drawings: scenes edge to edge, figures and things cut to the drawing on a clear square.
The fighters in the ring have their own script, fighter-belts.py.

    python3 scripts/web-art.py <folder with <name>.png> [name ...]      (needs Pillow; with names, only those objects)

Writes apps/web/public/art/<name>.webp for the drawings it finds, and says which are missing.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

RAW = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "apps/web/public/art"
# Scenes: the longest side they are ever shown at on a wide desk, twice for sharp screens where it stays light.
SCENES = {"ring-night": 1536, "ring-tall": 1024, "push-wide": 1536, "push-tall": 1024, "nose-to-nose": 1536, "bell-strike": 1536, "pot-night": 1536, "squad-house": 1536, "royale-ring": 1536, "tunnel": 1536, "winner": 1536, "training": 1536, "banner-shelf": 1536}
# Kaji's moods, twice the size they are shown at: 230 px at most, but these three also stand 480 px wide on a desk,
# so they have a second file for that.
KAJI = ["ready", "win", "lost", "sit", "waving", "thinking", "waiting", "searching", "cheering", "shrugging", "asleep", "sad", "storm", "refund", "setup", "rankup"]
LARGE = {"searching", "cheering", "refund"}
# Things on a clear ground, and the files they become: those keep the names and sizes of the first set, so a new drawing
# changes nothing else. The largest place shows one 150 px wide, a tab 34.
OBJECTS = {
    "hands": [("tile-clash", 640)],
    "belts": [("tile-squads", 640), ("tab-squads", 160)],
    "ring": [("tab-play", 160), ("tab-rooms", 160)],
    "fan": [("scroll-quill", 640)],
    "house": [("tab-home", 160), ("crest", 640)],
    "cup": [("trophy", 640)],
    "steps": [("podium", 640)],
    "bell": [("bell", 640)],
    "chest": [("escrow-chest", 640)],
    "lots": [("amphora-lots", 640)],
    "clappers": [("radar", 640)],
    "lock": [("reflector-shield", 640)],
    "lantern": [("oracle-lighthouse", 640)],
    "tea": [("empty", 640)],
    "cushion": [("empty-ring", 640)],
    "stand": [("laurel-empty", 640)],
    "hourglass": [("sundial", 640)],
    **{f"rank-{i + 1}": [(f"rank-{r}", 512)] for i, r in enumerate(["bronze", "silver", "gold", "platinum", "obsidian", "diamond"])},
}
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
        write(square, file)


if sys.argv[2:]:
    for name in sys.argv[2:]:
        thing(name)
    sys.exit()

missing = []
for name, side in SCENES.items():
    if not (RAW / f"{name}.png").exists():
        missing.append(name)
        continue
    im = Image.open(RAW / f"{name}.png").convert("RGB")
    im.thumbnail((side, side), Image.LANCZOS)
    write(im, name)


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


# Where his head is in kaji-ready.
HEAD = (560, -20, 1090, 510)


def badge(size, ground, rim, width):
    """Kaji's head in a round badge: his topknot stands over the rim's inside, his shoulders end at it."""
    n = 1024
    head = Image.open(RAW / "kaji-ready.png").convert("RGBA").crop(HEAD).resize((n, n), Image.LANCZOS)
    disc = Image.new("L", (n, n), 0)
    ImageDraw.Draw(disc).ellipse((8, 8, n - 8, n - 8), fill=255)
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    im.paste(Image.new("RGBA", (n, n), ground), (0, 0), disc)
    im.paste(Image.alpha_composite(im, head), (0, 0), disc)
    ImageDraw.Draw(im).ellipse((8, 8, n - 8, n - 8), outline=rim, width=width)
    return im.resize((size, size), Image.LANCZOS)


# The name's mark, the browser tab's and the home screen's, the You tab, and the card a shared link shows.
badge(256, "#06181d", "#d4af37", 44).save(OUT / "kaji-mark.webp", quality=90, method=6)
badge(512, "#06181d", "#d4af37", 44).save(OUT / "kaji-mark-512.png", optimize=True)
badge(64, "#06181d", "#d4af37", 60).save(OUT / "kaji-icon-64.png", optimize=True)
badge(160, "#19e6f5", "#0b8fa0", 60).save(OUT / "kaji-tab.webp", quality=90, method=6)
Image.open(RAW / "push-wide.png").convert("RGB").resize((1200, 800), Image.LANCZOS).save(OUT / "share-push.jpg", quality=86, optimize=True)
print("missing:", ", ".join(missing) or "nothing")

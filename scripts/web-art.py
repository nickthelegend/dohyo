"""The app's pictures from the drawings: scenes edge to edge, figures and things cut to the drawing on a clear square.
The fighters in the ring have their own script, fighter-belts.py.

    python3 scripts/web-art.py <folder with <name>.png>      (needs Pillow)

Writes apps/web/public/art/<name>.webp for the drawings it finds, and says which are missing.
"""
import sys
from pathlib import Path

from PIL import Image

RAW = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "apps/web/public/art"
# Scenes: the longest side they are ever shown at on a wide desk, twice for sharp screens where it stays light.
SCENES = {"ring-night": 1536, "ring-tall": 1024, "push-wide": 1536, "push-tall": 1024, "nose-to-nose": 1536, "bell-strike": 1536, "pot-night": 1536, "squad-house": 1536, "royale-ring": 1536, "tunnel": 1536, "winner": 1536, "training": 1536, "banner-shelf": 1536}
KAJI = ["ready", "win", "lost", "sit", "waving", "thinking", "waiting", "searching", "cheering", "shrugging", "asleep", "sad"]
SQUARE = 640
MOST = 400_000


def write(im, name):
    for quality in (82, 76, 70, 62):
        im.save(OUT / f"{name}.webp", quality=quality, alpha_quality=90, method=6)
        if (OUT / f"{name}.webp").stat().st_size < MOST:
            return
    sys.exit(f"{name} stays over {MOST} bytes")


missing = []
for name, side in SCENES.items():
    if not (RAW / f"{name}.png").exists():
        missing.append(name)
        continue
    im = Image.open(RAW / f"{name}.png").convert("RGB")
    im.thumbnail((side, side), Image.LANCZOS)
    write(im, name)
for name in [f"kaji-{pose}" for pose in KAJI]:
    if not (RAW / f"{name}.png").exists():
        missing.append(name)
        continue
    im = Image.open(RAW / f"{name}.png").convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox())
    # Feet on the lower edge and a little air on the other sides, so figures side by side stand on one floor.
    k = SQUARE * 0.98 / max(im.size)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    square = Image.new("RGBA", (SQUARE, SQUARE), (0, 0, 0, 0))
    square.alpha_composite(im, ((SQUARE - im.width) // 2, SQUARE - im.height))
    write(square, name)
print("missing:", ", ".join(missing) or "nothing")

"""More looks for the player portraits, like a fighting game's player 2: cyan turned gold (and gold turned cyan), and
cyan turned marble, each on the ground it was drawn on, on sea and on stone. Skin and line work stay as drawn.
The owl in the other corner of the ring is the same drawing with its cyan turned marble.

    python3 scripts/portrait-colours.py        (needs Pillow and numpy)
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ART = Path(__file__).resolve().parent.parent / "apps/web/public/art"
# av-2 and av-7 belong to the house bots, so they keep one look.
PLAYERS = [1, 3, 4, 5, 6, 8]
INK = np.array([4, 24, 29])  # the flat ground of every portrait
GROUNDS = {"": None, "-sea": (9, 92, 108), "-stone": (66, 80, 85)}


def ramp(x, lo, hi, soft):
    """1 inside [lo, hi], falling to 0 over `soft` on both sides, so edges don't fringe."""
    return np.clip(np.minimum((x - lo) / soft + 1, (hi - x) / soft + 1), 0, 1)


def to_rgb(h, s, v):
    k = (np.stack([h + 0, h + 240, h + 120], -1) / 60) % 6
    c = np.clip(np.abs(k - 3) - 1, 0, 1)
    return v[..., None] * (1 - s[..., None] * (1 - c))


def recolour(rgb, look):
    v, low = rgb.max(-1), rgb.min(-1)
    d = v - low
    s = np.where(v > 0, d / np.maximum(v, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    e = np.maximum(d, 1e-6)
    h = np.where(v == r, ((g - b) / e) % 6, np.where(v == g, (b - r) / e + 2, (r - g) / e + 4)) * 60
    cyan = ramp(h, 168, 204, 10) * ramp(s, 0.22, 1, 0.12) * ramp(v, 0.2, 1, 0.06)
    gold = ramp(h, 40, 54, 4) * ramp(s, 0.55, 1, 0.12) * ramp(v, 0.3, 1, 0.1)
    if look == "gold":
        out = rgb + cyan[..., None] * (to_rgb(np.full_like(h, 43), np.clip(s * 0.86, 0, 0.82), v * 0.93) - rgb)
        return out + gold[..., None] * (to_rgb(np.full_like(h, 185), np.clip(s, 0, 0.9), v) - out)
    light = np.clip(v * 1.02, 0, 1)
    return rgb + cyan[..., None] * (np.stack([light * 0.95, light * 0.94, light * 0.9], -1) - rgb)


def ground(rgb8):
    """0..1 where the drawn ground is. Opened by 2 px first, so it never runs along the ink lines into the figure."""
    flat = Image.fromarray(np.where(np.abs(rgb8.astype(int) - INK).max(-1) < 14, 255, 0).astype("uint8"))
    wide = flat.filter(ImageFilter.MinFilter(5))
    w, h = wide.size
    for x in range(0, w, 4):
        for y in (0, h - 1):
            if wide.getpixel((x, y)) == 255:
                ImageDraw.floodfill(wide, (x, y), 128)
    for y in range(0, h, 4):
        for x in (0, w - 1):
            if wide.getpixel((x, y)) == 255:
                ImageDraw.floodfill(wide, (x, y), 128)
    open_ = Image.fromarray(np.where(np.asarray(wide) == 128, 255, 0).astype("uint8")).filter(ImageFilter.MaxFilter(5))
    return np.asarray(open_.filter(ImageFilter.GaussianBlur(0.7)), dtype=np.float64) / 255


for i in PLAYERS:
    src = Image.open(ART / f"av-{i}.webp").convert("RGB")
    rgb = np.asarray(src, dtype=np.float64) / 255
    back = ground(np.asarray(src))[..., None]
    for look in ("", "-gold", "-marble"):
        fig = recolour(rgb, look[1:]) if look else rgb
        for name, colour in GROUNDS.items():
            if not look and not name:
                continue
            out = fig if colour is None else fig + back * (np.array(colour) - INK) / 255
            Image.fromarray((np.clip(out, 0, 1) * 255).round().astype("uint8")).save(ART / f"av-{i}{look}{name}.webp", quality=88, method=6)

for name in ("mascot", "mascot-win", "mascot-ko"):
    src = np.asarray(Image.open(ART / f"{name}.webp").convert("RGBA"), dtype=np.float64) / 255
    out = np.dstack([recolour(src[..., :3], "marble"), src[..., 3]])
    Image.fromarray((np.clip(out, 0, 1) * 255).round().astype("uint8")).save(ART / f"{name}-b.webp", quality=88, method=6)

"""Everybody who stands in the ring, from the drawings: cut to the drawing, so the lower edge is where the feet are; every
pose of one fighter at one scale, by the size of the head; and in three belts, like a fighting game's player 2: as drawn
(cyan cloth, straw rope), gold and white. Skin, hair and line work stay as drawn. The head gives the round picture, on the
three grounds a profile can have. All face right.

    python3 scripts/fighter-belts.py <folder with <name>-<pose>.png>      (needs Pillow and numpy)

Writes apps/web/public/art/fighters/<name>-<pose><belt>.webp and <name>-face<belt><ground>.webp for the drawings it finds.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

RAW = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "apps/web/public/art/fighters"
SCALE = 0.56
POSES = ["ready", "push", "win", "lost", "sit"]
BELTS = ["", "-gold", "-white"]
# The ground takes the belt's colour: a round picture shows the head, and most heads look the same in every belt.
GROUNDS = {
    "": {"": (9, 28, 34), "-sea": (13, 91, 105), "-stone": (72, 84, 88)},
    "-gold": {"": (42, 31, 10), "-sea": (156, 112, 28), "-stone": (102, 68, 36)},
    "-white": {"": (26, 29, 31), "-sea": (208, 200, 182), "-stone": (124, 130, 132)},
}
# Per fighter: how high the head is in each drawing (only the ratios count), and the round picture's centre and radius in "ready".
CAST = {
    "hana": ({"ready": 407, "push": 358, "win": 289, "lost": 334, "sit": 423}, (790, 235, 262)),
    "goro": ({"ready": 266, "push": 266, "win": 311, "lost": 279, "sit": 330}, (625, 400, 215)),
    "mimi": ({"ready": 338, "push": 328, "win": 291, "lost": 362, "sit": 466}, (835, 400, 235)),
    "sen": ({"ready": 210, "push": 227, "win": 216, "lost": 235, "sit": 262}, (640, 185, 205)),
    "leo": ({"ready": 283, "push": 297, "win": 272, "lost": 317, "sit": 351}, (600, 215, 235)),
    "taku": ({"ready": 227, "push": 218, "win": 193, "lost": 254, "sit": 345}, (645, 165, 175)),
    "kaji": ({"ready": 462, "push": 365, "win": 383, "lost": 393, "sit": 397}, (850, 240, 255)),
    "iwao": ({"ready": 427, "push": 363, "win": 350, "lost": 278, "sit": 436}, (825, 235, 245)),
    "kashi": ({"ready": 268, "push": 201, "win": 196, "lost": 201, "sit": 233}, (715, 225, 240)),
    "sugi": ({"ready": 139, "push": 125, "win": 124, "lost": 111, "sit": 118}, (690, 500, 275)),
}
# The three house bots side by side: Kashi a little taller than Iwao, Sugi about four fifths of it.
SIZE = {"kashi": 1.06, "sugi": 1.17}
# The wooden ones have cyan eyes and brass plates of their own. Their eyes are above this line, in the seat with the head in
# its lap inside this box (x, y, x, y), and stay as they are; so does the brass.
WOOD = {
    "iwao": {"ready": 440, "push": 500, "win": 600, "lost": 540, "sit": 560},
    "kashi": {"ready": 480, "push": 560, "win": 640, "lost": 600, "sit": 740},
    "sugi": {"ready": 650, "push": 650, "win": 700, "lost": 640, "sit": (560, 620, 850, 765)},
}

# Leo has gold hair tips at the height of the rope: his rope is right of and below these.
MANE = {"leo": {"ready": (460, 500), "push": (380, 600), "win": (460, 540), "lost": (420, 430), "sit": (540, 800)}}


def ramp(x, lo, hi, soft):
    """1 inside [lo, hi], falling to 0 over `soft` on both sides, so edges don't fringe."""
    return np.clip(np.minimum((x - lo) / soft + 1, (hi - x) / soft + 1), 0, 1)


def rgb_of(h, s, v):
    k = (np.stack([h + 0, h + 240, h + 120], -1) / 60) % 6
    return v[..., None] * (1 - s[..., None] * (1 - np.clip(np.abs(k - 3) - 1, 0, 1)))


def belt(rgb, look, wood=0, hair=1 / 3, mane=(0, 0)):
    """`rgb` in 0..1. The cloth is every cyan in the drawing; the rope is its gold, below the hair (that share of the height) only."""
    v, low = rgb.max(-1), rgb.min(-1)
    d = v - low
    s = np.where(v > 0, d / np.maximum(v, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    e = np.maximum(d, 1e-6)
    h = np.where(v == r, ((g - b) / e) % 6, np.where(v == g, (b - r) / e + 2, (r - g) / e + 4)) * 60
    cloth = ramp(h, 168, 204, 10) * ramp(s, 0.22, 1, 0.12) * ramp(v, 0.2, 1, 0.06)
    if isinstance(wood, tuple):
        cloth[wood[1] : wood[3], wood[0] : wood[2]] = 0
    else:
        cloth[:wood] = 0
    if look == "-white":
        light = np.clip(0.35 + v * 0.68, 0, 1)
        return rgb + cloth[..., None] * (np.stack([light * 0.97, light * 0.96, light * 0.92], -1) - rgb)
    # Deep aqua turned straight into gold is olive, so the darker cloth is lifted.
    lift = np.clip(0.34 + v * 0.62, 0, 1)
    out = rgb + cloth[..., None] * (rgb_of(np.full_like(h, 42), np.clip(s * 0.9, 0, 0.84), lift) - rgb)
    if wood:
        return out
    rope = ramp(h, 40, 54, 4) * ramp(s, 0.55, 1, 0.12) * ramp(v, 0.3, 1, 0.1)
    rope[: max(int(rope.shape[0] * hair), mane[1])] = 0
    rope[:, : mane[0]] = 0
    return out + rope[..., None] * (rgb_of(np.full_like(h, 185), np.clip(s, 0, 0.9), v) - out)


def save(im, name):
    # The two large bots have grain all over: a little more compression keeps a whole bout under 700 KB.
    im.save(OUT / f"{name}.webp", quality=66 if name.split("-")[0] in SIZE else 76, alpha_quality=85, method=6)


OUT.mkdir(parents=True, exist_ok=True)
for name, (heads, (cx, cy, r)) in CAST.items():
    for pose in POSES:
        src = RAW / f"{name}-{pose}.png"
        if not src.exists():
            continue
        if pose not in heads:
            print(f"{src.name}: no head height in CAST yet, left out")
            continue
        drawn = Image.open(src).convert("RGBA")
        px = np.asarray(drawn, dtype=np.float64) / 255
        box = drawn.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
        k = SCALE * SIZE.get(name, 1) * heads["ready"] / heads[pose]
        for look in BELTS:
            rgb = belt(px[..., :3], look, WOOD.get(name, {}).get(pose, 0), 0.3 if pose == "lost" else 1 / 3, MANE.get(name, {}).get(pose, (0, 0))) if look else px[..., :3]
            full = Image.fromarray((np.clip(np.dstack([rgb, px[..., 3]]), 0, 1) * 255).round().astype("uint8"), "RGBA")
            cut = full.crop(box)
            save(cut.resize((round(cut.width * k), round(cut.height * k)), Image.LANCZOS), f"{name}-{pose}{look}")
            if pose != "ready":
                continue
            head = full.crop((cx - r, cy - r, cx + r, cy + r)).resize((168, 168), Image.LANCZOS)
            for ground, colour in GROUNDS[look].items():
                back = Image.new("RGBA", head.size, (*colour, 255))
                back.alpha_composite(head)
                save(back.convert("RGB"), f"{name}-face{look}{ground}")

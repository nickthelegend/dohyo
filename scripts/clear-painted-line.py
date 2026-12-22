"""Takes the glowing zigzag out of the two arena pictures. It looked like a price chart and was not one.

The line only crosses the empty sky between the fighters, so every column of it is filled from the sky just above and
just below. Run once: python3 scripts/clear-painted-line.py
"""
from PIL import Image

ART = "apps/web/public/art/"
# picture, then the boxes the line runs through
WHERE = {
    "arena-faceoff.webp": [(422, 440, 974, 545)],
    "arena-faceoff-tall.webp": [(0, 350, 462, 520), (1024, 340, 1080, 450)],
}
GLOW = 44
SOFT = 24


def bright(p):
    return p[1] > 74 and p[2] > 84 and p[1] - p[0] > 34


def clear(name, boxes):
    im = Image.open(ART + name).convert("RGB")
    hits = sum(fill(im.load(), *box) for box in boxes)
    im.save(ART + name, quality=92, method=6)
    print(name, hits, "columns")


def fill(px, x0, y0, x1, y1):
    hits = 0
    # Each end colour is the average of the sky around it, or its grain would turn into upright streaks.
    def sky(x, y):
        near = [px[k, y] for k in range(max(x0, x - SOFT), min(x1, x + SOFT + 1)) if px[k, y][0] < 40 and not bright(px[k, y])]
        return [sum(p[i] for p in near) / len(near) for i in range(3)] if near else px[x, y]

    for x in range(x0, x1):
        ys = [y for y in range(y0, y1) if bright(px[x, y])]
        if not ys:
            continue
        a, b = max(y0, min(ys) - GLOW), min(y1, max(ys) + GLOW)
        top, end = sky(x, a), sky(x, b)
        for y in range(a, b + 1):
            if px[x, y][0] > 60:  # a feather, a leaf or a fist, not the line
                continue
            k = (y - a) / (b - a)
            px[x, y] = tuple(round(top[i] + (end[i] - top[i]) * k) for i in range(3))
        hits += 1
    return hits


for n, b in WHERE.items():
    clear(n, b)

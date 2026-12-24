"""What the server draws the pictures of shared links from: small copies of the app's own art, the coins' logos as they are, and
the letters as outlines. The server has none of the page's files.

    python3 scripts/picture-art.py [night] [fighters] [crests] [coins] [letters]      (needs Pillow, fonttools and brotli)

Reads apps/web/public/art and the app's two fonts, and writes apps/server/art. Run it again when a fighter, the ring, the
mark or a crest is drawn anew. The outlines spare the server a font library, and a picture looks the same on every machine.
"""
import io
import json
import re
import shutil
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "apps/web/public/art"
OUT = ROOT / "apps/server/art"
FONTS = ROOT / "apps/web/node_modules/@fontsource-variable"
PRODUCT = re.search(r'PRODUCT = "(\w+)"', (ROOT / "packages/sdk/src/brand.ts").read_text()).group(1)
SIZE = (1200, 630)
# One scale for all of them, as in the ring: the small stay small.
FIGHTER = 0.5
POSES = ["ready", "push", "lost"]
BELTS = ["", "-gold", "-white"]
DRAWN = ["hana", "goro", "mimi", "sen", "leo", "taku", "iwao", "kashi", "sugi"]


def night():
    """The ring at night, darker at the top and the bottom, where the words stand, and the mark on the platform."""
    ring = Image.open(ART / "ring-night.webp").convert("RGB")
    w = ring.width
    h = round(w * SIZE[1] / SIZE[0])
    top = 148
    ring = ring.crop((0, top, w, top + h)).resize(SIZE, Image.LANCZOS)
    shade = Image.new("L", (1, SIZE[1]))
    for y in range(SIZE[1]):
        shade.putpixel((0, y), round(max(150 * (1 - y / 250), 235 * min(1, max(0, (y - 530) / 60)), 0)))
    ring.paste(Image.new("RGB", SIZE, "#000507"), (0, 0), shade.resize(SIZE))
    draw = ImageDraw.Draw(ring)
    raw = io.BytesIO()
    font = TTFont(FONTS / "inter/files/inter-latin-wght-italic.woff2")
    font.flavor = None
    font.save(raw)
    raw.seek(0)
    face = ImageFont.truetype(raw, 40)
    face.set_variation_by_axes([800])
    name, wide = PRODUCT.lower(), 0
    wide = sum(face.getlength(c) - 1.8 for c in name) + 1.8
    mark = Image.open(ART / "ring-mark.webp").convert("RGBA").resize((44, 44), Image.LANCZOS)
    x = (SIZE[0] - 44 - 12 - wide) / 2
    ring.paste(mark, (round(x), 568), mark)
    x += 56
    for c in name:
        draw.text((x, 590), c, font=face, fill="#eefbfd", anchor="lm")
        x += face.getlength(c) - 1.8
    ring.save(OUT / "ring.jpg", quality=92, subsampling=0, optimize=True)


def fighters():
    for f in DRAWN:
        for pose in POSES:
            for belt in BELTS:
                im = Image.open(ART / f"fighters/{f}-{pose}{belt}.webp").convert("RGBA")
                im = im.resize((round(im.width * FIGHTER), round(im.height * FIGHTER)), Image.LANCZOS)
                im.save(OUT / f"{f}-{pose}{belt}.webp", quality=86, method=6)


def crests():
    """The app's list, so a crest has one drawing and one ground."""
    src = (ROOT / "apps/web/src/art.ts").read_text()
    files = dict(re.findall(r'^\s+(\w+): \["([^"]+)", \d+, \d+\]', src, re.M))
    rows = re.findall(r'\["(\w+)", "(\w+)", "(#\w{6})"\]', src[src.index("export const CRESTS"):src.index("export const BANNERS")])
    n = 168
    for id, slot, ground in rows:
        im = Image.new("RGBA", (n * 4, n * 4))
        ImageDraw.Draw(im).rounded_rectangle((0, 0, n * 4 - 1, n * 4 - 1), n * 4 * 0.3, fill=ground)
        im = im.resize((n, n), Image.LANCZOS)
        thing = Image.open(ART / files[slot]).convert("RGBA").resize((n, n), Image.LANCZOS)
        im.alpha_composite(thing)
        im.save(OUT / f"crest-{id}.webp", quality=88, method=6)
    return [id for id, _, _ in rows]


def coins():
    """Of every market the contracts can settle on, as far as it has a logo."""
    src = (ROOT / "apps/web/src/components/ui.tsx").read_text()
    files = sorted({"xlm.svg", *re.findall(r'^  \w+: "/coins/([\w.]+)"', src, re.M)})
    (OUT / "coins").mkdir(exist_ok=True)
    for f in files:
        shutil.copyfile(ROOT / "apps/web/public/coins" / f, OUT / "coins" / f)
    return files


def kerning(font, names):
    """Pairs of the font's kern feature, in units of the em. Only between the letters that are kept."""
    pairs = {}
    gpos = font["GPOS"].table
    wanted = {i for f in gpos.FeatureList.FeatureRecord if f.FeatureTag == "kern" for i in f.Feature.LookupListIndex}
    for i in sorted(wanted):
        for sub in gpos.LookupList.Lookup[i].SubTable:
            sub = getattr(sub, "ExtSubTable", sub)
            if sub.LookupType != 2:
                continue
            place = {g: n for n, g in enumerate(sub.Coverage.glyphs) if g in names}
            if sub.Format == 1:
                for a, n in place.items():
                    for r in sub.PairSet[n].PairValueRecord:
                        if r.SecondGlyph in names:
                            pairs.setdefault((a, r.SecondGlyph), getattr(r.Value1, "XAdvance", 0))
                continue
            second = {}
            for b in names:
                second.setdefault(sub.ClassDef2.classDefs.get(b, 0), []).append(b)
            for a in place:
                row = sub.Class1Record[sub.ClassDef1.classDefs.get(a, 0)].Class2Record
                for k, letters in second.items():
                    v = getattr(row[k].Value1, "XAdvance", 0)
                    if v:
                        for b in letters:
                            pairs.setdefault((a, b), v)
    return {p: v for p, v in pairs.items() if v}


def letters():
    """Every letter of the headline font, and Inter's for the alphabets that one doesn't have. In thousandths of the em."""
    out, kern = {}, {}
    for family, sets in (("readex-pro", ["latin", "latin-ext", "vietnamese"]), ("inter", ["cyrillic", "cyrillic-ext", "greek"])):
        for name in sets:
            font = TTFont(FONTS / f"{family}/files/{family}-{name}-wght-normal.woff2")
            axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
            font = instantiateVariableFont(font, {**axes, "wght": 600})
            k = 1000 / font["head"].unitsPerEm
            glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
            mine = {}
            for code, glyph in cmap.items():
                c = chr(code)
                if c in out or not (c.isprintable() or c == " ") or 0xE000 <= code < 0xF900:
                    continue
                pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
                glyphs[glyph].draw(TransformPen(pen, (k, 0, 0, -k, 0, 0)))
                out[c] = [round(glyphs[glyph].width * k), pen.getCommands()]
                mine.setdefault(glyph, c)
            if name in ("latin", "cyrillic", "greek"):
                for (a, b), v in kerning(font, set(mine)).items():
                    if abs(v * k) >= 4:
                        kern.setdefault(mine[a], {})[mine[b]] = round(v * k)
    (OUT / "letters.json").write_text(json.dumps({"glyphs": out, "kern": kern}, ensure_ascii=False, separators=(",", ":")))
    return "%d, and %d pairs" % (len(out), sum(len(v) for v in kern.values()))


OUT.mkdir(exist_ok=True)
for part in sys.argv[1:] or ["night", "fighters", "crests", "coins", "letters"]:
    print(part, globals()[part]() or "")
print("%.1f MB" % (sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) / 1e6))

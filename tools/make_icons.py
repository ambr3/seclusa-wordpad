#!/usr/bin/env python3
"""Regenerate the Seclusa WordPad icons.

    python3 tools/make_icons.py

Needs Pillow. Artwork is drawn at 1024 and downscaled so small sizes stay crisp.

Two colours only, like the rest of the app: a white page with a black W on a
black tile. The mark sits inside the maskable safe zone so a launcher can crop
it to a circle or squircle without clipping the page.
"""

from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ICONS = HERE.parent / "static" / "icons"

SIZE = 1024
BG = (10, 10, 10, 255)
FG = (255, 255, 255, 255)


def draw_mark(size):
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    x0, y0 = size * 0.22, size * 0.14
    x1, y1 = size * 0.78, size * 0.86
    fold = size * 0.15
    r = size * 0.06

    draw.rounded_rectangle([x0, y0, x1, y1], radius=int(r), fill=FG)
    draw.polygon([(x1 - fold, y0 - 2), (x1 + 2, y0 - 2), (x1 + 2, y0 + fold)], fill=(0, 0, 0, 0))
    edge = max(4, int(size * 0.022))
    draw.line([(x1 - fold, y0), (x1 - fold, y0 + fold), (x1, y0 + fold)], fill=BG, width=edge, joint="curve")
    draw.line([(x1 - fold, y0), (x1, y0 + fold)], fill=FG, width=edge)

    pts = [
        (size * 0.31, size * 0.36),
        (size * 0.40, size * 0.62),
        (size * 0.50, size * 0.45),
        (size * 0.60, size * 0.62),
        (size * 0.69, size * 0.36),
    ]
    w = max(8, int(size * 0.062))
    draw.line(pts, fill=BG, width=w, joint="curve")
    for x, y in pts:
        draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=BG)

    lh = max(4, int(size * 0.026))
    lx0 = size * 0.31
    for frac, end in ((0.72, 0.69), (0.79, 0.55)):
        ly = size * frac
        draw.rounded_rectangle([lx0, ly, size * end, ly + lh], radius=lh // 2, fill=BG)

    return layer


def make_any(size):
    base = Image.new("RGBA", (SIZE, SIZE), BG)
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=int(SIZE * 0.22), fill=255)
    base.putalpha(mask)
    base.alpha_composite(draw_mark(SIZE))
    return base.resize((size, size), Image.Resampling.LANCZOS)


def make_maskable(size):
    base = Image.new("RGBA", (SIZE, SIZE), BG)
    inner = int(SIZE * 0.74)
    base.alpha_composite(draw_mark(inner), ((SIZE - inner) // 2, (SIZE - inner) // 2))
    return base.resize((size, size), Image.Resampling.LANCZOS)


SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Seclusa WordPad">
  <rect width="1024" height="1024" rx="225" fill="#0a0a0a"/>
  <path d="M287 143 H645 L799 297 V819 Q799 881 737 881 H287 Q225 881 225 819 V205 Q225 143 287 143 Z" fill="#ffffff"/>
  <polyline points="645,143 645,297 799,297" fill="none" stroke="#0a0a0a" stroke-width="22" stroke-linejoin="round"/>
  <polyline points="317,369 410,635 512,461 614,635 707,369"
    fill="none" stroke="#0a0a0a" stroke-width="64"
    stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="317" y="737" width="390" height="27" rx="13" fill="#0a0a0a"/>
  <rect x="317" y="809" width="246" height="27" rx="13" fill="#0a0a0a"/>
</svg>
"""


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    make_any(192).save(ICONS / "icon-192.png")
    make_any(512).save(ICONS / "icon-512.png")
    make_maskable(512).save(ICONS / "icon-maskable-512.png")
    (ICONS / "icon.svg").write_text(SVG, encoding="utf-8")
    for name in ("icon-192.png", "icon-512.png", "icon-maskable-512.png", "icon.svg"):
        print("static/icons/" + name)


if __name__ == "__main__":
    main()

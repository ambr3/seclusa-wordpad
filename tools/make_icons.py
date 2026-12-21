#!/usr/bin/env python3
"""Regenerate the Seclusa WordPad icons.

    python3 tools/make_icons.py

Needs Pillow. Artwork is drawn at 1024 and downscaled so small sizes stay crisp.
"""

from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ICONS = HERE.parent / "static" / "icons"

SIZE = 1024
BG_TOP = (18, 22, 30, 255)
BG_BOT = (8, 10, 15, 255)
PAGE = (250, 251, 253, 255)
PAGE_FOLD = (226, 232, 240, 255)
LINE = (203, 213, 225, 255)
ACCENT = (234, 88, 12, 255)
INK = (15, 23, 42, 255)
RIM = (255, 255, 255, 24)


def tile_field(size):
    img = Image.new("RGBA", (size, size), BG_BOT)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(BG_TOP[0] + (BG_BOT[0] - BG_TOP[0]) * t)
        g = int(BG_TOP[1] + (BG_BOT[1] - BG_TOP[1]) * t)
        b = int(BG_TOP[2] + (BG_BOT[2] - BG_TOP[2]) * t)
        draw.line([(0, y), (size, y)], fill=(r, g, b, 255))
    return img


def draw_mark(size):
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    # Soft shadow under the page
    px0, py0 = int(size * 0.21), int(size * 0.14)
    px1, py1 = int(size * 0.79), int(size * 0.86)
    pr = int(size * 0.065)
    fold = int(size * 0.14)
    draw.rounded_rectangle(
        [px0, py0 + int(size * 0.025), px1, py1 + int(size * 0.025)],
        radius=pr,
        fill=(0, 0, 0, 110),
    )

    # White document sheet with folded top-right corner
    page_poly = [
        (px0, py0),
        (px1 - fold, py0),
        (px1, py0 + fold),
        (px1, py1),
        (px0, py1),
    ]
    # Rounded base + crisp folded corner
    draw.rounded_rectangle([px0, py0, px1, py1], radius=pr, fill=PAGE)
    # Cut top-right corner triangle to background-transparent, then draw fold
    corner_cut = [(px1 - fold, py0 - 2), (px1 + 2, py0 - 2), (px1 + 2, py0 + fold)]
    draw.polygon(corner_cut, fill=(0, 0, 0, 0))
    fold_tri = [(px1 - fold, py0), (px1 - fold, py0 + fold), (px1, py0 + fold)]
    draw.polygon(fold_tri, fill=PAGE_FOLD)

    # Orange accent bar at top of page
    bar_x0 = px0 + int(size * 0.075)
    bar_x1 = px1 - fold - int(size * 0.05)
    bar_y0 = py0 + int(size * 0.075)
    bar_h = max(6, int(size * 0.032))
    draw.rounded_rectangle([bar_x0, bar_y0, bar_x1, bar_y0 + bar_h], radius=bar_h // 2, fill=ACCENT)

    # Subtle ruled writing lines at bottom of page
    line_x0 = px0 + int(size * 0.075)
    line_x1 = px1 - int(size * 0.075)
    lh = max(4, int(size * 0.022))
    for i, frac in enumerate((0.68, 0.75)):
        ly = int(size * frac)
        rx = line_x1 if i == 0 else int(line_x0 + (line_x1 - line_x0) * 0.65)
        draw.rounded_rectangle([line_x0, ly, rx, ly + lh], radius=lh // 2, fill=LINE)

    # Bold geometric W monogram in the centre of the page
    pts = [
        (size * 0.30, size * 0.34),
        (size * 0.39, size * 0.59),
        (size * 0.50, size * 0.42),
        (size * 0.61, size * 0.59),
        (size * 0.70, size * 0.34),
    ]
    w = max(8, int(size * 0.058))
    draw.line(pts, fill=INK, width=w, joint="curve")
    r = w // 2
    for x, y in pts:
        draw.ellipse([x - r, y - r, x + r, y + r], fill=INK)

    return layer


def rounded_tile(size, radius_ratio=0.22):
    tile = tile_field(size)
    draw = ImageDraw.Draw(tile)
    rad = int(size * radius_ratio)
    draw.rounded_rectangle([2, 2, size - 3, size - 3], radius=rad, outline=RIM, width=max(2, size // 128))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=rad, fill=255)
    tile.putalpha(mask)
    return tile


def make_any(size):
    base = rounded_tile(SIZE)
    base.alpha_composite(draw_mark(SIZE))
    return base.resize((size, size), Image.Resampling.LANCZOS)


def make_maskable(size):
    base = tile_field(SIZE)
    inner = int(SIZE * 0.76)
    mark = draw_mark(inner)
    base.alpha_composite(mark, ((SIZE - inner) // 2, (SIZE - inner) // 2))
    return base.resize((size, size), Image.Resampling.LANCZOS)


SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Seclusa WordPad">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#12161e"/>
      <stop offset="100%" stop-color="#080a0f"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" rx="225" fill="url(#bg)"/>
  <rect x="6" y="6" width="1012" height="1012" rx="220" fill="none" stroke="#ffffff" stroke-opacity="0.1" stroke-width="8"/>
  <path d="M215 143 H666 L809 286 V815 Q809 881 743 881 H281 Q215 881 215 815 Z" fill="#fafbfd"/>
  <polygon points="666,143 666,286 809,286" fill="#e2e8f0"/>
  <rect x="292" y="220" width="322" height="33" rx="16" fill="#ea580c"/>
  <polyline points="307,348 399,604 512,430 625,604 717,348"
    fill="none" stroke="#0f172a" stroke-width="60"
    stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="292" y="696" width="440" height="23" rx="11" fill="#cbd5e1"/>
  <rect x="292" y="768" width="286" height="23" rx="11" fill="#cbd5e1"/>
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

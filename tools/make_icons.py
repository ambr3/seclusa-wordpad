#!/usr/bin/env python3
"""Regenerate the Seclusa WordPad icons.

    python3 tools/make_icons.py

Needs Pillow. Artwork is drawn at 1024 and downscaled so small sizes stay crisp.
The home-screen mark is a plain white W on black, so it stays legible when a
launcher masks it to a circle or squircle.
"""

from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ICONS = HERE.parent / "static" / "icons"

SIZE = 1024
BLACK = (0, 0, 0, 255)
WHITE = (255, 255, 255, 255)


def tile_field(size):
    return Image.new("RGBA", (size, size), BLACK)


def draw_mark(size, colour=WHITE):
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    points = [
        (size * 0.22, size * 0.28),
        (size * 0.36, size * 0.72),
        (size * 0.50, size * 0.45),
        (size * 0.64, size * 0.72),
        (size * 0.78, size * 0.28),
    ]
    draw.line(points, fill=colour, width=max(8, int(size * 0.075)), joint="curve")
    radius = max(4, int(size * 0.037))
    for x, y in points:
        draw.ellipse([x - radius, y - radius, x + radius, y + radius], fill=colour)
    return layer


def rounded_tile(size, radius_ratio=0.22):
    tile = tile_field(size)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255
    )
    tile.putalpha(mask)
    return tile


def make_any(size):
    out = rounded_tile(size)
    out.alpha_composite(draw_mark(size))
    return out


def make_maskable(size):
    out = tile_field(size)
    inner = int(size * 0.72)
    mark = draw_mark(inner)
    out.alpha_composite(mark, ((size - inner) // 2, (size - inner) // 2))
    return out


SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Seclusa WordPad">
  <rect width="1024" height="1024" rx="225" fill="#000000"/>
  <polyline points="225,287 369,737 512,461 655,737 799,287"
    fill="none" stroke="#ffffff" stroke-width="76"
    stroke-linecap="round" stroke-linejoin="round"/>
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

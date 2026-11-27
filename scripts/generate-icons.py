#!/usr/bin/env python3
"""
Generates the app icon in every format the build needs, from one geometry:

  assets/icon.svg      source / reference
  assets/icon.png      1024 px (Linux, macOS, Electron window)
  assets/icon.ico      16-256 px (Windows installer and exe)
  public/favicon.svg   browser tab
  public/favicon.ico   browser tab fallback

Three faders on a graphite tile; the middle one is pushed up and lit green,
the app's "on air" colour. Run: python3 scripts/generate-icons.py (needs Pillow).
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024

# Colours from src/tokens.css (oklch converted to sRGB)
TILE = "#1b1e22"       # paper-2
TILE_EDGE = "#33373d"  # rule
TRACK = "#4a4f57"      # rule-2
CAP = "#eceff2"        # ink
ON_AIR = "#4fd07f"     # ok

TILE_RADIUS = 228
TRACK_W = 28
TRACK_TOP, TRACK_BOTTOM = 232, 792
CAP_W, CAP_H, CAP_R = 172, 76, 18
FADERS = [  # (x centre, cap centre y, lit)
    (312, 612, False),
    (512, 372, True),
    (712, 532, False),
]


def svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}">',
        f'<rect x="8" y="8" width="{SIZE - 16}" height="{SIZE - 16}" rx="{TILE_RADIUS}" '
        f'fill="{TILE}" stroke="{TILE_EDGE}" stroke-width="16"/>',
    ]
    for x, cap_y, lit in FADERS:
        parts.append(
            f'<rect x="{x - TRACK_W / 2}" y="{TRACK_TOP}" width="{TRACK_W}" '
            f'height="{TRACK_BOTTOM - TRACK_TOP}" rx="{TRACK_W / 2}" fill="{TRACK}"/>'
        )
        if lit:
            parts.append(
                f'<rect x="{x - TRACK_W / 2}" y="{cap_y}" width="{TRACK_W}" '
                f'height="{TRACK_BOTTOM - cap_y}" rx="{TRACK_W / 2}" fill="{ON_AIR}"/>'
            )
        parts.append(
            f'<rect x="{x - CAP_W / 2}" y="{cap_y - CAP_H / 2}" width="{CAP_W}" height="{CAP_H}" '
            f'rx="{CAP_R}" fill="{ON_AIR if lit else CAP}"/>'
        )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def png(size: int) -> Image.Image:
    """Draws at 4x and downsamples for clean anti-aliased edges."""
    s = 4 * SIZE / 1024
    img = Image.new("RGBA", (4 * SIZE, 4 * SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def box(x0, y0, x1, y1, r, fill, outline=None, width=0):
        d.rounded_rectangle([x0 * s, y0 * s, x1 * s, y1 * s], radius=r * s, fill=fill,
                            outline=outline, width=int(width * s))

    box(0, 0, SIZE, SIZE, TILE_RADIUS + 8, TILE_EDGE)
    box(16, 16, SIZE - 16, SIZE - 16, TILE_RADIUS - 8, TILE)
    for x, cap_y, lit in FADERS:
        box(x - TRACK_W / 2, TRACK_TOP, x + TRACK_W / 2, TRACK_BOTTOM, TRACK_W / 2, TRACK)
        if lit:
            box(x - TRACK_W / 2, cap_y, x + TRACK_W / 2, TRACK_BOTTOM, TRACK_W / 2, ON_AIR)
        box(x - CAP_W / 2, cap_y - CAP_H / 2, x + CAP_W / 2, cap_y + CAP_H / 2, CAP_R,
            ON_AIR if lit else CAP)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    (ROOT / "assets/icon.svg").write_text(svg())
    (ROOT / "public/favicon.svg").write_text(svg())
    full = png(1024)
    full.save(ROOT / "assets/icon.png")
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    png(256).save(ROOT / "assets/icon.ico", sizes=[(n, n) for n in ico_sizes])
    png(64).save(ROOT / "public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    print("Icons written to assets/ and public/")


if __name__ == "__main__":
    main()

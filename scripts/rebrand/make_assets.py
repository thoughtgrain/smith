#!/usr/bin/env python3
"""
Draws Smith's mark, app icon, installer background and logo components into ./assets, where
rebrand.py copies them over Craft's artwork.

The mark is a pixel anvil. Craft's own mark is pixel art, and the app's chrome (the splash, the
menu button, onboarding) is laid out around a blocky symbol in the accent colour, so a pixel mark
drops into those spots without layout changes while looking nothing like a C.

    python3 scripts/rebrand/make_assets.py

Needs rsvg-convert (librsvg) and Pillow. The PNG, ICNS, ICO and TIFF files are generated, so I
edit the grids below and run this again, never the outputs.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent / 'assets'

# The anvil, 16 x 8 cells: horn to the left, face on top, waist, and a wide foot
ANVIL = [
    '...#############',
    '################',
    '...############.',
    '......#######...',
    '.......#####....',
    '.......#####....',
    '.....#########..',
    '....###########.',
]

# Two sparks off the face, for the app icon only (too fussy at menu size)
SPARKS = [(-3, 12), (-2, 14), (-4, 15)]

# SMITH in the same blocks, for the wordmark
LETTERS = {
    'S': ['.####', '#....', '.###.', '....#', '####.'],
    'M': ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
    'I': ['###', '.#.', '.#.', '.#.', '###'],
    'T': ['#####', '..#..', '..#..', '..#..', '..#..'],
    'H': ['#...#', '#...#', '#####', '#...#', '#...#'],
}

INK = '#1c1b19'       # warm black, the icon's ground
PAPER = '#ebe8e3'     # warm white, the anvil
EMBER = '#e8bd6c'     # the sparks
EMBER_HOT = '#ff9184'


def runs(grid: list[str]) -> list[tuple[int, int, int]]:
    """(row, start, length) for each horizontal run of cells, so paths stay short."""
    out = []
    for r, row in enumerate(grid):
        c = 0
        while c < len(row):
            if row[c] == '#':
                start = c
                while c < len(row) and row[c] == '#':
                    c += 1
                out.append((r, start, c - start))
            else:
                c += 1
    return out


def grid_path(grid: list[str], cell: float, x0: float = 0, y0: float = 0) -> str:
    def f(v: float) -> str:
        return f'{v:.4g}'
    return ' '.join(
        f'M{f(x0 + s * cell)} {f(y0 + r * cell)}h{f(n * cell)}v{f(cell)}h{f(-n * cell)}Z'
        for r, s, n in runs(grid)
    )


def word_grid(word: str) -> list[str]:
    rows = [''] * 5
    for i, ch in enumerate(word):
        for r in range(5):
            rows[r] += ('.' if i else '') + LETTERS[ch][r]
    return rows


def mark_svg(color: str, size: int = 16) -> str:
    """The anvil alone, square viewBox with the anvil centred."""
    w, h = len(ANVIL[0]), len(ANVIL)
    pad = (w - h) / 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {-pad} {w} {w}" width="{size}" height="{size}">'
            f'<path fill="{color}" d="{grid_path(ANVIL, 1)}"/></svg>\n')


def icon_svg(size: int = 1024) -> str:
    """The app icon on macOS's grid: an 824 squircle inside 1024, the anvil and its sparks."""
    cell = 40
    w, h = len(ANVIL[0]) * cell, len(ANVIL) * cell
    x0, y0 = (1024 - w) / 2, (1024 - h) / 2 + 60
    sparks = ''.join(
        f'<rect x="{x0 + c * cell}" y="{y0 + r * cell}" width="{cell}" height="{cell}" fill="{EMBER if i else EMBER_HOT}"/>'
        for i, (r, c) in enumerate(SPARKS)
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="{size}" height="{size}">
  <defs>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a2825"/>
      <stop offset="1" stop-color="{INK}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.62" r="0.45">
      <stop offset="0" stop-color="{EMBER}" stop-opacity="0.16"/>
      <stop offset="1" stop-color="{EMBER}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#ground)"/>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#glow)"/>
  <rect x="100.5" y="100.5" width="823" height="823" rx="184.5" fill="none" stroke="#ffffff" stroke-opacity="0.08"/>
  <path fill="{PAPER}" d="{grid_path(ANVIL, cell, x0, y0)}"/>
  {sparks}
</svg>
'''


def dmg_svg(scale: int) -> str:
    """The installer window, 540 x 380: warm paper, and an arrow from the app to Applications."""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 380" width="{1080 * scale}" height="{760 * scale}">
  <rect width="540" height="380" fill="#f4f1ec"/>
  <path d="M200 200h128" stroke="#8a847b" stroke-width="2" stroke-linecap="round" fill="none"/>
  <path d="M318 190l10 10-10 10" stroke="#8a847b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <text x="270" y="318" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="13" fill="#5e5850">Drag Smith to Applications</text>
</svg>
'''


def tsx_component(name: str, doc: str, view_box: str, d: str) -> str:
    return f'''interface {name}Props {{
  className?: string
}}

/**
 * {doc}
 * Drawn by scripts/rebrand/make_assets.py; the component keeps upstream's name so imports don't change.
 * Uses the accent colour from the theme (currentColor from className).
 */
export function {name}({{ className }}: {name}Props) {{
  return (
    <svg
      viewBox="{view_box}"
      className={{className}}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="{d}" fill="currentColor" fillRule="nonzero" />
    </svg>
  )
}}
'''


def render(svg: str, png: Path, width: int, height: int | None = None) -> None:
    src = png.with_suffix('.render.svg')
    src.write_text(svg)
    subprocess.run(['rsvg-convert', '-w', str(width), '-h', str(height or width), '-o', str(png), str(src)], check=True)
    src.unlink()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    # The mark, in colour for <img> uses and as the smith-agent tool icon
    (OUT / 'smith-mark.svg').write_text(mark_svg('#8b6cf0', 64))
    (OUT / 'smith-agent.svg').write_text(icon_svg(64))

    # The symbol: the anvil alone, tight viewBox like upstream's, so h-* classes size it the same
    w, h = len(ANVIL[0]), len(ANVIL)
    (OUT / 'CraftAgentsSymbol.tsx').write_text(tsx_component(
        'CraftAgentsSymbol', "Smith's mark: a pixel anvil.", f'0 0 {w} {h}', grid_path(ANVIL, 1)))

    # The wordmark: the anvil, a gap, then SMITH, with letters as tall as the anvil
    word = word_grid('SMITH')
    letter_cell = h / 5
    gap = 3
    d = grid_path(ANVIL, 1) + ' ' + grid_path(word, letter_cell, w + gap, 0)
    total_w = w + gap + len(word[0]) * letter_cell
    (OUT / 'CraftAgentsLogo.tsx').write_text(tsx_component(
        'CraftAgentsLogo', "Smith's wordmark: the anvil and SMITH in the same blocks.", f'0 0 {total_w:.4g} {h}', d))

    # The app icon at every size the build uses
    (OUT / 'icon.svg').write_text(icon_svg(1024))
    render(icon_svg(1024), OUT / 'icon-1024.png', 1024)
    big = Image.open(OUT / 'icon-1024.png').convert('RGBA')
    big.resize((512, 512), Image.LANCZOS).save(OUT / 'icon.png')
    big.save(OUT / 'icon.icns', sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])
    big.save(OUT / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    (OUT / 'icon-1024.png').unlink()

    # The installer background at upstream's sizes (1080 x 760 and twice that), and both as a TIFF
    render(dmg_svg(1), OUT / 'dmg-background.png', 1080, 760)
    render(dmg_svg(2), OUT / 'dmg-background@2x.png', 2160, 1520)
    subprocess.run(['convert', str(OUT / 'dmg-background.png'), str(OUT / 'dmg-background@2x.png'),
                    str(OUT / 'dmg-background.tiff')], check=True)
    print(f'Wrote {len(list(OUT.iterdir()))} files to {OUT}')


if __name__ == '__main__':
    main()

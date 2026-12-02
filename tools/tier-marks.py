#!/usr/bin/env python3
"""Draws the tier marks in assets/tier: a hexagon in the colour of the tier with the step (5 to 1) in it.

Our own simple drawing, not solved.ac's artwork. Needs macOS (`sips` turns each SVG into a PNG, the format Orca's Image takes).
Run from the plugin folder: python3 tools/tier-marks.py
"""
import math
import os
import subprocess
import tempfile

# How much of the image the mark fills. Orca's smallest image is still large beside small text, so the mark is drawn smaller.
SCALE = 0.78

TIERS = {  # face, rim
    'bronze': ('#ad5600', '#8a4500'),
    'silver': ('#5d7186', '#435466'),
    'gold': ('#ec9a00', '#b87800'),
    'platinum': ('#27e2a4', '#16a87a'),
    'diamond': ('#00b4fc', '#0087c0'),
    'ruby': ('#ff0062', '#c4004b'),
}


def hexagon(r: float) -> str:
    points = [(32 + r * math.cos(math.radians(60 * i - 90)), 32 + r * math.sin(math.radians(60 * i - 90))) for i in range(6)]
    return 'M' + ' L'.join(f'{x:.2f},{y:.2f}' for x, y in points) + ' Z'


def main() -> None:
    os.makedirs('assets/tier', exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for tier, (face, rim) in TIERS.items():
            for step in range(1, 6):
                svg = (
                    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">'
                    f'<g transform="translate(32 32) scale({SCALE}) translate(-32 -32)">'
                    f'<path d="{hexagon(29)}" fill="{rim}" stroke="{rim}" stroke-width="6" stroke-linejoin="round"/>'
                    f'<path d="{hexagon(24)}" fill="{face}"/>'
                    '<text x="32" y="42" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" '
                    f'font-size="28" fill="#fff">{step}</text></g></svg>'
                )
                source = os.path.join(tmp, f'{tier}-{step}.svg')
                with open(source, 'w') as f:
                    f.write(svg)
                subprocess.run(['sips', '-s', 'format', 'png', source, '--out', f'assets/tier/{tier}-{step}.png'], check=True, capture_output=True)


if __name__ == '__main__':
    main()

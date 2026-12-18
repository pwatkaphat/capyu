"""Build CapyU's AI usage gauge, app icons and tray badges with Pillow."""
from math import cos, pi, sin
from pathlib import Path
import sys
from PIL import Image, ImageDraw

out = Path(sys.argv[1] if len(sys.argv) > 1 else 'assets')
out.mkdir(parents=True, exist_ok=True)
# Gold distinguishes CapyU from CapyA blue and CapyS orange.
INK = '#B48D00'
N = 1024


def sparkle(draw, x, y, radius):
    """Four concave edges meet in sharp points, like the AI mark."""
    points = []
    for i in range(4):
        angle = i * pi / 2
        for step in range(33):
            t = step / 32
            a, b = radius * (1-t)**2, radius * t**2
            points.append((round(x+a*cos(angle)-b*sin(angle)),
                           round(y+a*sin(angle)+b*cos(angle))))
    draw.polygon(points, fill=INK)


def monogram(small=False):
    image = Image.new('RGBA', (N, N))
    draw = ImageDraw.Draw(image)
    draw.ellipse((16,16,1007,1007), fill='white', outline=INK, width=46 if small else 31)
    # A continuous U with a three-step quota scale on the right.
    thickness = 158 if small else 143
    draw.arc((215,216,809,810), 0, 180, fill=INK, width=thickness)
    draw.rectangle((215,260,214+thickness,514), fill=INK)
    right = 810-thickness
    draw.rectangle((right,468,809,514), fill=INK)
    draw.rectangle((right,260,809,321 if small else 329), fill=INK)
    draw.rectangle((right,374 if small else 365,809,421 if small else 432), fill=INK)
    sparkle(draw,512,413,124 if small else 133)
    if not small:
        sparkle(draw,587,262,46)
    return image


def scaled(image, size):
    return image.resize((size, size), Image.Resampling.LANCZOS)


logo = monogram()
tiny = monogram(small=True)
scaled(logo, 512).save(out / 'icon.png')
scaled(tiny, 32).save(out / 'icon-small.png')
sizes = [(s,s) for s in (16,24,32,48,64,128,256)]
scaled(logo, 256).save(out / 'icon.ico', sizes=sizes,
                       append_images=[scaled(tiny if s <= 32 else logo, s) for s, _ in sizes[:-1]])
assert Image.open(out / 'icon.ico').ico.sizes() == set(sizes)
for mood, color in [('chill','#43dc93'), ('worried','#ffbd38'), ('panic','#ff475e')]:
    tray = tiny.copy()
    ImageDraw.Draw(tray).ellipse((669,669,1016,1016), fill=color, outline='#352A12', width=48)
    scaled(tray, 32).save(out / f'tray-{mood}.png')

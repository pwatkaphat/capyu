"""Generates the pixel tray icons (usage meter in green / yellow / red) and the app icon."""
from PIL import Image
import os, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets'
os.makedirs(OUT, exist_ok=True)

INK = (13, 10, 26, 255)
FRAME = (255, 243, 214, 255)
EMPTY = (45, 36, 80, 255)
GREEN, YELLOW, RED = (111, 220, 140, 255), (255, 209, 102, 255), (255, 93, 115, 255)


def meter(bars):
    """16x16: ink outline, cream frame, 3 vertical bars. bars = [(height 0-10, colour), ...]"""
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    px = im.load()
    for y in range(1, 15):
        for x in range(1, 15):
            if x in (1, 14) or y in (1, 14):
                px[x, y] = INK
            elif x in (2, 13) or y in (2, 13):
                px[x, y] = FRAME
            else:
                px[x, y] = INK
    for i, (h, col) in enumerate(bars):
        x0 = 4 + i * 3
        for y in range(3, 13):
            c = col if (12 - y) < h else EMPTY
            px[x0, y] = c
            px[x0 + 1, y] = c
    return im


variants = {
    'chill': [(3, GREEN), (5, GREEN), (4, GREEN)],
    'worried': [(5, YELLOW), (8, YELLOW), (6, YELLOW)],
    'panic': [(8, RED), (10, RED), (10, RED)],
}
for name, bars in variants.items():
    meter(bars).resize((32, 32), Image.NEAREST).save(os.path.join(OUT, f'tray-{name}.png'))

big = meter([(4, GREEN), (7, YELLOW), (10, RED)]).resize((256, 256), Image.NEAREST)
big.save(os.path.join(OUT, 'icon.png'))
big.save(os.path.join(OUT, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('ok')

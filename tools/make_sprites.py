"""Generates the CapyU icons from the same Capy mascot used by the desktop pet (src/renderer/pet.html):
  assets/icon.png + icon.ico  - app icon: Capy head (with its yuzu) on a rounded teal tile
  assets/tray-{chill,worried,panic}.png - 32x32 tray icons: Capy head, mood face + a green / amber / red status badge
Run:  python tools/make_sprites.py [outdir]      (needs Pillow)
"""
from PIL import Image, ImageDraw
import os, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets'
os.makedirs(OUT, exist_ok=True)

N = 1024                     # working canvas, downsampled afterwards (anti-aliasing)
INK = (58, 42, 32, 255)      # outline brown, same as the pet
EYE = (43, 27, 18, 255)
GREEN, AMBER, RED = (80, 214, 128, 255), (255, 196, 61, 255), (255, 82, 99, 255)


class Pen:
    """Draws in the pet's 120x108 coordinate space, mapped to the N x N canvas (centre of the head -> (cx, cy))."""

    def __init__(self, img, k, cx, cy):
        self.d = ImageDraw.Draw(img)
        self.k, self.cx, self.cy = k * N / 100.0, cx * N / 100.0, cy * N / 100.0

    def X(self, x): return (x - 60) * self.k + self.cx
    def Y(self, y): return (y - 41) * self.k + self.cy

    def ellipse(self, x, y, rx, ry, fill, stroke=None, sw=2.5):
        X, Y, rxk, ryk = self.X(x), self.Y(y), rx * self.k, ry * self.k
        if stroke:
            h = sw * self.k / 2
            self.d.ellipse([X - rxk - h, Y - ryk - h, X + rxk + h, Y + ryk + h], fill=stroke)
            self.d.ellipse([X - rxk + h, Y - ryk + h, X + rxk - h, Y + ryk - h], fill=fill)
        else:
            self.d.ellipse([X - rxk, Y - ryk, X + rxk, Y + ryk], fill=fill)

    def rrect(self, x, y, w, h, r, fill, stroke=None, sw=2.5):
        x0, y0, x1, y1 = self.X(x), self.Y(y), self.X(x + w), self.Y(y + h)
        if stroke:
            e = sw * self.k / 2
            self.d.rounded_rectangle([x0 - e, y0 - e, x1 + e, y1 + e], r * self.k + e, fill=stroke)
            self.d.rounded_rectangle([x0 + e, y0 + e, x1 - e, y1 - e], max(r * self.k - e, 1), fill=fill)
        else:
            self.d.rounded_rectangle([x0, y0, x1, y1], r * self.k, fill=fill)

    def curve(self, p0, p1, p2, color, w):
        pts = []
        for i in range(41):
            t = i / 40.0
            pts.append((((1 - t) ** 2) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
                        ((1 - t) ** 2) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]))
        r = w * self.k / 2
        for x, y in pts:
            self.d.ellipse([self.X(x) - r, self.Y(y) - r, self.X(x) + r, self.Y(y) + r], fill=color)

    def poly(self, pts, fill, stroke, sw):
        P = [(self.X(x), self.Y(y)) for x, y in pts]
        self.d.polygon(P, fill=fill)
        r = sw * self.k / 2
        for a, b in zip(P, P[1:] + P[:1]):
            self.d.line([a, b], fill=stroke, width=int(r * 2))
            self.d.ellipse([a[0] - r, a[1] - r, a[0] + r, a[1] + r], fill=stroke)


def capy(pen, mood):
    """The pet's head: ears, head, snout, face for the mood, and the yuzu on top."""
    pen.ellipse(34, 30, 8, 7, (154, 101, 53, 255), INK)
    pen.ellipse(86, 30, 8, 7, (154, 101, 53, 255), INK)
    pen.ellipse(34, 31, 3.5, 3, (217, 166, 120, 255))
    pen.ellipse(86, 31, 3.5, 3, (217, 166, 120, 255))
    pen.rrect(26, 24, 68, 46, 23, (192, 134, 80, 255), INK)                  # head
    pen.rrect(42, 46, 36, 22, 11, (138, 90, 48, 255), INK, 2)                # snout
    pen.ellipse(53, 53, 2.6, 2, EYE)
    pen.ellipse(67, 53, 2.6, 2, EYE)
    pen.ellipse(34, 55, 6, 3.6, (229, 138, 122, 150))                        # cheeks
    pen.ellipse(86, 55, 6, 3.6, (229, 138, 122, 150))
    if mood == 'chill':
        pen.curve((40, 43), (45, 37), (50, 43), EYE, 3); pen.curve((70, 43), (75, 37), (80, 43), EYE, 3)   # happy eyes
        pen.curve((52, 61), (60, 68), (68, 61), EYE, 2.4)
    elif mood == 'worried':
        pen.ellipse(45, 42, 4.6, 5.2, EYE); pen.ellipse(75, 42, 4.6, 5.2, EYE)
        pen.ellipse(46.6, 40, 1.6, 1.6, (255, 255, 255, 255)); pen.ellipse(76.6, 40, 1.6, 1.6, (255, 255, 255, 255))
        pen.curve((38, 33), (44, 34), (51, 36), EYE, 2.6); pen.curve((82, 33), (76, 34), (69, 36), EYE, 2.6)
        pen.curve((52, 64), (56, 59), (60, 63), EYE, 2.4); pen.curve((60, 63), (64, 67), (68, 63), EYE, 2.4)
        pen.poly([(93, 36), (97, 44), (93, 49), (89, 44)], (124, 200, 255, 255), (58, 127, 176, 255), 1.6)  # sweat
    else:  # panic
        pen.ellipse(45, 42, 7, 7, (255, 255, 255, 255), EYE, 2); pen.ellipse(75, 42, 7, 7, (255, 255, 255, 255), EYE, 2)
        pen.ellipse(45, 42, 2.8, 2.8, EYE); pen.ellipse(75, 42, 2.8, 2.8, EYE)
        pen.curve((38, 31), (44, 33), (51, 36), EYE, 2.6); pen.curve((82, 31), (76, 33), (69, 36), EYE, 2.6)
        pen.ellipse(60, 63, 5, 4.6, (90, 31, 31, 255), EYE, 2)
        pen.poly([(93, 36), (97, 44), (93, 49), (89, 44)], (124, 200, 255, 255), (58, 127, 176, 255), 1.6)
    # yuzu
    pen.ellipse(60, 20, 9, 9, (246, 166, 35, 255), INK)
    pen.poly([(60, 11), (66, 6), (72, 9), (66, 13)], (108, 203, 95, 255), INK, 1.8)
    pen.ellipse(57, 18, 2, 2, (255, 217, 138, 255))


def badge(img, colour):
    """Status dot in the bottom-right corner (tray icons only), ink-outlined so it reads at 16-32 px."""
    d = ImageDraw.Draw(img)
    r, cx, cy = N * 0.15, N * 0.83, N * 0.83
    d.ellipse([cx - r - 36, cy - r - 36, cx + r + 36, cy + r + 36], fill=INK)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=colour)


def tray(mood, colour):
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    capy(Pen(im, 1.2, 47, 44), mood)
    badge(im, colour)
    return im.resize((32, 32), Image.LANCZOS)


def app_icon():
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    top, bot = (74, 190, 214), (36, 120, 150)               # teal tile (same family as the scarf)
    tile = Image.new('RGBA', (N, N))
    tp = tile.load()
    for y in range(N):
        t = y / (N - 1)
        c = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,)
        for x in range(N):
            tp[x, y] = c
    mask = Image.new('L', (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([20, 20, N - 20, N - 20], 220, fill=255)
    im.paste(tile, (0, 0), mask)
    d.rounded_rectangle([20, 20, N - 20, N - 20], 220, outline=(20, 70, 90, 255), width=14)
    capy(Pen(im, 1.06, 50, 52), 'chill')
    return im


for name, colour in (('chill', GREEN), ('worried', AMBER), ('panic', RED)):
    tray(name, colour).save(os.path.join(OUT, f'tray-{name}.png'))

big = app_icon()
big.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'icon.png'))
big.resize((256, 256), Image.LANCZOS).save(
    os.path.join(OUT, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('ok')

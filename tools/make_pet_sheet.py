"""Extract the 4x4 Caramel Capybara Duck Float sprite sheet into a clean RGBA atlas."""
from collections import deque
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'Caramel Capybara Duck Float Sprite Sheet.png'
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'src' / 'renderer' / 'capybara-sheet.png'

CELL_W, CELL_H = 256, 288
BOTTOM_MARGIN = 8
BG = (254, 254, 254)


def find_spans(flags):
    spans, start = [], None
    for i, val in enumerate(flags):
        if val and start is None:
            start = i
        elif not val and start is not None:
            spans.append((start, i - 1))
            start = None
    if start is not None:
        spans.append((start, len(flags) - 1))
    return spans


def is_bg_candidate(rgb):
    r, g, b = rgb
    return min(r, g, b) >= 220 and (max(r, g, b) - min(r, g, b)) <= 22


def is_enclosed_hole_candidate(rgb):
    r, g, b = rgb
    return min(r, g, b) >= 242 and (max(r, g, b) - min(r, g, b)) <= 12


def is_brown_fur(rgb):
    r, g, b = rgb
    return r > g > b and g < 180


def clean_cell(cell_rgb):
    w, h = cell_rgb.size
    px = cell_rgb.load()

    # 1. Flood-fill background from all 4 edges.
    bg = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not bg[y][x] and is_bg_candidate(px[x, y]):
                bg[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not bg[y][x] and is_bg_candidate(px[x, y]):
                bg[y][x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx] and is_bg_candidate(px[nx, ny]):
                bg[ny][nx] = True
                q.append((nx, ny))

    # 2. Enclosed-hole detection: remove interior neutral white pockets touching brown fur
    #    (e.g. gap between waving arm, cheek, and duck head in cell (0,1)) while keeping duck highlights.
    hole_vis = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if bg[y][x] or hole_vis[y][x] or not is_enclosed_hole_candidate(px[x, y]):
                continue
            comp = []
            cq = deque([(x, y)])
            hole_vis[y][x] = True
            touches_fur = False
            while cq:
                cx, cy = cq.popleft()
                comp.append((cx, cy))
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = cx + dx, cy + dy
                    if not (0 <= nx < w and 0 <= ny < h):
                        continue
                    if not bg[ny][nx] and not hole_vis[ny][nx] and is_enclosed_hole_candidate(px[nx, ny]):
                        hole_vis[ny][nx] = True
                        cq.append((nx, ny))
                    elif not bg[ny][nx] and not is_enclosed_hole_candidate(px[nx, ny]):
                        if is_brown_fur(px[nx, ny]):
                            touches_fur = True
            if len(comp) >= 45 and touches_fur:
                for cx, cy in comp:
                    bg[cy][cx] = True

    # 3. BFS distance into foreground: 0 = background, 1 = outer edge, 2 = inner edge, >=3 = solid interior.
    dist = [[0 if bg[y][x] else -1 for x in range(w)] for y in range(h)]
    dq = deque((x, y) for y in range(h) for x in range(w) if bg[y][x])
    while dq:
        x, y = dq.popleft()
        d = dist[y][x]
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and dist[ny][nx] == -1:
                dist[ny][nx] = d + 1
                dq.append((nx, ny))

    # 4. De-fringe & white-decontaminate boundary layers for both Electron alpha and WinForms RGB(1,1,1) key.
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    opx = out.load()
    wr, wg, wb = BG

    for y in range(h):
        for x in range(w):
            d = dist[y][x]
            if d == 0:
                continue
            pr, pg, pb = px[x, y]
            if d >= 3:
                # Clamp near-black away from WinForms TransparencyKey RGB(1,1,1).
                if pr <= 2 and pg <= 2 and pb <= 2:
                    pr, pg, pb = 4, 4, 4
                opx[x, y] = (pr, pg, pb, 255)
                continue

            # Mean interior color I from dist >= 3 in a 5x5 window.
            sr = sg = sb = cnt = 0
            for yy in range(max(0, y - 2), min(h, y + 3)):
                for xx in range(max(0, x - 2), min(w, x + 3)):
                    if dist[yy][xx] >= 3:
                        ir, ig, ib = px[xx, yy]
                        sr += ir
                        sg += ig
                        sb += ib
                        cnt += 1
            if cnt == 0:
                for yy in range(max(0, y - 4), min(h, y + 5)):
                    for xx in range(max(0, x - 4), min(w, x + 5)):
                        if dist[yy][xx] >= 2 and not bg[yy][xx]:
                            ir, ig, ib = px[xx, yy]
                            sr += ir
                            sg += ig
                            sb += ib
                            cnt += 1
            ir, ig, ib = (sr / cnt, sg / cnt, sb / cnt) if cnt else (pr, pg, pb)

            dr, dg, db = ir - wr, ig - wg, ib - wb
            denom = max(dr * dr + dg * dg + db * db, 1.0)
            numer = (pr - wr) * dr + (pg - wg) * dg + (pb - wb) * db
            a = max(0.0, min(1.0, numer / denom))

            if d == 2 and a >= 0.85:
                if pr <= 2 and pg <= 2 and pb <= 2:
                    pr, pg, pb = 4, 4, 4
                opx[x, y] = (pr, pg, pb, 255)
                continue

            if a < 0.22:
                continue

            if a > 0.88:
                alpha = 255
                ur = max(0.0, min(255.0, (pr - (1.0 - a) * wr) / a))
                ug = max(0.0, min(255.0, (pg - (1.0 - a) * wg) / a))
                ub = max(0.0, min(255.0, (pb - (1.0 - a) * wb) / a))
                fr = int(round(0.5 * ur + 0.5 * ir))
                fg = int(round(0.5 * ug + 0.5 * ig))
                fb = int(round(0.5 * ub + 0.5 * ib))
            else:
                alpha = int(round(a * 255))
                ur = max(0.0, min(255.0, (pr - (1.0 - a) * wr) / a))
                ug = max(0.0, min(255.0, (pg - (1.0 - a) * wg) / a))
                ub = max(0.0, min(255.0, (pb - (1.0 - a) * wb) / a))
                fr = int(round(0.5 * ur + 0.5 * ir))
                fg = int(round(0.5 * ug + 0.5 * ig))
                fb = int(round(0.5 * ub + 0.5 * ib))

            if fr <= 2 and fg <= 2 and fb <= 2:
                fr, fg, fb = 4, 4, 4
            opx[x, y] = (fr, fg, fb, alpha)

    return out


def measure_anchors(sprite):
    """Estimate normalized head-top (hx, hy) and neck (nx, ny) inside a 256x288 cell."""
    w, h = sprite.size
    px = sprite.load()
    minx, miny, maxx, maxy = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > 20:
                minx = min(minx, x)
                miny = min(miny, y)
                maxx = max(maxx, x)
                maxy = max(maxy, y)
    # Find the top ridge of the head (near miny + 6..18) to locate horizontal crown center.
    xs = [x for y in range(miny, min(h, miny + 18)) for x in range(w) if px[x, y][3] > 180]
    hx = round(sum(xs) / len(xs)) if xs else (minx + maxx) // 2
    hy = miny
    # Find top of yellow duck float (R > 200, G > 165, B < 95) for neck/scarf placement.
    duck_ys = [y for y in range(miny, maxy + 1) for x in range(w)
               if px[x, y][3] > 200 and px[x, y][0] > 200 and px[x, y][1] > 165 and px[x, y][2] < 95]
    ny = min(duck_ys) if duck_ys else int(miny + 0.52 * (maxy - miny))
    nx = hx
    return (minx, miny, maxx, maxy), (hx, hy), (nx, ny)


def main():
    im = Image.open(SRC).convert('RGB')
    w, h = im.size
    px = im.load()

    row_active = [any(px[x, y][0] < 245 or px[x, y][1] < 245 or px[x, y][2] < 245 for x in range(w)) for y in range(h)]
    col_active = [any(px[x, y][0] < 245 or px[x, y][1] < 245 or px[x, y][2] < 245 for y in range(h)) for x in range(w)]
    ys = find_spans(row_active)
    xs = find_spans(col_active)
    assert len(ys) == 4 and len(xs) == 4, f'Expected 4x4 grid, got {len(ys)}x{len(xs)}'

    atlas = Image.new('RGBA', (CELL_W * 4, CELL_H * 4), (0, 0, 0, 0))
    for r, (y0, y1) in enumerate(ys):
        for c, (x0, x1) in enumerate(xs):
            pad = 10
            box = (max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad + 1), min(h, y1 + pad + 1))
            cleaned = clean_cell(im.crop(box))
            cpx = cleaned.load()
            cw, ch = cleaned.size
            minx, miny, maxx, maxy = cw, ch, -1, -1
            for yy in range(ch):
                for xx in range(cw):
                    if cpx[xx, yy][3] > 20:
                        if xx < minx: minx = xx
                        if xx > maxx: maxx = xx
                        if yy < miny: miny = yy
                        if yy > maxy: maxy = yy
            cropped = cleaned.crop((minx, miny, maxx + 1, maxy + 1))
            kw, kh = cropped.size
            assert kw <= CELL_W and kh <= CELL_H - BOTTOM_MARGIN - 8, f'Cell ({r},{c}) too large: {kw}x{kh}'

            cell_img = Image.new('RGBA', (CELL_W, CELL_H), (0, 0, 0, 0))
            dx = (CELL_W - kw) // 2
            dy = CELL_H - BOTTOM_MARGIN - kh
            cell_img.paste(cropped, (dx, dy), cropped)
            atlas.paste(cell_img, (c * CELL_W, r * CELL_H), cell_img)

            bbox, head, neck = measure_anchors(cell_img)
            print(f'cell({r},{c}): size={kw}x{kh} bbox={bbox} head={head} neck={neck}')

    OUT.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT, optimize=True)
    print(f'Saved {OUT} ({atlas.size[0]}x{atlas.size[1]}, {OUT.stat().st_size} bytes)')


if __name__ == '__main__':
    main()

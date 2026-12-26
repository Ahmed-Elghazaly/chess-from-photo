"""Build the square-crop dataset from the 500 photos.

Mirrors src/vision/{image,warp}.ts exactly: photo resized so its long side is
WORK_PX, a 2x box pyramid, the board-to-image homography from the registered
corners, the pyramid level from the homography's Jacobian, bilinear sampling
with pixel centres at half-integers and edge clamping. Crops are 80x80 here
(2.5 squares) so training can rotate/scale them and then take the same
centred 48x48 the app uses.

Output: crops.npz with x (N,80,80,3) uint8, y (N,) int labels, img (N,) photo
index, cell (N,) 0..63, names, splits, plus check.json with a per-photo
registration sanity score.
"""
import sys, os, json, numpy as np
from PIL import Image, ImageOps

WORK_PX = 2048
SQUARE_PX = int(os.environ.get('SQUARE_PX', '32'))
CROP_PX = SQUARE_PX * 3 // 2
MARGIN = (CROP_PX - SQUARE_PX) // 2
BIG = SQUARE_PX * 5 // 2
EXTRA = (BIG - CROP_PX) // 2
CLASSES = '.PNBRQKpnbrqk'

def load_work(path, work_px=WORK_PX):
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
    s = work_px / max(im.size)
    if s < 1:
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    else:
        s = 1.0
    return np.asarray(im, dtype=np.float32), s

def downsample2(a):
    h, w = a.shape[0] // 2, a.shape[1] // 2
    a = a[:2 * h, :2 * w]
    return (a[0::2, 0::2] + a[0::2, 1::2] + a[1::2, 0::2] + a[1::2, 1::2]) * np.float32(0.25)

def pyramid(a, min_side=32):
    lv = [a]
    while min(lv[-1].shape[:2]) >= 2 * min_side:
        lv.append(downsample2(lv[-1]))
    return lv

def homography4(src, dst):
    A = []; b = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    h = np.linalg.solve(np.array(A, float), np.array(b, float))
    return np.append(h, 1.0).reshape(3, 3)

def apply_h(H, x, y):
    w = H[2, 0] * x + H[2, 1] * y + H[2, 2]
    return (H[0, 0] * x + H[0, 1] * y + H[0, 2]) / w, (H[1, 0] * x + H[1, 1] * y + H[1, 2]) / w

def board_scale(H):
    cx, cy = apply_h(H, 4, 4); ax, ay = apply_h(H, 4 + 1 / SQUARE_PX, 4); bx, by = apply_h(H, 4, 4 + 1 / SQUARE_PX)
    return np.sqrt(abs((ax - cx) * (by - cy) - (ay - cy) * (bx - cx)))

def pyramid_level(scale, n):
    return int(max(0, min(n - 1, np.floor(np.log2(max(scale, 1))))))

def sample_bilinear(img, x, y):
    h, w = img.shape[:2]
    u = x - 0.5; v = y - 0.5
    x0 = np.floor(u); y0 = np.floor(v); fx = (u - x0)[..., None]; fy = (v - y0)[..., None]
    x0 = x0.astype(int); y0 = y0.astype(int)
    xa = np.clip(x0, 0, w - 1); xb = np.clip(x0 + 1, 0, w - 1); ya = np.clip(y0, 0, h - 1); yb = np.clip(y0 + 1, 0, h - 1)
    return (img[ya, xa] * (1 - fx) * (1 - fy) + img[ya, xb] * fx * (1 - fy) + img[yb, xa] * (1 - fx) * fy + img[yb, xb] * fx * fy)

def pyramid_blend(scale, n):
    l = np.log2(max(scale, 1)); level = int(min(n - 1, np.floor(l)))
    if level >= n - 1: return n - 1, 0.0
    return level, float(l - level)

def warp_board(pyr, H, extra=0):
    """Trilinear: blend the two pyramid levels around the board's scale (see warp.ts)."""
    level, t = pyramid_blend(board_scale(H), len(pyr)); f = 2.0 ** level
    m = MARGIN + extra; size = 8 * SQUARE_PX + 2 * m
    g = (np.arange(size) + 0.5 - m) / SQUARE_PX
    bx, by = np.meshgrid(g, g)
    ix, iy = apply_h(H, bx, by)
    out = sample_bilinear(pyr[level], ix / f, iy / f)
    if t > 0:
        out = (1 - t) * out + t * sample_bilinear(pyr[min(level + 1, len(pyr) - 1)], ix / (2 * f), iy / (2 * f))
    return out.astype(np.float32), level

def fen_cells(name):
    rows = name.rsplit('.', 1)[0].split('_')[0].split('-'); out = []
    for r in rows:
        for ch in r: out.extend([0] * int(ch) if ch.isdigit() else [CLASSES.index(ch)])
    return out

if __name__ == '__main__':
    root, corners_json, split_json, out = sys.argv[1:5]
    C = json.load(open(corners_json)); S = json.load(open(split_json))['split']
    names = sorted(C)
    # EXTRA_SIZES=1 adds, for every photo, a second copy at a random working size between
    # 1300 and 3000 px, so the model sees boards at many pixel scales (phones differ).
    extra = int(os.environ.get('EXTRA_SIZES', '0'))
    rng = np.random.default_rng(11)
    jobs = [(i, n, WORK_PX, 0) for i, n in enumerate(names)]
    for v in range(1, extra + 1):
        jobs += [(i, n, int(rng.integers(1300, 3001)), v) for i, n in enumerate(names)]
    X = np.zeros((len(jobs) * 64, BIG, BIG, 3), np.uint8); Y = []; IMG = []; CELL = []; VAR = []; checks = {}
    for j, (i, n, work, variant) in enumerate(jobs):
        a, s = load_work(os.path.join(root, n), work)
        corners = np.array(C[n]['corners']) * s
        H = homography4([(0, 0), (8, 0), (8, 8), (0, 8)], corners)
        w, level = warp_board(pyramid(a), H, EXTRA)
        labels = fen_cells(n)
        gray = w.mean(axis=2)
        dark_lt_light = []
        for cell in range(64):
            r, c = divmod(cell, 8)
            X[j * 64 + cell] = np.clip(np.rint(w[SQUARE_PX * r:SQUARE_PX * r + BIG, SQUARE_PX * c:SQUARE_PX * c + BIG]), 0, 255).astype(np.uint8)
            Y.append(labels[cell]); IMG.append(i); CELL.append(cell); VAR.append(variant)
        # sanity: compare empty dark vs empty light cells (a8 = row 0 col 0 is light)
        o = MARGIN + EXTRA; SQ = SQUARE_PX
        means = np.array([[gray[o + SQ * r + SQ // 4:o + SQ * r + 3 * SQ // 4, o + SQ * c + SQ // 4:o + SQ * c + 3 * SQ // 4].mean() for c in range(8)] for r in range(8)])
        emp = np.array(labels).reshape(8, 8) == 0
        dark = ((np.add.outer(np.arange(8), np.arange(8))) % 2 == 1)
        d = means[emp & dark]; l = means[emp & ~dark]
        if variant: continue
        checks[n] = {'level': level, 'dark_mean': float(d.mean()), 'light_mean': float(l.mean()),
                     'separation': float((l.min() - d.max())), 'split': S[n]}
        if j % 50 == 0: print(j, n, work, checks[n], flush=True)
    np.savez_compressed(out, x=X, y=np.array(Y, np.int8), img=np.array(IMG, np.int16), cell=np.array(CELL, np.int8), variant=np.array(VAR, np.int8),
                        names=np.array(names), splits=np.array([S[n] for n in names]))
    json.dump(checks, open(out.replace('.npz', '_check.json'), 'w'), indent=0)

"""Fixtures for the TypeScript parity tests: a warp computed by dataset.py's NumPy code."""
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dataset as D
out = sys.argv[1]
rng = np.random.default_rng(42)
img = rng.integers(0, 256, size=(83, 97, 3)).astype(np.float32)
# smooth it a little so bilinear interpolation matters
img = (img + np.roll(img, 1, 0) + np.roll(img, 1, 1) + np.roll(img, (1, 1), (0, 1))) / 4
corners = [[14.3, 9.7], [88.1, 12.2], [80.6, 76.4], [9.2, 70.9]]
D.SQUARE_PX = 8; D.CROP_PX = 12; D.MARGIN = 2
pyr = D.pyramid(img, min_side=8)
H = D.homography4([(0, 0), (8, 0), (8, 8), (0, 8)], corners)
w, level = D.warp_board(pyr, H, 0)
D.SQUARE_PX = 4; D.CROP_PX = 6; D.MARGIN = 1
w4, level4 = D.warp_board(pyr, H, 0)
json.dump({'width': 97, 'height': 83, 'image': img.astype(np.float32).ravel().tolist(), 'corners': corners,
           'warps': [{'square': 8, 'level': level, 'warped': w.ravel().round(4).tolist()},
                     {'square': 4, 'level': level4, 'warped': w4.ravel().round(4).tolist()}],
           'pyramid_sizes': [list(p.shape[:2]) for p in pyr]}, open(out, 'w'), separators=(',', ':'))
print('levels', level, level4, 'sizes', w.shape, w4.shape)

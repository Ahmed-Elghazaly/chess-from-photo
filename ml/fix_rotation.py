"""For photos whose registered corners put dark squares where light ones should
be, the dataset's own warp was rotated 90 degrees from its FEN label. Try the
two quarter-turn re-orderings of the corners and keep the one whose occupied
squares (by the label) show the most texture."""
import sys, json, os, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dataset import load_work, pyramid, homography4, warp_board, fen_cells
def score(n, corners, a):
    H = homography4([(0, 0), (8, 0), (8, 8), (0, 8)], corners)
    w, _ = warp_board(pyramid(a), H); g = w.mean(axis=2)
    lab = np.array(fen_cells(n)).reshape(8, 8)
    std = np.array([[g[8 + 32 * r + 6:8 + 32 * r + 26, 8 + 32 * c + 6:8 + 32 * c + 26].std() for c in range(8)] for r in range(8)])
    dark = (np.add.outer(np.arange(8), np.arange(8)) % 2 == 1)
    m = np.array([[g[8 + 32 * r + 4:8 + 32 * r + 28, 8 + 32 * c + 4:8 + 32 * c + 28].mean() for c in range(8)] for r in range(8)])
    emp = lab == 0
    return std[lab != 0].mean() - std[lab == 0].mean(), m[emp & ~dark].mean() - m[emp & dark].mean()
if __name__ == '__main__':
    root, cj, check = sys.argv[1:4]
    C = json.load(open(cj)); K = json.load(open(check))
    fixed = {}
    for n, k in K.items():
        if k['dark_mean'] + 30 <= k['light_mean']: continue
        a, s = load_work(os.path.join(root, n))
        c0 = np.array(C[n]['corners']) * s
        res = []
        for r in (1, 3):
            c = np.roll(c0, -r, axis=0)
            res.append((score(n, c, a), r))
        print(n, res)
        (occ, tone), r = max(res, key=lambda t: t[0][0])
        assert tone > 30, (n, res)
        C[n]['corners'] = np.roll(np.array(C[n]['corners']), -r, axis=0).round(2).tolist()
        C[n]['rotated_from_registration'] = r; fixed[n] = r
    json.dump(C, open(cj, 'w'), indent=0)
    print('fixed', len(fixed))

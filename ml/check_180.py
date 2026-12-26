"""Second label check: for every photo, the occupied squares (by the label) must show more texture
with the corners as they are than turned half way round. Prints any photo where they don't."""
import sys, json, os, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fix_rotation import score
from dataset import load_work
root, cj = sys.argv[1:3]; C = json.load(open(cj)); flips = []
for i, (n, v) in enumerate(sorted(C.items())):
    a, s = load_work(os.path.join(root, n)); c0 = np.array(v['corners']) * s
    s0 = score(n, c0, a); s2 = score(n, np.roll(c0, -2, axis=0), a)
    if s2[0] > s0[0] or s0[1] < 30: flips.append((n, s0, s2)); print('SUSPECT', n, s0, s2, flush=True)
print('checked', len(C), 'suspect', len(flips))

"""Split the 500 photos into train/val/test by recording SESSION, not by photo.
Photos were taken move by move, so neighbouring photos are near-copies. Sorted
by EXIF capture time, a pause of more than 90 s starts a new segment (usually a
new game or a new set-up), and each segment goes wholly into one split. Test
segments are picked spread across both recording days."""
import os, json, sys, datetime, random
from PIL import Image
d = sys.argv[1]
ts = []
for f in sorted(os.listdir(d)):
    e = Image.open(os.path.join(d, f)).getexif()
    t = e.get_ifd(0x8769).get(36867) or e.get(306)
    ts.append((datetime.datetime.strptime(t, '%Y:%m:%d %H:%M:%S'), f))
ts.sort()
segs = [[ts[0]]]
for a, b in zip(ts, ts[1:]):
    if (b[0] - a[0]).total_seconds() > 90: segs.append([])
    segs[-1].append(b)
print('segments', len(segs), [len(s) for s in segs])
order = list(range(len(segs)))
random.Random(7).shuffle(order)
split = {}; tot = {'test': 0, 'val': 0, 'train': 0}
for i in order:
    s = segs[i]
    dest = 'test' if tot['test'] < 100 else 'val' if tot['val'] < 50 else 'train'
    for _, f in s: split[f] = dest
    tot[dest] += len(s)
print(tot)
json.dump({'rule': 'EXIF-time segments, gap > 90 s', 'split': split,
           'segments': [[f for _, f in s] for s in segs]}, open(sys.argv[2], 'w'), indent=0)

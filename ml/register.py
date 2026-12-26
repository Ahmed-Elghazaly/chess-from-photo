"""Find the playing-area corners of every original photo by registering the
dataset's own top-down warp (labeled_preprocessed) back onto the photo with SIFT
+ RANSAC. Output: corners.json {name: {"corners": [[x,y]*4 in original px,
order a8,h8,h1,a1], "inliers": n}}."""
import sys, os, json, cv2, numpy as np
from PIL import Image, ImageOps
root = sys.argv[1]; out = sys.argv[2]
orig_dir = os.path.join(root, 'labeled_originals'); pre_dir = os.path.join(root, 'labeled_preprocessed')
sift = cv2.SIFT_create(nfeatures=6000)
res = {}
names = sorted(os.listdir(orig_dir))
for i, n in enumerate(names):
    stem = n.rsplit('.', 1)[0]
    im = ImageOps.exif_transpose(Image.open(os.path.join(orig_dir, n))).convert('L')
    W, H = im.size; s = 2000 / max(W, H)
    a = np.asarray(im.resize((round(W * s), round(H * s)), Image.LANCZOS))
    pre = Image.open(os.path.join(pre_dir, stem + '.png')).convert('L')
    PW, PH = pre.size; ps = 1000 / max(PW, PH)
    b = np.asarray(pre.resize((round(PW * ps), round(PH * ps)), Image.LANCZOS))
    ka, da = sift.detectAndCompute(a, None); kb, db = sift.detectAndCompute(b, None)
    m = cv2.BFMatcher().knnMatch(db, da, k=2)
    good = [x for x, y in m if x.distance < 0.75 * y.distance]
    src = np.float32([kb[g.queryIdx].pt for g in good]); dst = np.float32([ka[g.trainIdx].pt for g in good])
    Hm, mask = cv2.findHomography(src, dst, cv2.RANSAC, 3.0)
    if Hm is None: print('FAIL', n); continue
    bw, bh = b.shape[1], b.shape[0]
    c = cv2.perspectiveTransform(np.float32([[[0, 0], [bw, 0], [bw, bh], [0, bh]]]), Hm)[0] / s
    res[n] = {'corners': c.round(2).tolist(), 'inliers': int(mask.sum()), 'size': [W, H]}
    if i % 50 == 0: print(i, n, int(mask.sum()), flush=True)
json.dump(res, open(out, 'w'), indent=0)

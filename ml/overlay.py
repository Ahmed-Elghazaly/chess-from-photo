import sys, json, os, cv2, numpy as np
from PIL import Image, ImageOps, ImageDraw
root, cj, out = sys.argv[1], sys.argv[2], sys.argv[3]
names = sys.argv[4:]
C = json.load(open(cj))
tiles = []
for n in names:
    im = ImageOps.exif_transpose(Image.open(os.path.join(root, n))).convert('RGB')
    s = 700 / max(im.size); im = im.resize((round(im.width * s), round(im.height * s)))
    c = np.float32(C[n]['corners']) * s
    H = cv2.getPerspectiveTransform(np.float32([[0, 0], [8, 0], [8, 8], [0, 8]]), c)
    d = ImageDraw.Draw(im)
    for i in range(9):
        p = cv2.perspectiveTransform(np.float32([[[i, 0], [i, 8]], [[0, i], [8, i]]]).reshape(-1, 1, 2), H).reshape(-1, 2)
        d.line([tuple(p[0]), tuple(p[1])], fill=(255, 0, 0), width=1); d.line([tuple(p[2]), tuple(p[3])], fill=(255, 0, 0), width=1)
    fen = n.rsplit('.', 1)[0].split('_')[0].split('-')
    for r, row in enumerate(fen):
        f = 0
        for ch in row:
            if ch.isdigit(): f += int(ch); continue
            p = cv2.perspectiveTransform(np.float32([[[f + 0.5, r + 0.5]]]), H)[0][0]
            d.text((p[0] - 3, p[1] - 14), ch, fill=(255, 0, 255) if ch.islower() else (0, 200, 255)); f += 1
    tiles.append(im)
W = sum(t.width for t in tiles[:3]); 
grid = Image.new('RGB', (3 * 700, ((len(tiles) + 2) // 3) * 470))
for i, t in enumerate(tiles): grid.paste(t, ((i % 3) * 700, (i // 3) * 470))
grid.save(out, quality=90)

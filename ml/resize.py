"""Write every photo at the app's working size (long side 2048, EXIF-rotated) for the TypeScript evaluation."""
import sys, os
from PIL import Image, ImageOps
src, dst = sys.argv[1], sys.argv[2]; os.makedirs(dst, exist_ok=True)
for n in sorted(os.listdir(src)):
    im = ImageOps.exif_transpose(Image.open(os.path.join(src, n))).convert('RGB')
    s = 2048 / max(im.size)
    im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS).save(os.path.join(dst, n.rsplit('.', 1)[0] + '.jpg'), quality=94)

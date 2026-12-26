/**
 * Minimal float image type plus the two resampling operations the pipeline
 * needs: 2x box downsampling (an image pyramid) and bilinear sampling.
 *
 * The training script (ml/dataset.py) implements exactly the same arithmetic in
 * NumPy, so the square crops the classifier sees in the browser match the ones
 * it was trained on; tests/parity.test.ts checks this against crops exported
 * from Python.
 */

/** Interleaved RGB, values 0..255 as float32. Pixel (x, y) covers [x, x+1) x [y, y+1). */
export interface RGBImage {
  width: number;
  height: number;
  data: Float32Array;
}

export interface GrayImage {
  width: number;
  height: number;
  data: Float32Array;
}

export function fromRGBA(rgba: ArrayLike<number>, width: number, height: number): RGBImage {
  const data = new Float32Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    data[i * 3] = rgba[j]!;
    data[i * 3 + 1] = rgba[j + 1]!;
    data[i * 3 + 2] = rgba[j + 2]!;
  }
  return { width, height, data };
}

/** Rec. 601 luma, the same weights OpenCV and PIL use. */
export function toGray(img: RGBImage): GrayImage {
  const n = img.width * img.height;
  const data = new Float32Array(n);
  const s = img.data;
  for (let i = 0; i < n; i++) data[i] = 0.299 * s[i * 3]! + 0.587 * s[i * 3 + 1]! + 0.114 * s[i * 3 + 2]!;
  return { width: img.width, height: img.height, data };
}

/** Halves an image by averaging 2x2 blocks; an odd last row or column is dropped. */
export function downsample2(img: RGBImage): RGBImage {
  const w = Math.floor(img.width / 2);
  const h = Math.floor(img.height / 2);
  const out = new Float32Array(w * h * 3);
  const src = img.data;
  const sw = img.width;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (2 * y * sw + 2 * x) * 3;
      const b = a + 3;
      const c = a + sw * 3;
      const d = c + 3;
      const o = (y * w + x) * 3;
      for (let k = 0; k < 3; k++) out[o + k] = (src[a + k]! + src[b + k]! + src[c + k]! + src[d + k]!) * 0.25;
    }
  }
  return { width: w, height: h, data: out };
}

/** Level 0 is the image itself; each level halves the previous one, down to `minSide` pixels. */
export function buildPyramid(img: RGBImage, minSide = 32): RGBImage[] {
  const levels = [img];
  let cur = img;
  while (Math.min(cur.width, cur.height) >= 2 * minSide) {
    cur = downsample2(cur);
    levels.push(cur);
  }
  return levels;
}

/**
 * Bilinear sample at continuous coordinates (x, y), where pixel centres sit at
 * half-integers. Coordinates outside the image clamp to the edge pixels.
 * Writes 3 channels to `out` at `offset`.
 */
export function sampleBilinear(img: RGBImage, x: number, y: number, out: Float32Array, offset: number): void {
  const u = x - 0.5;
  const v = y - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const w = img.width;
  const h = img.height;
  const xa = x0 < 0 ? 0 : x0 > w - 1 ? w - 1 : x0;
  const xb = x0 + 1 < 0 ? 0 : x0 + 1 > w - 1 ? w - 1 : x0 + 1;
  const ya = y0 < 0 ? 0 : y0 > h - 1 ? h - 1 : y0;
  const yb = y0 + 1 < 0 ? 0 : y0 + 1 > h - 1 ? h - 1 : y0 + 1;
  const d = img.data;
  const i00 = (ya * w + xa) * 3;
  const i10 = (ya * w + xb) * 3;
  const i01 = (yb * w + xa) * 3;
  const i11 = (yb * w + xb) * 3;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  for (let k = 0; k < 3; k++) {
    out[offset + k] = d[i00 + k]! * w00 + d[i10 + k]! * w10 + d[i01 + k]! * w01 + d[i11 + k]! * w11;
  }
}

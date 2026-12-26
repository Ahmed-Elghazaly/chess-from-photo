/**
 * Turns the photo into a straight-on picture of the board and cuts it into
 * one small image per square for the piece classifier.
 *
 * The warped board has `square` pixels per square plus a margin of a quarter
 * square on every side. Each crop is 1.5 squares wide, centred on its
 * square, so it also shows a quarter of a square around it: a piece photographed from slightly off-centre
 * leans outwards, and its top would otherwise be cut off.
 *
 * ml/dataset.py implements the same geometry; keep the two in step.
 */
import { applyH, type Mat3 } from './homography';
import { buildPyramid, sampleBilinear, type RGBImage } from './image';

/** Default geometry; the model file says which square size it was trained at. */
export const SQUARE_PX = 32;

export interface Geometry {
  /** Warped pixels per board square. */
  square: number;
  /** Crop side: 1.5 squares. */
  crop: number;
  /** Margin around the warped board: a quarter square. */
  margin: number;
}

export function geometry(square = SQUARE_PX): Geometry {
  const crop = (square * 3) / 2;
  if (!Number.isInteger(crop) || square % 4) throw new Error(`Square size ${square} must be a multiple of 4`);
  return { square, crop, margin: (crop - square) / 2 };
}

/**
 * Image pixels per warped pixel around the board's centre, from the
 * Jacobian of the homography. Picks which pyramid level to sample from.
 */
export function boardScale(h: Mat3, square = SQUARE_PX): number {
  const [cx, cy] = applyH(h, 4, 4);
  const [ax, ay] = applyH(h, 4 + 1 / square, 4);
  const [bx, by] = applyH(h, 4, 4 + 1 / square);
  const det = Math.abs((ax - cx) * (by - cy) - (ay - cy) * (bx - cx));
  return Math.sqrt(det);
}

/** The pyramid level whose resolution is closest to, but not coarser than, the warped board's. */
export function pyramidLevel(scale: number, levels: number): number {
  const l = Math.floor(Math.log2(Math.max(scale, 1)));
  return Math.max(0, Math.min(levels - 1, l));
}

/**
 * Trilinear ("mipmap") sampling: blend the two pyramid levels around the
 * board's scale, so the crops change smoothly with the board's size in the
 * photo instead of jumping where a hard choice of level would switch (at
 * scales of exactly 2, 4, ...).
 * Returns the finer level and the weight of the coarser one.
 */
export function pyramidBlend(scale: number, levels: number): [number, number] {
  const l = Math.log2(Math.max(scale, 1));
  const level = Math.min(levels - 1, Math.floor(l));
  if (level >= levels - 1) return [levels - 1, 0];
  return [level, l - level];
}

/**
 * Warps the board region. `h` maps board coordinates (0..8 squares across,
 * origin at the photo's first board corner) to level-0 image pixels.
 * `extraMargin` (in warped pixels) widens the output; the app uses 0, the
 * training script uses more room for augmentation.
 */
export function warpBoard(pyramid: readonly RGBImage[], h: Mat3, g: Geometry = geometry(), extraMargin = 0): RGBImage {
  const [level, t] = pyramidBlend(boardScale(h, g.square), pyramid.length);
  const fine = pyramid[level]!;
  const coarse = pyramid[Math.min(level + 1, pyramid.length - 1)]!;
  const f = 2 ** level;
  const m = g.margin + extraMargin;
  const size = 8 * g.square + 2 * m;
  const data = new Float32Array(size * size * 3);
  const tmp = new Float32Array(3);
  for (let y = 0; y < size; y++) {
    const by = (y + 0.5 - m) / g.square;
    for (let x = 0; x < size; x++) {
      const bx = (x + 0.5 - m) / g.square;
      const [ix, iy] = applyH(h, bx, by);
      const o = (y * size + x) * 3;
      sampleBilinear(fine, ix / f, iy / f, data, o);
      if (t > 0) {
        sampleBilinear(coarse, ix / (2 * f), iy / (2 * f), tmp, 0);
        for (let k = 0; k < 3; k++) data[o + k] = (1 - t) * data[o + k]! + t * tmp[k]!;
      }
    }
  }
  return { width: size, height: size, data };
}

export function warpPhoto(photo: RGBImage, h: Mat3, g: Geometry = geometry()): RGBImage {
  return warpBoard(buildPyramid(photo), h, g);
}

/**
 * The crop around grid cell (row, col), where row 0 is the top of the
 * warped board, as planar CHW floats scaled to 0..1.
 */
export function cropCell(
  warped: RGBImage,
  row: number,
  col: number,
  g: Geometry = geometry(),
  out?: Float32Array,
): Float32Array {
  const n = g.crop * g.crop;
  const res = out ?? new Float32Array(3 * n);
  const x0 = col * g.square;
  const y0 = row * g.square;
  const w = warped.width;
  const d = warped.data;
  for (let y = 0; y < g.crop; y++) {
    for (let x = 0; x < g.crop; x++) {
      const s = ((y0 + y) * w + (x0 + x)) * 3;
      const t = y * g.crop + x;
      res[t] = d[s]! / 255;
      res[n + t] = d[s + 1]! / 255;
      res[2 * n + t] = d[s + 2]! / 255;
    }
  }
  return res;
}

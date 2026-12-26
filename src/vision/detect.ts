/**
 * Finds the chessboard in a photo, without any learning:
 *
 * 1. Shrink the photo to about DETECT_PX on its long side and blur it.
 * 2. Find "X-corners", the saddle points where four squares meet: there the
 *    Hessian determinant of the intensity is strongly negative, while edges
 *    and blobs give zero or positive values. A ring test then keeps only
 *    points whose surroundings go light-dark-light-dark.
 * 3. Grow a lattice: from a seed cell of four X-corners, predict each
 *    neighbouring lattice point through a homography, snap it to the nearest
 *    X-corner, refit, repeat. The best lattice has up to 7 x 7 points.
 * 4. Slide an 8 x 8 window over the lattice and keep the placement whose
 *    squares alternate most consistently, which also works when pieces hide
 *    a whole outer row of corners.
 * 5. Extrapolate the four outer corners of the playing area.
 *
 * The user can drag the corners afterwards, so a miss is never final.
 */
import { applyH, fitHomography, type Mat3, type Point } from './homography';
import { buildPyramid, toGray, type GrayImage, type RGBImage } from './image';

export const DETECT_PX = 800;
/**
 * The lattice may grow past the board's 7 x 7 inner corners: points on the
 * board's printed edge or its coordinate letters can line up with it. Growth
 * is capped a little wider, and placeBoard() picks the right 8 x 8 window.
 */
const MAX_SPAN = 9;

export interface XCorner {
  x: number;
  y: number;
  score: number;
}

export interface Detection {
  /** Outer corners of the 8x8 playing area in the input image's pixels, clockwise from the top-left. */
  corners: [Point, Point, Point, Point];
  /** Inner lattice points that matched, of 49. */
  matched: number;
  /** RMS distance of matched points from the fitted lattice, in squares. */
  residual: number;
  /** 0..1, how sure the detector is. */
  confidence: number;
  /** Detected X-corners in input pixels (for the debug overlay). */
  xcorners: Point[];
}

export function gaussianBlur(img: GrayImage, sigma: number): GrayImage {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) {
    k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
    s += k[i + r]!;
  }
  for (let i = 0; i < k.length; i++) k[i]! /= s;
  const { width: w, height: h } = img;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        a += k[i + r]! * img.data[y * w + xx]!;
      }
      tmp[y * w + x] = a;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        a += k[i + r]! * tmp[yy * w + x]!;
      }
      out[y * w + x] = a;
    }
  }
  return { width: w, height: h, data: out };
}

/** Saddle-ness: Ixy² − Ixx·Iyy (minus the Hessian determinant). Positive at X-corners. */
export function saddleResponse(img: GrayImage): Float32Array {
  const { width: w, height: h, data: d } = img;
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const ixx = d[i - 1]! - 2 * d[i]! + d[i + 1]!;
      const iyy = d[i - w]! - 2 * d[i]! + d[i + w]!;
      const ixy = (d[i - w - 1]! + d[i + w + 1]! - d[i - w + 1]! - d[i + w - 1]!) / 4;
      out[i] = ixy * ixy - ixx * iyy;
    }
  }
  return out;
}

function bilinearGray(img: GrayImage, x: number, y: number): number {
  const x0 = Math.max(0, Math.min(img.width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(img.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const w = img.width;
  const d = img.data;
  const i = y0 * w + x0;
  return d[i]! * (1 - fx) * (1 - fy) + d[i + 1]! * fx * (1 - fy) + d[i + w]! * (1 - fx) * fy + d[i + w + 1]! * fx * fy;
}

/**
 * Ring test: on a circle around a true X-corner, intensity crosses its mean
 * exactly 4 times, and opposite quarters agree (light faces light).
 * Returns a contrast score, or 0 if the pattern is wrong.
 */
export function ringScore(img: GrayImage, x: number, y: number, radius: number): number {
  const n = 24;
  const v = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    v[i] = bilinearGray(img, x + radius * Math.cos(a), y + radius * Math.sin(a));
    mean += v[i]!;
  }
  mean /= n;
  let crossings = 0;
  for (let i = 0; i < n; i++) if (v[i]! - mean >= 0 !== v[(i + 1) % n]! - mean >= 0) crossings++;
  if (crossings !== 4) return 0;
  // Opposite points should be alike; points a quarter-turn apart should differ.
  let same = 0;
  let diff = 0;
  for (let i = 0; i < n / 2; i++) same += Math.abs(v[i]! - v[i + n / 2]!);
  const q = n / 4;
  for (let i = 0; i < n; i++) diff += Math.abs(v[i]! - v[(i + q) % n]!);
  same /= n / 2;
  diff /= n;
  // Edges of the board and letters printed beside it can cross 4 times too,
  // but their opposite sides don't match.
  if (same > 0.5 * diff) return 0;
  return diff - same;
}

/** Sub-pixel saddle position from a least-squares quadric fit to a 5x5 patch. */
function refineSaddle(img: GrayImage, x: number, y: number): [number, number] | null {
  // Normal equations for I = a x² + b xy + c y² + d x + e y + f.
  const A = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  const B = new Array<number>(6).fill(0);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const v = img.data[(y + dy) * img.width + (x + dx)]!;
      const f = [dx * dx, dx * dy, dy * dy, dx, dy, 1];
      for (let i = 0; i < 6; i++) {
        B[i]! += f[i]! * v;
        for (let j = 0; j < 6; j++) A[i]![j]! += f[i]! * f[j]!;
      }
    }
  }
  const s = solve(A, B);
  if (!s) return null;
  const [a, b, c, d, e] = s as [number, number, number, number, number];
  const det = 4 * a * c - b * b;
  if (det >= 0) return null; // not a saddle
  const ox = (-2 * c * d + b * e) / det;
  const oy = (b * d - 2 * a * e) / det;
  if (Math.abs(ox) > 1.5 || Math.abs(oy) > 1.5) return null;
  return [x + ox, y + oy];
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-9) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

/** X-corner candidates in a grey image, strongest first. */
export function findXCorners(gray: GrayImage, maxCount = 500): XCorner[] {
  const blurred = gaussianBlur(gray, 1.6);
  const resp = saddleResponse(blurred);
  const { width: w, height: h } = gray;
  const r = 4;
  let maxR = 0;
  for (const v of resp) if (v > maxR) maxR = v;
  const thr = maxR * 0.004;
  const cands: XCorner[] = [];
  for (let y = r + 3; y < h - r - 3; y++) {
    for (let x = r + 3; x < w - r - 3; x++) {
      const v = resp[y * w + x]!;
      if (v <= thr) continue;
      let isMax = true;
      for (let dy = -r; dy <= r && isMax; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if ((dx || dy) && resp[(y + dy) * w + x + dx]! > v) {
            isMax = false;
            break;
          }
        }
      if (!isMax) continue;
      const ring = ringScore(blurred, x, y, 4.5);
      if (ring < 12) continue;
      const refined = refineSaddle(blurred, x, y);
      if (!refined) continue;
      cands.push({ x: refined[0], y: refined[1], score: ring });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands.slice(0, maxCount);
}

interface Lattice {
  h: number[];
  /** lattice key "u,v" -> point index */
  matches: Map<string, number>;
  umin: number;
  umax: number;
  vmin: number;
  vmax: number;
}

const key = (u: number, v: number) => `${u},${v}`;

class PointGrid {
  private readonly cells = new Map<string, number[]>();
  constructor(
    private readonly pts: readonly XCorner[],
    private readonly cell: number,
  ) {
    pts.forEach((p, i) => {
      const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell));
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    });
  }
  /** Nearest point to (x, y) within `maxDist`, or -1. */
  nearest(x: number, y: number, maxDist: number): number {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const span = Math.ceil(maxDist / this.cell);
    let best = -1;
    let bestD = maxDist * maxDist;
    for (let gy = cy - span; gy <= cy + span; gy++)
      for (let gx = cx - span; gx <= cx + span; gx++) {
        for (const i of this.cells.get(key(gx, gy)) ?? []) {
          const p = this.pts[i]!;
          const d = (p.x - x) ** 2 + (p.y - y) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    return best;
  }
  /** The k nearest points to point i (excluding itself). */
  knn(i: number, k: number, radius: number): number[] {
    const p = this.pts[i]!;
    const cx = Math.floor(p.x / this.cell);
    const cy = Math.floor(p.y / this.cell);
    const span = Math.ceil(radius / this.cell);
    const found: [number, number][] = [];
    for (let gy = cy - span; gy <= cy + span; gy++)
      for (let gx = cx - span; gx <= cx + span; gx++)
        for (const j of this.cells.get(key(gx, gy)) ?? []) {
          if (j === i) continue;
          const q = this.pts[j]!;
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d <= radius) found.push([d, j]);
        }
    found.sort((a, b) => a[0] - b[0]);
    return found.slice(0, k).map((f) => f[1]);
  }
}

function growLattice(pts: readonly XCorner[], grid: PointGrid, seed: [number, number, number, number]): Lattice | null {
  const matches = new Map<string, number>([
    [key(0, 0), seed[0]],
    [key(1, 0), seed[1]],
    [key(0, 1), seed[2]],
    [key(1, 1), seed[3]],
  ]);
  const used = new Set<number>(seed);
  let umin = 0;
  let umax = 1;
  let vmin = 0;
  let vmax = 1;
  const refit = (): number[] | null => {
    const src: Point[] = [];
    const dst: Point[] = [];
    for (const [k, i] of matches) {
      const [u, v] = k.split(',').map(Number) as [number, number];
      src.push([u, v]);
      dst.push([pts[i]!.x, pts[i]!.y]);
    }
    return fitHomography(src, dst);
  };
  let h = refit();
  if (!h) return null;
  for (let pass = 0; pass < 12; pass++) {
    let added = 0;
    for (let u = umin - 1; u <= umax + 1; u++) {
      for (let v = vmin - 1; v <= vmax + 1; v++) {
        if (matches.has(key(u, v))) continue;
        if (Math.max(u, umax) - Math.min(u, umin) > MAX_SPAN || Math.max(v, vmax) - Math.min(v, vmin) > MAX_SPAN)
          continue;
        const [px, py] = applyH(h, u, v);
        const [qx, qy] = applyH(h, u + 1, v);
        const [rx, ry] = applyH(h, u, v + 1);
        const cellSize = Math.min(Math.hypot(qx - px, qy - py), Math.hypot(rx - px, ry - py));
        if (!(cellSize > 4)) continue;
        const j = grid.nearest(px, py, 0.28 * cellSize);
        if (j < 0 || used.has(j)) continue;
        matches.set(key(u, v), j);
        used.add(j);
        umin = Math.min(umin, u);
        umax = Math.max(umax, u);
        vmin = Math.min(vmin, v);
        vmax = Math.max(vmax, v);
        added++;
      }
    }
    if (!added) break;
    const nh = refit();
    if (!nh) return null;
    h = nh;
  }
  return { h, matches, umin, umax, vmin, vmax };
}

function latticeResidual(pts: readonly XCorner[], l: Lattice): number {
  let s = 0;
  for (const [k, i] of l.matches) {
    const [u, v] = k.split(',').map(Number) as [number, number];
    const [x, y] = applyH(l.h, u, v);
    const [x2, y2] = applyH(l.h, u + 1, v);
    const cell = Math.hypot(x2 - x, y2 - y);
    s += ((pts[i]!.x - x) ** 2 + (pts[i]!.y - y) ** 2) / (cell * cell);
  }
  return Math.sqrt(s / l.matches.size);
}

/** Mean grey of the visible parts of lattice cell [u, u+1] x [v, v+1] (corners, where pieces rarely stand). */
function cellTone(gray: GrayImage, h: Mat3, u: number, v: number): number {
  const vals: number[] = [];
  for (const [a, b] of [
    [0.15, 0.15],
    [0.85, 0.15],
    [0.15, 0.85],
    [0.85, 0.85],
    [0.5, 0.12],
    [0.5, 0.88],
    [0.12, 0.5],
    [0.88, 0.5],
  ] as const) {
    const [x, y] = applyH(h, u + a, v + b);
    if (x < 0 || y < 0 || x > gray.width - 1 || y > gray.height - 1) return NaN;
    vals.push(bilinearGray(gray, x, y));
  }
  vals.sort((p, q) => p - q);
  // Trimmed mean: a piece covering one or two sample points shouldn't decide the tone.
  const mid = vals.slice(2, 6);
  return mid.reduce((s, x) => s + x, 0) / mid.length;
}

/**
 * Where the 8x8 board sits on the lattice: inner corner u0..u0+6, v0..v0+6.
 * Scores each placement by how consistently its 64 cells alternate.
 */
function placeBoard(gray: GrayImage, l: Lattice): [number, number] {
  let best: [number, number] = [l.umin, l.vmin];
  let bestScore = -Infinity;
  const range = (lo: number, hi: number): number[] => {
    const a = Math.min(lo, hi - 6);
    const b = Math.max(lo, hi - 6);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  };
  for (const u0 of range(l.umin, l.umax)) {
    for (const v0 of range(l.vmin, l.vmax)) {
      const tones: number[] = [];
      let valid = true;
      for (let i = 0; i < 8 && valid; i++)
        for (let j = 0; j < 8; j++) {
          const t = cellTone(gray, l.h, u0 - 1 + i, v0 - 1 + j);
          if (Number.isNaN(t)) {
            valid = false;
            break;
          }
          tones.push(t);
        }
      if (!valid) continue;
      const mean = tones.reduce((s, x) => s + x, 0) / 64;
      let score = 0;
      tones.forEach((t, k) => {
        const i = Math.floor(k / 8);
        const j = k % 8;
        score += (t - mean) * ((i + j) % 2 ? 1 : -1);
      });
      score = Math.abs(score) / 64;
      if (score > bestScore) {
        bestScore = score;
        best = [u0, v0];
      }
    }
  }
  return best;
}

/** Orders four points clockwise (in image coordinates, y down), starting with the one nearest the top-left. */
export function orderCorners(p: readonly Point[]): [Point, Point, Point, Point] {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length;
  const cy = p.reduce((s, q) => s + q[1], 0) / p.length;
  const sorted = [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  // atan2 with y down sorts clockwise on screen, starting from the left.
  let start = 0;
  for (let i = 1; i < 4; i++) if (sorted[i]![0] + sorted[i]![1] < sorted[start]![0] + sorted[start]![1]) start = i;
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]!) as [Point, Point, Point, Point];
}

/** A homography followed by scaling the image by `f`. */
function scaleH(h: Mat3, f: number): number[] {
  return h.map((v, i) => (i < 6 ? v * f : v));
}

/** Re-finds a saddle near (x, y) on a finer image: strongest response within `r` px, then the quadric fit. */
function refineAt(img: GrayImage, x: number, y: number, r: number): [number, number] | null {
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < r + 3 || cy < r + 3 || cx >= img.width - r - 3 || cy >= img.height - r - 3) return null;
  const w = img.width;
  const d = img.data;
  let best = -Infinity;
  let bx = cx;
  let by = cy;
  for (let yy = cy - r; yy <= cy + r; yy++)
    for (let xx = cx - r; xx <= cx + r; xx++) {
      const i = yy * w + xx;
      const ixx = d[i - 1]! - 2 * d[i]! + d[i + 1]!;
      const iyy = d[i - w]! - 2 * d[i]! + d[i + w]!;
      const ixy = (d[i - w - 1]! + d[i + w + 1]! - d[i - w + 1]! - d[i + w - 1]!) / 4;
      const v = ixy * ixy - ixx * iyy;
      if (v > best) {
        best = v;
        bx = xx;
        by = yy;
      }
    }
  const res = refineSaddle(img, bx, by);
  if (!res || Math.hypot(res[0] - x, res[1] - y) > r + 1) return null;
  return res;
}

export function detectBoard(photo: RGBImage): Detection | null {
  const pyr = buildPyramid(photo);
  let level = 0;
  while (level < pyr.length - 1 && Math.max(pyr[level]!.width, pyr[level]!.height) > DETECT_PX * 1.5) level++;
  const small = pyr[level]!;
  const f = 2 ** level;
  const gray = toGray(small);
  const pts = findXCorners(gray);
  if (pts.length < 9) return null;
  const longSide = Math.max(gray.width, gray.height);
  const grid = new PointGrid(pts, longSide / 40);
  let best: Lattice | null = null;
  let bestRes = Infinity;
  const seeds = Math.min(pts.length, 80);
  outer: for (let s = 0; s < seeds; s++) {
    const nb = grid.knn(s, 6, longSide / 4);
    for (let a = 0; a < nb.length; a++) {
      for (let b = a + 1; b < nb.length; b++) {
        const p = pts[s]!;
        const q = pts[nb[a]!]!;
        const r = pts[nb[b]!]!;
        const v1x = q.x - p.x;
        const v1y = q.y - p.y;
        const v2x = r.x - p.x;
        const v2y = r.y - p.y;
        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);
        const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (Math.abs(cos) > 0.6 || l1 / l2 > 1.8 || l2 / l1 > 1.8) continue;
        const sIdx = grid.nearest(q.x + r.x - p.x, q.y + r.y - p.y, 0.3 * Math.min(l1, l2));
        if (sIdx < 0 || sIdx === s) continue;
        const lat = growLattice(pts, grid, [s, nb[a]!, nb[b]!, sIdx]);
        if (!lat) continue;
        const res = latticeResidual(pts, lat);
        if (
          !best ||
          lat.matches.size > best.matches.size ||
          (lat.matches.size === best.matches.size && res < bestRes)
        ) {
          best = lat;
          bestRes = res;
        }
        if (best.matches.size >= 45) break outer;
      }
    }
  }
  if (!best || best.matches.size < 12) return null;
  const [u0, v0] = placeBoard(gray, best);
  // Refit using only the corners inside the chosen window (letters printed
  // beside the board must not pull the fit), refined on a finer pyramid level.
  const fine = Math.max(0, level - 1);
  const fineGray = gaussianBlur(toGray(pyr[fine]!), 1.6 * 2 ** (level - fine));
  const ratio = 2 ** (level - fine);
  const src: Point[] = [];
  const dst: Point[] = [];
  for (const [k, i] of best.matches) {
    const [u, v] = k.split(',').map(Number) as [number, number];
    if (u < u0 || u > u0 + 6 || v < v0 || v > v0 + 6) continue;
    const p = pts[i]!;
    const r = refineAt(fineGray, p.x * ratio, p.y * ratio, Math.max(2, Math.round(ratio * 1.5)));
    src.push([u, v]);
    dst.push(r ? [r[0] * 2 ** fine, r[1] * 2 ** fine] : [p.x * f, p.y * f]);
  }
  const h = src.length >= 8 ? (fitHomography(src, dst) ?? scaleH(best.h, f)) : scaleH(best.h, f);
  const outer = [
    [u0 - 1, v0 - 1],
    [u0 + 7, v0 - 1],
    [u0 + 7, v0 + 7],
    [u0 - 1, v0 + 7],
  ].map(([u, v]) => applyH(h, u!, v!) as Point);
  const matched = src.length;
  const residual = bestRes;
  const confidence = Math.max(0, Math.min(1, (matched - 12) / 30)) * Math.max(0, 1 - residual / 0.15);
  return {
    corners: orderCorners(outer),
    matched,
    residual,
    confidence,
    xcorners: pts.map((p) => [p.x * f, p.y * f] as Point),
  };
}

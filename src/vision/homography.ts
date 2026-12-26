/**
 * Plane-to-plane projective transforms (homographies), stored as 3x3
 * row-major arrays with h[8] normalised to 1 where possible.
 */
export type Mat3 = readonly number[];
export type Point = readonly [number, number];

export function applyH(h: Mat3, x: number, y: number): [number, number] {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  return [(h[0]! * x + h[1]! * y + h[2]!) / w, (h[3]! * x + h[4]! * y + h[5]!) / w];
}

export function multiplyH(a: Mat3, b: Mat3): number[] {
  const out = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[r * 3 + k]! * b[k * 3 + c]!;
      out[r * 3 + c] = s;
    }
  return out;
}

export function invertH(h: Mat3): number[] {
  const [a, b, c, d, e, f, g, i, j] = h as [number, number, number, number, number, number, number, number, number];
  const A = e * j - f * i;
  const B = -(d * j - f * g);
  const C = d * i - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-300) throw new Error('Homography is singular');
  const inv = [
    A,
    -(b * j - c * i),
    b * f - c * e,
    B,
    a * j - c * g,
    -(a * f - c * d),
    C,
    -(a * i - b * g),
    a * e - b * d,
  ].map((v) => v / det);
  return normalise(inv);
}

function normalise(h: number[]): number[] {
  const s = Math.abs(h[8]!) > 1e-12 ? h[8]! : 1;
  return h.map((v) => v / s);
}

/** Solves A x = b in place by Gaussian elimination with partial pivoting. Returns null if singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    if (Math.abs(A[piv]![col]!) < 1e-12) return null;
    [A[col], A[piv]] = [A[piv]!, A[col]!];
    [b[col], b[piv]] = [b[piv]!, b[col]!];
    for (let r = col + 1; r < n; r++) {
      const f = A[r]![col]! / A[col]![col]!;
      if (f === 0) continue;
      for (let k = col; k < n; k++) A[r]![k]! -= f * A[col]![k]!;
      b[r]! -= f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let k = r + 1; k < n; k++) s -= A[r]![k]! * x[k]!;
    x[r] = s / A[r]![r]!;
  }
  return x;
}

/**
 * Least-squares homography mapping src[i] to dst[i] (at least 4 pairs), by
 * the normalised direct linear transform: both point sets are shifted and
 * scaled to unit spread first (Hartley 1997), then the 9 unknowns are the
 * eigenvector of AᵀA with the smallest eigenvalue.
 */
export function fitHomography(src: readonly Point[], dst: readonly Point[]): number[] | null {
  const n = src.length;
  if (n < 4 || dst.length !== n) return null;
  const Ts = normaliser(src);
  const Td = normaliser(dst);
  const ata = Array.from({ length: 9 }, () => new Array<number>(9).fill(0));
  for (let i = 0; i < n; i++) {
    const [x, y] = applyH(Ts, src[i]![0], src[i]![1]);
    const [u, v] = applyH(Td, dst[i]![0], dst[i]![1]);
    const r1 = [-x, -y, -1, 0, 0, 0, u * x, u * y, u];
    const r2 = [0, 0, 0, -x, -y, -1, v * x, v * y, v];
    for (const r of [r1, r2]) for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) ata[a]![b]! += r[a]! * r[b]!;
  }
  const h = smallestEigenvector(ata);
  if (!h) return null;
  // H = Td^-1 * Hn * Ts
  const out = multiplyH(multiplyH(invertH(Td), h), Ts);
  if (!out.every(Number.isFinite) || Math.abs(out[8]!) < 1e-15) return null;
  return normalise(out);
}

/** Exact homography from four point pairs. */
export function homographyFrom4(src: readonly Point[], dst: readonly Point[]): number[] | null {
  return fitHomography(src, dst);
}

function normaliser(pts: readonly Point[]): number[] {
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x;
    my += y;
  }
  mx /= pts.length;
  my /= pts.length;
  let d = 0;
  for (const [x, y] of pts) d += Math.hypot(x - mx, y - my);
  d /= pts.length;
  const s = d > 0 ? Math.SQRT2 / d : 1;
  return [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
}

/** Cyclic Jacobi eigen-decomposition of a symmetric matrix; returns the eigenvector of the smallest eigenvalue. */
export function smallestEigenvector(m: number[][]): number[] | null {
  const n = m.length;
  const a = m.map((r) => r.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p]![q]! ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p]![q]!;
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k]![p]!;
          const akq = a[k]![q]!;
          a[k]![p] = c * akp - s * akq;
          a[k]![q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p]![k]!;
          const aqk = a[q]![k]!;
          a[p]![k] = c * apk - s * aqk;
          a[q]![k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k]![p]!;
          const vkq = v[k]![q]!;
          v[k]![p] = c * vkp - s * vkq;
          v[k]![q] = s * vkp + c * vkq;
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i < n; i++) if (a[i]![i]! < a[best]![best]!) best = i;
  const vec = v.map((r) => r[best]!);
  return vec.every(Number.isFinite) ? vec : null;
}

/** Homography that maps board coordinates (0..8 squares, origin at corner 0) to the image. */
export function boardToImage(corners: readonly Point[]): number[] | null {
  return homographyFrom4(
    [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ],
    corners,
  );
}

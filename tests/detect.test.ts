import { describe, expect, it } from 'vitest';
import { detectBoard, findXCorners, orderCorners, ringScore, gaussianBlur } from '../src/vision/detect';
import { applyH, boardToImage, invertH, type Point } from '../src/vision/homography';
import { toGray, type RGBImage } from '../src/vision/image';

/** A deterministic pseudo-random generator, so the synthetic photos are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

interface Scene {
  width: number;
  height: number;
  corners: Point[];
  /** Squares (row, col) holding a "piece": a disc of the given grey. */
  pieces?: [number, number, number][];
  pieceRadius?: number;
  /** Grey discs of radius 0.34 squares centred on these board points (hiding X-corners). */
  blots?: [number, number, number][];
  noise?: number;
}

/**
 * Renders a board the way a camera would see it: a light border around 8x8
 * alternating squares, under a perspective transform, on a grainy, striped
 * floor, with round "pieces" covering some square corners. Supersampled 3x3.
 */
function render(s: Scene): RGBImage {
  const h = boardToImage(s.corners)!;
  const inv = invertH(h);
  const rand = rng(7);
  const data = new Float32Array(s.width * s.height * 3);
  const pieces = new Map((s.pieces ?? []).map(([r, c, g]) => [r * 8 + c, g]));
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      let acc = 0;
      for (let sy = 0; sy < 3; sy++)
        for (let sx = 0; sx < 3; sx++) {
          const [bx, by] = applyH(inv, x + (sx + 0.5) / 3, y + (sy + 0.5) / 3);
          let v: number;
          if (bx >= 0 && bx < 8 && by >= 0 && by < 8) {
            const r = Math.floor(by);
            const c = Math.floor(bx);
            v = (r + c) % 2 === 0 ? 215 : 70;
            const g = pieces.get(r * 8 + c);
            if (g !== undefined && Math.hypot(bx - c - 0.5, by - r - 0.5) < (s.pieceRadius ?? 0.42)) v = g;
            for (const [px, py, pg] of s.blots ?? []) if (Math.hypot(bx - px, by - py) < 0.34) v = pg;
          } else if (bx > -0.6 && bx < 8.6 && by > -0.6 && by < 8.6) {
            v = 225; // printed border
          } else {
            v = 130 + 25 * Math.sin((x + 0.3 * y) / 9) + 20 * Math.sin(y / 31); // wooden floor
          }
          acc += v;
        }
      const g = acc / 9 + (rand() - 0.5) * (s.noise ?? 10);
      data.set([g * 1.02, g, g * 0.95], (y * s.width + x) * 3);
    }
  }
  return { width: s.width, height: s.height, data };
}

function cornerError(found: readonly Point[], truth: readonly Point[]): number {
  const side = Math.hypot(truth[1]![0] - truth[0]![0], truth[1]![1] - truth[0]![1]) / 8;
  let best = Infinity;
  for (let k = 0; k < 4; k++) {
    let m = 0;
    for (let i = 0; i < 4; i++) {
      const p = found[(i + k) % 4]!;
      m = Math.max(m, Math.hypot(p[0] - truth[i]![0], p[1] - truth[i]![1]));
    }
    best = Math.min(best, m);
  }
  return best / side;
}

describe('board detection on rendered photos', () => {
  it('finds a straight-on board to a few hundredths of a square', () => {
    const corners: Point[] = [
      [150, 70],
      [490, 70],
      [490, 410],
      [150, 410],
    ];
    const d = detectBoard(render({ width: 640, height: 480, corners }))!;
    expect(d).not.toBeNull();
    expect(d.matched).toBe(49);
    expect(cornerError(d.corners, corners)).toBeLessThan(0.03);
    expect(d.confidence).toBeGreaterThan(0.8);
  });

  it('handles rotation and strong perspective', () => {
    const corners: Point[] = [
      [210, 60],
      [520, 120],
      [470, 430],
      [110, 350],
    ];
    const d = detectBoard(render({ width: 640, height: 480, corners }))!;
    expect(cornerError(d.corners, corners)).toBeLessThan(0.05);
  });

  it('places the 8x8 window correctly when pieces hide every corner of the outer rows', () => {
    const corners: Point[] = [
      [160, 60],
      [480, 70],
      [490, 400],
      [150, 395],
    ];
    const pieces: [number, number, number][] = [];
    // Pieces on the back ranks, and something covering every X-corner on lines 1 and 7.
    const blots: [number, number, number][] = [];
    for (let c = 0; c < 8; c++) pieces.push([0, c, 40], [7, c, 240]);
    for (let i = 1; i < 8; i++) blots.push([i, 1, 40], [i, 7, 240]);
    const d = detectBoard(render({ width: 640, height: 480, corners, pieces, blots }))!;
    expect(d).not.toBeNull();
    expect(d.matched).toBeLessThanOrEqual(35);
    expect(cornerError(d.corners, corners)).toBeLessThan(0.06);
  });

  it('reports no board in a photo of a floor', () => {
    const corners: Point[] = [
      [-2000, -2000],
      [-1990, -2000],
      [-1990, -1990],
      [-2000, -1990],
    ];
    expect(detectBoard(render({ width: 320, height: 240, corners }))).toBeNull();
  });

  it('keeps X-corners and rejects edges with the ring test', () => {
    const corners: Point[] = [
      [40, 40],
      [200, 40],
      [200, 200],
      [40, 200],
    ];
    const img = gaussianBlur(toGray(render({ width: 240, height: 240, corners, noise: 0 })), 1.6);
    // (60, 60) is an inner corner; (50, 120) is on a square's edge.
    expect(ringScore(img, 60, 60, 4.5)).toBeGreaterThan(40);
    expect(ringScore(img, 50, 70, 4.5)).toBe(0);
    const xs = findXCorners(toGray(render({ width: 240, height: 240, corners })));
    expect(xs.length).toBeGreaterThanOrEqual(45);
  });

  it('orders corners clockwise from the top-left', () => {
    expect(
      orderCorners([
        [10, 90],
        [90, 10],
        [10, 10],
        [90, 90],
      ]),
    ).toEqual([
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ]);
  });
});

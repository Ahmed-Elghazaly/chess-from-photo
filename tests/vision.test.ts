import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyH,
  boardToImage,
  fitHomography,
  homographyFrom4,
  invertH,
  multiplyH,
  smallestEigenvector,
  solveLinear,
  type Point,
} from '../src/vision/homography';
import { buildPyramid, downsample2, fromRGBA, sampleBilinear, toGray, type RGBImage } from '../src/vision/image';
import { boardScale, cropCell, geometry, pyramidBlend, pyramidLevel, warpBoard, warpPhoto } from '../src/vision/warp';

const H: number[] = [1.2, 0.1, 30, -0.05, 0.9, 12, 0.0004, -0.0002, 1];

describe('homography', () => {
  it('recovers a known homography from four and from many points, with noise', () => {
    const src: Point[] = [];
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) src.push([i * 50, j * 40]);
    const dst = src.map(([x, y]) => applyH(H, x, y));
    const fit = fitHomography(src, dst)!;
    for (let i = 0; i < 9; i++) expect(fit[i]).toBeCloseTo(H[i]!, 6);
    const four = homographyFrom4(src.slice(0, 4).concat([src[48]!]).slice(1, 5), dst.slice(1, 5))!;
    const [x, y] = applyH(four, src[2]![0], src[2]![1]);
    expect(x).toBeCloseTo(dst[2]![0], 6);
    expect(y).toBeCloseTo(dst[2]![1], 6);
    const noisy = dst.map(([u, v], k) => [u + Math.sin(k * 7.1) * 0.3, v + Math.cos(k * 3.3) * 0.3] as Point);
    const fit2 = fitHomography(src, noisy)!;
    const [px, py] = applyH(fit2, 150, 120);
    const [tx, ty] = applyH(H, 150, 120);
    expect(Math.hypot(px - tx, py - ty)).toBeLessThan(0.3);
  });

  it('inverts and composes', () => {
    const I = multiplyH(H, invertH(H));
    const n = I.map((v) => v / I[8]!);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => {
      expect(n[i]).toBeCloseTo(v, 9);
    });
    expect(() => invertH([1, 2, 3, 2, 4, 6, 1, 1, 1])).toThrow(/singular/);
  });

  it('maps board coordinates to the given corners', () => {
    const corners: Point[] = [
      [100, 50],
      [400, 60],
      [420, 380],
      [90, 360],
    ];
    const b = boardToImage(corners)!;
    corners.forEach((c, i) => {
      const [bx, by] = [
        [0, 0],
        [8, 0],
        [8, 8],
        [0, 8],
      ][i]!;
      const [x, y] = applyH(b, bx!, by!);
      expect(x).toBeCloseTo(c[0], 8);
      expect(y).toBeCloseTo(c[1], 8);
    });
    expect(fitHomography(corners.slice(0, 3), corners.slice(0, 3))).toBeNull();
  });

  it('solves linear systems and finds the smallest eigenvector', () => {
    expect(
      solveLinear(
        [
          [2, 1],
          [1, 3],
        ],
        [3, 5],
      )!.map((v) => Math.round(v * 1e9) / 1e9),
    ).toEqual([0.8, 1.4]);
    expect(
      solveLinear(
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    ).toBeNull();
    const v = smallestEigenvector([
      [4, 1, 0],
      [1, 3, 0],
      [0, 0, 0.5],
    ])!;
    expect(Math.abs(v[2]!)).toBeCloseTo(1, 9);
  });
});

describe('image', () => {
  const img: RGBImage = fromRGBA(
    Uint8ClampedArray.from({ length: 5 * 3 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256)),
    5,
    3,
  );

  it('downsamples by 2x2 averages, dropping an odd edge', () => {
    const d = downsample2(img);
    expect([d.width, d.height]).toEqual([2, 1]);
    const at = (x: number, y: number, c: number) => img.data[(y * 5 + x) * 3 + c]!;
    expect(d.data[0]).toBeCloseTo((at(0, 0, 0) + at(1, 0, 0) + at(0, 1, 0) + at(1, 1, 0)) / 4, 5);
    expect(buildPyramid(img, 1).map((l) => [l.width, l.height])).toEqual([
      [5, 3],
      [2, 1],
    ]);
  });

  it('samples bilinearly with pixel centres at half-integers, clamping at the edges', () => {
    const out = new Float32Array(3);
    sampleBilinear(img, 0.5, 0.5, out, 0);
    expect(out[0]).toBe(img.data[0]);
    sampleBilinear(img, 1, 0.5, out, 0);
    expect(out[1]).toBeCloseTo((img.data[1]! + img.data[4]!) / 2, 5);
    sampleBilinear(img, -10, -10, out, 0);
    expect(out[2]).toBe(img.data[2]);
    sampleBilinear(img, 50, 50, out, 0);
    expect(out[0]).toBe(img.data[(2 * 5 + 4) * 3]);
    expect(toGray(img).data[0]).toBeCloseTo(0.299 * img.data[0]! + 0.587 * img.data[1]! + 0.114 * img.data[2]!, 4);
  });
});

describe('warp parity with the training code', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/warp-parity.json', import.meta.url), 'utf8')) as {
    width: number;
    height: number;
    image: number[];
    corners: Point[];
    warps: { square: number; level: number; warped: number[] }[];
    pyramid_sizes: number[][];
  };
  const img: RGBImage = { width: fx.width, height: fx.height, data: Float32Array.from(fx.image) };
  const pyr = buildPyramid(img, 8);

  it('builds the same pyramid', () => {
    expect(pyr.map((l) => [l.height, l.width])).toEqual(fx.pyramid_sizes);
  });

  for (const w of fx.warps) {
    it(`warps exactly like ml/dataset.py at ${w.square} px per square (pyramid level ${w.level})`, () => {
      const h = boardToImage(fx.corners)!;
      const g = geometry(w.square);
      expect(pyramidBlend(boardScale(h, w.square), pyr.length)[0]).toBe(w.level);
      expect(pyramidLevel(boardScale(h, w.square), pyr.length)).toBe(w.level);
      const out = warpBoard(pyr, h, g);
      expect(out.data.length).toBe(w.warped.length);
      let maxd = 0;
      for (let i = 0; i < out.data.length; i++) maxd = Math.max(maxd, Math.abs(out.data[i]! - w.warped[i]!));
      expect(maxd).toBeLessThan(2e-3);
    });
  }

  it('cuts centred crops in channel-first order', () => {
    const h = boardToImage(fx.corners)!;
    const g = geometry(8);
    const out = warpBoard(pyr, h, g);
    const crop = cropCell(out, 2, 3, g);
    expect(crop.length).toBe(3 * 12 * 12);
    // Top-left of cell (2, 3)'s crop is warped pixel (24, 16).
    expect(crop[0]).toBeCloseTo(out.data[(16 * out.width + 24) * 3]! / 255, 6);
    expect(crop[144]).toBeCloseTo(out.data[(16 * out.width + 24) * 3 + 1]! / 255, 6);
    expect(() => geometry(6)).toThrow(/multiple of 4/);
  });
});

describe('warpPhoto', () => {
  it('builds the pyramid itself and matches warpBoard', () => {
    const img: RGBImage = {
      width: 200,
      height: 150,
      data: Float32Array.from({ length: 200 * 150 * 3 }, (_, i) => (i * 7) % 255),
    };
    const corners: Point[] = [
      [20, 10],
      [180, 15],
      [170, 140],
      [25, 135],
    ];
    const h = boardToImage(corners)!;
    const a = warpPhoto(img, h, geometry(8));
    const b = warpBoard(buildPyramid(img), h, geometry(8));
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(pyramidBlend(1000, 3)).toEqual([2, 0]);
  });
});

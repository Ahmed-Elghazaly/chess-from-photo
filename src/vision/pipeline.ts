/**
 * The whole reading pipeline, independent of the DOM so it runs in a Web
 * Worker, in Node for the accuracy evaluation, and in unit tests:
 * photo -> board corners -> warped board -> 64 crops -> probabilities ->
 * orientation -> most likely legal position.
 */
import { decodeLegal, type Decoded } from '../chess/decode';
import { detectBoard, type Detection } from './detect';
import type { Point } from './homography';
import { buildPyramid, type RGBImage } from './image';
import type { Net } from './net';
import { guessOrientation, type OrientationGuess } from './orientation';
import { probsForSquares, readGrid, type Orientation } from './recognize';

export interface Reading {
  corners: [Point, Point, Point, Point];
  detection: Detection | null;
  /** Grid-order probabilities (see recognize.ts). */
  gridProbs: Float32Array;
  tones: Float32Array;
  orientation: OrientationGuess;
  timings: { detectMs: number; readMs: number };
}

export interface PhotoContext {
  photo: RGBImage;
  pyramid: RGBImage[];
}

export function prepare(photo: RGBImage): PhotoContext {
  return { photo, pyramid: buildPyramid(photo) };
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Finds the board (unless corners are given) and reads every square. Returns null if no board was found. */
export function readPhoto(ctx: PhotoContext, net: Net, corners?: readonly Point[]): Reading | null {
  const t0 = now();
  const detection = corners ? null : detectBoard(ctx.photo);
  const t1 = now();
  const use = (corners ?? detection?.corners) as [Point, Point, Point, Point] | undefined;
  if (!use) return null;
  const grid = readGrid(ctx.pyramid, use, net);
  const orientation = guessOrientation(grid.probs, grid.tones);
  const t2 = now();
  return {
    corners: use,
    detection,
    gridProbs: grid.probs,
    tones: grid.tones,
    orientation,
    timings: { detectMs: t1 - t0, readMs: t2 - t1 },
  };
}

export function decodeFor(gridProbs: Float32Array, o: Orientation): Decoded & { probs: Float32Array } {
  const probs = probsForSquares(gridProbs, o);
  return { ...decodeLegal(probs), probs };
}

/**
 * From photo + board corners to per-square piece probabilities.
 *
 * Grid cells are indexed in the photo's frame: cell (row, col) with row 0
 * along the edge from corner 0 to corner 1 (corners run clockwise from the
 * top-left). `orientation` (0..3 quarter turns) says which way the board is
 * turned in the photo; orientation 0 means White sat at the bottom of the
 * photo, so cell (0, 0) is a8.
 */
import { boardToImage, type Point } from './homography';
import type { RGBImage } from './image';
import type { Net } from './net';
import { cropCell, geometry, type Geometry, warpBoard } from './warp';

export const CLASSES = '.PNBRQKpnbrqk';
export type Orientation = 0 | 1 | 2 | 3;

/** Probabilities in photo-grid order: probs[cell * 13 + class], cell = row * 8 + col. */
export interface GridReading {
  probs: Float32Array;
  /** Mean tone of each grid cell's corners, used to tell light squares from dark. */
  tones: Float32Array;
  warped: RGBImage;
}

export function readGrid(pyramid: readonly RGBImage[], corners: readonly Point[], net: Net): GridReading {
  const h = boardToImage(corners);
  if (!h) throw new Error('The four corners do not make a board');
  const g = geometry(net.header.square_px);
  const warped = warpBoard(pyramid, h, g);
  const probs = new Float32Array(64 * 13);
  const tones = new Float32Array(64);
  const crop = new Float32Array(3 * g.crop * g.crop);
  for (let cell = 0; cell < 64; cell++) {
    const row = Math.floor(cell / 8);
    const col = cell % 8;
    cropCell(warped, row, col, g, crop);
    probs.set(net.probabilities(crop), cell * 13);
    tones[cell] = cellTone(warped, row, col, g);
  }
  return { probs, tones, warped };
}

/** Mean grey of the four corner patches of a cell in the warped board (pieces rarely cover them). */
export function cellTone(warped: RGBImage, row: number, col: number, g: Geometry = geometry()): number {
  const w = warped.width;
  const d = warped.data;
  const x0 = g.margin + col * g.square;
  const y0 = g.margin + row * g.square;
  const p = Math.round(g.square / 5); // patch side
  const e = Math.round(g.square / 16); // inset from the cell edge
  const vals: number[] = [];
  for (const [ox, oy] of [
    [e, e],
    [g.square - e - p, e],
    [e, g.square - e - p],
    [g.square - e - p, g.square - e - p],
  ] as const) {
    let s = 0;
    for (let y = 0; y < p; y++)
      for (let x = 0; x < p; x++) {
        const i = ((y0 + oy + y) * w + x0 + ox + x) * 3;
        s += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
      }
    vals.push(s / (p * p));
  }
  vals.sort((a, b) => a - b);
  return (vals[1]! + vals[2]!) / 2;
}

/** Board square (0 = a8 ... 63 = h1) shown in grid cell (row, col) for a given orientation. */
export function squareForCell(row: number, col: number, o: Orientation): number {
  switch (o) {
    case 0:
      return row * 8 + col;
    case 1: // board turned a quarter-turn clockwise in the photo: a8 at the top-right
      return (7 - col) * 8 + row;
    case 2: // White at the top of the photo: a8 at the bottom-right
      return (7 - row) * 8 + (7 - col);
    case 3: // a quarter-turn anticlockwise: a8 at the bottom-left
      return col * 8 + (7 - row);
  }
}

/** Grid cell shown at board square `sq` (inverse of squareForCell). */
export function cellForSquare(sq: number, o: Orientation): [number, number] {
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) if (squareForCell(row, col, o) === sq) return [row, col];
  throw new Error(`Bad square ${sq}`);
}

/** Reorders grid probabilities into board-square order for an orientation. */
export function probsForSquares(grid: Float32Array, o: Orientation): Float32Array {
  const out = new Float32Array(64 * 13);
  for (let cell = 0; cell < 64; cell++) {
    const sq = squareForCell(Math.floor(cell / 8), cell % 8, o);
    out.set(grid.subarray(cell * 13, cell * 13 + 13), sq * 13);
  }
  return out;
}

/**
 * Light and dark squares decide half of the orientation question: a1 is
 * always dark, so in orientations 0 and 2 grid cell (0, 0) is light, in 1 and
 * 3 it is dark. Returns +1 if the cells with even row+col are lighter, -1 if
 * darker, scaled by how clear the difference is.
 */
export function evenCellsLighter(tones: Float32Array): number {
  let even = 0;
  let odd = 0;
  for (let c = 0; c < 64; c++) {
    if ((Math.floor(c / 8) + (c % 8)) % 2 === 0) even += tones[c]!;
    else odd += tones[c]!;
  }
  return (even - odd) / 32;
}

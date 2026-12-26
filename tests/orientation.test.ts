import { describe, expect, it } from 'vitest';
import { CLASSES } from '../src/chess/decode';
import { parsePlacement, START_FEN } from '../src/chess/position';
import { guessOrientation, pieceScore } from '../src/vision/orientation';
import {
  cellForSquare,
  evenCellsLighter,
  probsForSquares,
  squareForCell,
  type Orientation,
} from '../src/vision/recognize';

/** Grid-order probabilities and cell tones for a board photographed in orientation `o`. */
function photographed(placement: string, o: Orientation) {
  const board = parsePlacement(placement);
  const grid = new Float32Array(64 * 13);
  const tones = new Float32Array(64);
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) {
      const sq = squareForCell(row, col, o);
      const cell = row * 8 + col;
      grid[cell * 13 + CLASSES.indexOf(board[sq] ?? '.')] = 1;
      const file = sq % 8;
      const rank = 8 - Math.floor(sq / 8);
      tones[cell] = (file + rank) % 2 === 1 ? 60 : 200; // a1 dark
    }
  return { grid, tones };
}

describe('orientation', () => {
  it('maps cells to squares and back for all four turns', () => {
    for (const o of [0, 1, 2, 3] as const) {
      const seen = new Set<number>();
      for (let r = 0; r < 8; r++)
        for (let c = 0; c < 8; c++) {
          const sq = squareForCell(r, c, o);
          seen.add(sq);
          expect(cellForSquare(sq, o)).toEqual([r, c]);
        }
      expect(seen.size).toBe(64);
    }
    // White at the bottom: top-left is a8. Quarter-turn clockwise: a8 at the top-right.
    expect(squareForCell(0, 0, 0)).toBe(0);
    expect(squareForCell(0, 7, 1)).toBe(0);
    expect(squareForCell(7, 7, 2)).toBe(0);
    expect(squareForCell(7, 0, 3)).toBe(0);
    expect(() => cellForSquare(64, 0)).toThrow();
  });

  it('reorders probabilities into board order', () => {
    const { grid } = photographed(START_FEN.split(' ')[0]!, 2);
    const sq = probsForSquares(grid, 2);
    expect(sq[0 * 13 + CLASSES.indexOf('r')]).toBe(1);
    expect(sq[60 * 13 + CLASSES.indexOf('K')]).toBe(1);
  });

  it('recovers each orientation from square colours and pawn ranks', () => {
    const fen = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1';
    for (const o of [0, 1, 2, 3] as const) {
      const { grid, tones } = photographed(fen, o);
      expect(evenCellsLighter(tones) > 0).toBe(o % 2 === 0);
      const g = guessOrientation(grid, tones);
      expect(g.orientation).toBe(o);
      expect(g.guessed).toBe(false);
    }
  });

  it('says it is guessing when there are no pawns or kings to go on', () => {
    const { grid, tones } = photographed('8/8/3N4/8/8/4n3/8/8', 2);
    const g = guessOrientation(grid, tones);
    expect(g.guessed).toBe(true);
    expect([0, 2]).toContain(g.orientation);
    expect(pieceScore(new Float32Array(64 * 13))).toBe(0);
  });
});

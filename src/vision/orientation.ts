/**
 * Which way round is the board in the photo? Two clues:
 *
 * 1. Colour: a1 is always a dark square. Whether grid cell (0, 0) is light or
 *    dark leaves two of the four quarter-turns.
 * 2. Pieces: pawns never move backwards, so White's pawns sit on lower ranks
 *    than Black's in nearly every real position, and kings usually stay near
 *    their own side. The two remaining turns are scored on that.
 *
 * With no pawns or kings to go on, it assumes White sat at the bottom of the
 * photo, and says it is guessing.
 */
import { rankOf } from '../chess/position';
import { evenCellsLighter, probsForSquares, type Orientation } from './recognize';

const N = 13;
const P = 1;
const KW = 6;
const p = 7;
const kB = 12;

export interface OrientationGuess {
  orientation: Orientation;
  /** True when the clues were too weak to be sure. */
  guessed: boolean;
  /** Score of each orientation (higher is more plausible), for the debug view. */
  scores: number[];
}

/** How plausible a board-order probability table is, from pawn and king ranks. */
export function pieceScore(sqProbs: Float32Array): number {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) {
    const r = rankOf(sq) - 4.5; // -3.5 (rank 1) .. +3.5 (rank 8)
    s += -r * sqProbs[sq * N + P]! + r * sqProbs[sq * N + p]!;
    s += 0.5 * (-r * sqProbs[sq * N + KW]! + r * sqProbs[sq * N + kB]!);
  }
  return s;
}

export function guessOrientation(gridProbs: Float32Array, tones: Float32Array): OrientationGuess {
  const lighter = evenCellsLighter(tones);
  // Orientation 0: cell (0,0) = a8, a light square, and even cells are the light ones.
  const pair: [Orientation, Orientation] = lighter >= 0 ? [0, 2] : [1, 3];
  const scores = ([0, 1, 2, 3] as const).map((o) => pieceScore(probsForSquares(gridProbs, o)));
  const [a, b] = pair;
  const diff = scores[a]! - scores[b]!;
  const colourSure = Math.abs(lighter) > 15;
  if (Math.abs(diff) < 1) return { orientation: a, guessed: true, scores };
  return { orientation: diff > 0 ? a : b, guessed: !colourSure, scores };
}

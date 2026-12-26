/**
 * Turns per-square probabilities into the most likely position that obeys
 * the hard rules of chess material:
 *
 * - no pawns on the first or last rank;
 * - exactly one king of each colour;
 * - at most 8 pawns and 16 pieces per side, and no more promoted pieces than
 *   missing pawns.
 *
 * Most photos need no change: the classifier's best guess already obeys them.
 * When it doesn't (say two squares both look like a white king), the decoder
 * keeps the arrangement that loses the least probability. The king step is
 * exact; the counting steps are greedy, which is exact whenever one change
 * fixes the problem and close otherwise. Every change is reported so the app
 * can show it.
 */
import { minimumPromotions } from './validate';
import { type Color, type Piece, type Square, rankOf } from './position';

export const CLASSES = '.PNBRQKpnbrqk';
const N = 13;
const K = CLASSES.indexOf('K');
const k = CLASSES.indexOf('k');

export interface Decoded {
  board: Square[];
  /** Probability of the chosen label on each square. */
  confidence: Float32Array;
  /** Squares where the rules changed the classifier's first choice. */
  changed: number[];
}

const pieceAt = (c: number): Square => (c === 0 ? null : (CLASSES[c] as Piece));
const isPawn = (c: number) => c === 1 || c === 7;
const colourOf = (c: number): Color | null => (c === 0 ? null : c <= 6 ? 'w' : 'b');

export function argmaxBoard(probs: Float32Array): Square[] {
  const board: Square[] = [];
  for (let sq = 0; sq < 64; sq++) {
    let best = 0;
    for (let c = 1; c < N; c++) if (probs[sq * N + c]! > probs[sq * N + best]!) best = c;
    board.push(pieceAt(best));
  }
  return board;
}

export function decodeLegal(probs: Float32Array): Decoded {
  const lp = new Float64Array(64 * N);
  for (let i = 0; i < lp.length; i++) lp[i] = Math.log(Math.max(probs[i]!, 1e-9));
  const allowed = (sq: number, c: number) => !(isPawn(c) && (rankOf(sq) === 1 || rankOf(sq) === 8));
  const bestOf = (sq: number, ok: (c: number) => boolean): number => {
    let best = -1;
    for (let c = 0; c < N; c++)
      if (allowed(sq, c) && ok(c) && (best < 0 || lp[sq * N + c]! > lp[sq * N + best]!)) best = c;
    return best;
  };
  const noKing = (c: number) => c !== K && c !== k;

  // Kings: choose the pair of squares that costs least, every other square takes its best non-king label.
  const label = new Int32Array(64);
  const gain = (sq: number, king: number) => lp[sq * N + king]! - lp[sq * N + bestOf(sq, noKing)]!;
  let bestPair: [number, number] = [0, 1];
  let bestGain = -Infinity;
  for (let s = 0; s < 64; s++) {
    const gs = gain(s, K);
    for (let t = 0; t < 64; t++) {
      if (t === s) continue;
      const g = gs + gain(t, k);
      if (g > bestGain) {
        bestGain = g;
        bestPair = [s, t];
      }
    }
  }
  for (let sq = 0; sq < 64; sq++) label[sq] = bestOf(sq, noKing);
  label[bestPair[0]] = K;
  label[bestPair[1]] = k;

  const kings = new Set(bestPair);
  // Greedy repairs for counts: repeatedly make the cheapest single change that reduces the violation.
  const violation = (c: Color): number => {
    let pawns = 0;
    let pieces = 0;
    const board = boardOf(label);
    for (let sq = 0; sq < 64; sq++) {
      const col = colourOf(label[sq]!);
      if (col !== c) continue;
      pieces++;
      if (isPawn(label[sq]!)) pawns++;
    }
    return (
      Math.max(0, pawns - 8) +
      Math.max(0, pieces - 16) +
      Math.max(0, minimumPromotions(board, c) - Math.max(0, 8 - pawns))
    );
  };
  for (const c of ['w', 'b'] as const) {
    for (let guard = 0; guard < 64 && violation(c) > 0; guard++) {
      const before = violation(c);
      let best: [number, number] | null = null;
      let bestLoss = Infinity;
      for (let sq = 0; sq < 64; sq++) {
        if (kings.has(sq) || colourOf(label[sq]!) !== c) continue;
        const cur = label[sq]!;
        for (let alt = 0; alt < N; alt++) {
          if (alt === cur || !allowed(sq, alt) || !noKing(alt)) continue;
          const loss = lp[sq * N + cur]! - lp[sq * N + alt]!;
          if (loss >= bestLoss) continue;
          label[sq] = alt;
          const better = violation(c) < before && violation(c === 'w' ? 'b' : 'w') <= violationOther(c);
          label[sq] = cur;
          if (better) {
            bestLoss = loss;
            best = [sq, alt];
          }
        }
      }
      if (!best) break;
      label[best[0]] = best[1];
    }
  }
  function violationOther(c: Color): number {
    return violation(c === 'w' ? 'b' : 'w');
  }

  const board = boardOf(label);
  const first = argmaxBoard(probs);
  const confidence = new Float32Array(64);
  const changed: number[] = [];
  for (let sq = 0; sq < 64; sq++) {
    confidence[sq] = probs[sq * N + label[sq]!]!;
    if (first[sq] !== board[sq]) changed.push(sq);
  }
  return { board, confidence, changed };
}

function boardOf(label: Int32Array): Square[] {
  return Array.from(label, (c) => pieceAt(c));
}

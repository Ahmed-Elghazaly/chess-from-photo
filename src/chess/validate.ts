/**
 * Checks that a position read from a photo could occur in a real game before
 * it is sent to the engine. Stockfish assumes a legal position: given two
 * white kings, or a side in check that isn't to move, it can crash or answer
 * nonsense. Every error message names the squares involved so the app can
 * highlight them.
 */
import { attackersOf, isAttacked, kingSquare } from './movegen';
import {
  type Castling,
  type Color,
  type Piece,
  type Position,
  type Square,
  colorOf,
  fileOf,
  isDark,
  makePiece,
  opposite,
  rankOf,
  squareAt,
  squareName,
  typeOf,
} from './position';

export interface Issue {
  code:
    | 'king-count'
    | 'kings-touch'
    | 'pawn-back-rank'
    | 'too-many-pawns'
    | 'too-many-pieces'
    | 'too-many-promotions'
    | 'wrong-side-in-check'
    | 'too-many-checkers'
    | 'castling'
    | 'en-passant';
  severity: 'error' | 'warning';
  message: string;
  squares: number[];
}

const SIDE: Record<Color, string> = { w: 'White', b: 'Black' };

function squaresOf(board: readonly Square[], p: Piece): number[] {
  const out: number[] = [];
  board.forEach((q, i) => {
    if (q === p) out.push(i);
  });
  return out;
}

/** Castling rights that the board allows: king and rook still on their starting squares. */
export function possibleCastling(board: readonly Square[]): Castling {
  const at = (f: number, r: number) => board[squareAt(f, r)];
  const wk = at(4, 1) === 'K';
  const bk = at(4, 8) === 'k';
  return {
    K: wk && at(7, 1) === 'R',
    Q: wk && at(0, 1) === 'R',
    k: bk && at(7, 8) === 'r',
    q: bk && at(0, 8) === 'r',
  };
}

/**
 * En passant targets the side to move could have: the opponent's pawn stands
 * where a two-square push would have put it, the two squares it crossed are
 * empty, and a pawn of the side to move is beside it to capture it.
 */
export function possibleEnPassant(board: readonly Square[], turn: Color): number[] {
  const out: number[] = [];
  const them = opposite(turn);
  const pawnRank = turn === 'w' ? 5 : 4;
  const targetRank = turn === 'w' ? 6 : 3;
  const fromRank = turn === 'w' ? 7 : 2;
  for (let f = 0; f < 8; f++) {
    if (board[squareAt(f, pawnRank)] !== makePiece(them, 'p')) continue;
    if (board[squareAt(f, targetRank)] || board[squareAt(f, fromRank)]) continue;
    const capturer = makePiece(turn, 'p');
    const beside = [f - 1, f + 1].some((g) => g >= 0 && g < 8 && board[squareAt(g, pawnRank)] === capturer);
    if (beside) out.push(squareAt(f, targetRank));
  }
  return out;
}

/**
 * The fewest pieces of colour `c` that must be promoted pawns: more than one
 * queen, more than two rooks or knights, or two bishops on squares of one
 * colour.
 */
export function minimumPromotions(board: readonly Square[], c: Color): number {
  const n = (t: 'q' | 'r' | 'n') => squaresOf(board, makePiece(c, t)).length;
  const bishops = squaresOf(board, makePiece(c, 'b'));
  const dark = bishops.filter(isDark).length;
  const light = bishops.length - dark;
  return (
    Math.max(0, n('q') - 1) +
    Math.max(0, n('r') - 2) +
    Math.max(0, n('n') - 2) +
    Math.max(0, dark - 1) +
    Math.max(0, light - 1)
  );
}

export function validate(pos: Position): Issue[] {
  const { board, turn } = pos;
  const issues: Issue[] = [];
  const err = (code: Issue['code'], message: string, squares: number[] = []) =>
    issues.push({ code, severity: 'error', message, squares });

  for (const c of ['w', 'b'] as const) {
    const kings = squaresOf(board, makePiece(c, 'k'));
    if (kings.length !== 1) {
      err(
        'king-count',
        kings.length === 0
          ? `${SIDE[c]} has no king.`
          : `${SIDE[c]} has ${kings.length} kings (${kings.map(squareName).join(', ')}).`,
        kings,
      );
    }
    const pawns = squaresOf(board, makePiece(c, 'p'));
    const pieces = board.flatMap((p, i) => (p && colorOf(p) === c ? [i] : []));
    if (pawns.length > 8) err('too-many-pawns', `${SIDE[c]} has ${pawns.length} pawns; the most possible is 8.`, pawns);
    if (pieces.length > 16)
      err('too-many-pieces', `${SIDE[c]} has ${pieces.length} pieces; the most possible is 16.`, pieces);
    const promoted = minimumPromotions(board, c);
    if (pawns.length <= 8 && promoted > 8 - pawns.length) {
      const extra = pieces.filter((i) => {
        const t = typeOf(board[i]!);
        return t !== 'p' && t !== 'k';
      });
      err(
        'too-many-promotions',
        `${SIDE[c]} would need at least ${promoted} promoted pawns, but only ${8 - pawns.length} pawns are missing.`,
        extra,
      );
    }
  }

  const backRankPawns = board.flatMap((p, i) =>
    p && typeOf(p) === 'p' && (rankOf(i) === 1 || rankOf(i) === 8) ? [i] : [],
  );
  if (backRankPawns.length)
    err(
      'pawn-back-rank',
      `Pawns can't stand on the first or last rank (${backRankPawns.map(squareName).join(', ')}).`,
      backRankPawns,
    );

  const wk = kingSquare(board, 'w');
  const bk = kingSquare(board, 'b');
  const oneKingEach = squaresOf(board, 'K').length === 1 && squaresOf(board, 'k').length === 1;
  if (oneKingEach) {
    if (Math.abs(fileOf(wk) - fileOf(bk)) <= 1 && Math.abs(rankOf(wk) - rankOf(bk)) <= 1) {
      err('kings-touch', 'The two kings are next to each other, which can never happen.', [wk, bk]);
    }
    const other = opposite(turn);
    const otherKing = other === 'w' ? wk : bk;
    if (isAttacked(board, otherKing, turn)) {
      err(
        'wrong-side-in-check',
        `${SIDE[other]} is in check, but it's ${SIDE[turn]}'s turn. Either the side to move is wrong or a piece was misread.`,
        [otherKing, ...attackersOf(board, otherKing, turn)],
      );
    }
    const myKing = turn === 'w' ? wk : bk;
    const checkers = attackersOf(board, myKing, other);
    if (checkers.length > 2) {
      err(
        'too-many-checkers',
        `${SIDE[turn]}'s king is attacked by ${checkers.length} pieces at once; a single move can give at most double check.`,
        [myKing, ...checkers],
      );
    }
  }

  const allowed = possibleCastling(board);
  const bad = (['K', 'Q', 'k', 'q'] as const).filter((k) => pos.castling[k] && !allowed[k]);
  if (bad.length) {
    err(
      'castling',
      `Castling rights ${bad.join('')} need the king and rook on their starting squares.`,
      bad.map((k) => squareAt(k.toLowerCase() === 'k' ? 7 : 0, k === k.toUpperCase() ? 1 : 8)),
    );
  }
  if (pos.ep >= 0 && !possibleEnPassant(board, turn).includes(pos.ep)) {
    err('en-passant', `En passant on ${squareName(pos.ep)} isn't possible in this position.`, [pos.ep]);
  }
  return issues;
}

export const hasErrors = (issues: readonly Issue[]): boolean => issues.some((i) => i.severity === 'error');

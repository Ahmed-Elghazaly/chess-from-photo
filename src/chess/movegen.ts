/**
 * Legal move generation, verified by perft against the standard published
 * node counts (tests/movegen.test.ts). Used to validate positions read from a
 * photo, to spot checkmate and stalemate without asking the engine, and to turn
 * the engine's UCI moves into readable notation.
 */
import {
  type Color,
  type Piece,
  type PieceType,
  type Position,
  colorOf,
  fileOf,
  makePiece,
  opposite,
  rankOf,
  squareAt,
  typeOf,
} from './position';

export interface Move {
  from: number;
  to: number;
  piece: Piece;
  captured: Piece | null;
  promotion: PieceType | null;
  /** 'ep' = en passant, 'K' / 'Q' = king- / queen-side castling, 'double' = two-square pawn push. */
  special: 'ep' | 'K' | 'Q' | 'double' | null;
}

const KNIGHT: readonly [number, number][] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const KING: readonly [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
const ROOK_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const BISHOP_DIRS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Square reached from `sq` by (df, dr), or -1 if it falls off the board. */
function step(sq: number, df: number, dr: number): number {
  const f = fileOf(sq) + df;
  const r = rankOf(sq) + dr;
  return f < 0 || f > 7 || r < 1 || r > 8 ? -1 : squareAt(f, r);
}

/** Is `sq` attacked by any piece of colour `by`? */
export function isAttacked(board: readonly (Piece | null)[], sq: number, by: Color): boolean {
  // Pawns: a white pawn attacks diagonally upwards, so look one rank down.
  const pawnDr = by === 'w' ? -1 : 1;
  const pawn = makePiece(by, 'p');
  for (const df of [-1, 1]) {
    const s = step(sq, df, pawnDr);
    if (s >= 0 && board[s] === pawn) return true;
  }
  const knight = makePiece(by, 'n');
  for (const [df, dr] of KNIGHT) {
    const s = step(sq, df, dr);
    if (s >= 0 && board[s] === knight) return true;
  }
  const king = makePiece(by, 'k');
  for (const [df, dr] of KING) {
    const s = step(sq, df, dr);
    if (s >= 0 && board[s] === king) return true;
  }
  const rook = makePiece(by, 'r');
  const bishop = makePiece(by, 'b');
  const queen = makePiece(by, 'q');
  for (const [dirs, slider] of [
    [ROOK_DIRS, rook],
    [BISHOP_DIRS, bishop],
  ] as const) {
    for (const [df, dr] of dirs) {
      let s = step(sq, df, dr);
      while (s >= 0) {
        const p = board[s];
        if (p) {
          if (p === slider || p === queen) return true;
          break;
        }
        s = step(s, df, dr);
      }
    }
  }
  return false;
}

/** Does the piece on `from` attack `to` (ignoring whose turn it is and pins)? */
export function attacks(board: readonly (Piece | null)[], from: number, to: number): boolean {
  const p = board[from];
  if (!p || from === to) return false;
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  const t = typeOf(p);
  if (t === 'p') return Math.abs(df) === 1 && dr === (colorOf(p) === 'w' ? 1 : -1);
  if (t === 'n') return (Math.abs(df) === 1 && Math.abs(dr) === 2) || (Math.abs(df) === 2 && Math.abs(dr) === 1);
  if (t === 'k') return Math.max(Math.abs(df), Math.abs(dr)) === 1;
  const straight = df === 0 || dr === 0;
  const diagonal = Math.abs(df) === Math.abs(dr);
  if (!((straight && (t === 'r' || t === 'q')) || (diagonal && (t === 'b' || t === 'q')))) return false;
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  for (let s = step(from, sf, sr); s !== to; s = step(s, sf, sr)) if (board[s]) return false;
  return true;
}

/** All squares holding a piece of colour `by` that attacks `sq`. */
export function attackersOf(board: readonly (Piece | null)[], sq: number, by: Color): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (p && colorOf(p) === by && attacks(board, s, sq)) out.push(s);
  }
  return out;
}

export function kingSquare(board: readonly (Piece | null)[], c: Color): number {
  return board.indexOf(makePiece(c, 'k'));
}

export function inCheck(pos: Position, c: Color = pos.turn): boolean {
  const k = kingSquare(pos.board, c);
  return k >= 0 && isAttacked(pos.board, k, opposite(c));
}

const PROMOS: readonly PieceType[] = ['q', 'r', 'b', 'n'];

function pseudoMoves(pos: Position): Move[] {
  const { board, turn } = pos;
  const moves: Move[] = [];
  const add = (from: number, to: number, special: Move['special'] = null, promotion: PieceType | null = null) => {
    moves.push({
      from,
      to,
      piece: board[from]!,
      captured: special === 'ep' ? makePiece(opposite(turn), 'p') : board[to]!,
      promotion,
      special,
    });
  };
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p || colorOf(p) !== turn) continue;
    const t = typeOf(p);
    if (t === 'p') {
      const dir = turn === 'w' ? 1 : -1;
      const startRank = turn === 'w' ? 2 : 7;
      const lastRank = turn === 'w' ? 8 : 1;
      const one = step(sq, 0, dir);
      const pushOrPromote = (from: number, to: number, special: Move['special'] = null) => {
        if (rankOf(to) === lastRank) for (const pr of PROMOS) add(from, to, null, pr);
        else add(from, to, special);
      };
      if (one >= 0 && !board[one]) {
        pushOrPromote(sq, one);
        const two = step(sq, 0, 2 * dir);
        if (rankOf(sq) === startRank && two >= 0 && !board[two]) add(sq, two, 'double');
      }
      for (const df of [-1, 1]) {
        const to = step(sq, df, dir);
        if (to < 0) continue;
        const target = board[to];
        if (target && colorOf(target) !== turn) pushOrPromote(sq, to);
        else if (to === pos.ep && !target) add(sq, to, 'ep');
      }
    } else if (t === 'n' || t === 'k') {
      for (const [df, dr] of t === 'n' ? KNIGHT : KING) {
        const to = step(sq, df, dr);
        if (to < 0) continue;
        const target = board[to];
        if (!target || colorOf(target) !== turn) add(sq, to);
      }
    } else {
      const dirs = t === 'r' ? ROOK_DIRS : t === 'b' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
      for (const [df, dr] of dirs) {
        let to = step(sq, df, dr);
        while (to >= 0) {
          const target = board[to];
          if (target) {
            if (colorOf(target) !== turn) add(sq, to);
            break;
          }
          add(sq, to);
          to = step(to, df, dr);
        }
      }
    }
  }
  // Castling: rights, empty path, king not in, through or into check.
  const home = turn === 'w' ? 1 : 8;
  const kSq = squareAt(4, home);
  const enemy = opposite(turn);
  if (board[kSq] === makePiece(turn, 'k') && !isAttacked(board, kSq, enemy)) {
    const rook = makePiece(turn, 'r');
    const kingSide = turn === 'w' ? pos.castling.K : pos.castling.k;
    const queenSide = turn === 'w' ? pos.castling.Q : pos.castling.q;
    const f = squareAt(5, home);
    const g = squareAt(6, home);
    if (kingSide && board[squareAt(7, home)] === rook && !board[f] && !board[g]) {
      if (!isAttacked(board, f, enemy) && !isAttacked(board, g, enemy)) add(kSq, g, 'K');
    }
    const d = squareAt(3, home);
    const c = squareAt(2, home);
    const b = squareAt(1, home);
    if (queenSide && board[squareAt(0, home)] === rook && !board[d] && !board[c] && !board[b]) {
      if (!isAttacked(board, d, enemy) && !isAttacked(board, c, enemy)) add(kSq, c, 'Q');
    }
  }
  return moves;
}

/** Plays a move on a copy of the position, updating castling rights, en passant and clocks. */
export function makeMove(pos: Position, m: Move): Position {
  const board = pos.board.slice();
  const turn = pos.turn;
  board[m.from] = null;
  board[m.to] = m.promotion ? makePiece(turn, m.promotion) : m.piece;
  if (m.special === 'ep') board[step(m.to, 0, turn === 'w' ? -1 : 1)] = null;
  if (m.special === 'K' || m.special === 'Q') {
    const home = turn === 'w' ? 1 : 8;
    const [rf, rt] = m.special === 'K' ? [7, 5] : [0, 3];
    board[squareAt(rt, home)] = board[squareAt(rf, home)]!;
    board[squareAt(rf, home)] = null;
  }
  const castling = { ...pos.castling };
  const touch = (sq: number) => {
    if (sq === squareAt(4, 1)) castling.K = castling.Q = false;
    if (sq === squareAt(4, 8)) castling.k = castling.q = false;
    if (sq === squareAt(7, 1)) castling.K = false;
    if (sq === squareAt(0, 1)) castling.Q = false;
    if (sq === squareAt(7, 8)) castling.k = false;
    if (sq === squareAt(0, 8)) castling.q = false;
  };
  touch(m.from);
  touch(m.to);
  return {
    board,
    turn: opposite(turn),
    castling,
    ep: m.special === 'double' ? step(m.from, 0, turn === 'w' ? 1 : -1) : -1,
    halfmove: typeOf(m.piece) === 'p' || m.captured ? 0 : pos.halfmove + 1,
    fullmove: pos.fullmove + (turn === 'b' ? 1 : 0),
  };
}

export function legalMoves(pos: Position): Move[] {
  return pseudoMoves(pos).filter((m) => !inCheck(makeMove(pos, m), pos.turn));
}

export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(makeMove(pos, m), depth - 1);
  return n;
}

export type GameState = 'playing' | 'checkmate' | 'stalemate';

export function gameState(pos: Position): GameState {
  if (legalMoves(pos).length > 0) return 'playing';
  return inCheck(pos) ? 'checkmate' : 'stalemate';
}

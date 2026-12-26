/**
 * Board representation shared by the whole app.
 *
 * Squares are numbered in FEN reading order: 0 is a8, 7 is h8, 56 is a1 and
 * 63 is h1. So `file = sq % 8` (0 = a) and `rank = 8 - floor(sq / 8)` (1..8).
 */

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
/** FEN letters: upper case is White, lower case is Black. */
export type Piece = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Square = Piece | null;

export const PIECES: readonly Piece[] = ['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];

export interface Castling {
  K: boolean;
  Q: boolean;
  k: boolean;
  q: boolean;
}

export interface Position {
  board: Square[];
  turn: Color;
  castling: Castling;
  /** En passant target square (the square the capturing pawn moves to), or -1. */
  ep: number;
  halfmove: number;
  fullmove: number;
}

export const colorOf = (p: Piece): Color => (p === p.toUpperCase() ? 'w' : 'b');
export const typeOf = (p: Piece): PieceType => p.toLowerCase() as PieceType;
export const makePiece = (c: Color, t: PieceType): Piece => (c === 'w' ? t.toUpperCase() : t) as Piece;
export const fileOf = (sq: number): number => sq % 8;
/** Rank 1..8. */
export const rankOf = (sq: number): number => 8 - Math.floor(sq / 8);
export const squareAt = (file: number, rank: number): number => (8 - rank) * 8 + file;
export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function squareName(sq: number): string {
  return 'abcdefgh'[fileOf(sq)]! + String(rankOf(sq));
}

export function parseSquare(name: string): number {
  if (!/^[a-h][1-8]$/.test(name)) throw new Error(`Not a square: ${name}`);
  return squareAt(name.charCodeAt(0) - 97, Number(name[1]));
}

/** True for the dark squares (a1 is dark). */
export const isDark = (sq: number): boolean => (fileOf(sq) + rankOf(sq)) % 2 === 1;

export function emptyBoard(): Square[] {
  return new Array<Square>(64).fill(null);
}

export function clonePosition(p: Position): Position {
  return { ...p, board: p.board.slice(), castling: { ...p.castling } };
}

const isPiece = (ch: string): ch is Piece => (PIECES as readonly string[]).includes(ch);

/** Parses the piece-placement field of a FEN (also accepts `-` as the rank separator). */
export function parsePlacement(field: string): Square[] {
  const ranks = field.split(/[/-]/);
  if (ranks.length !== 8) throw new Error(`Expected 8 ranks, got ${ranks.length}`);
  const board: Square[] = [];
  for (const rank of ranks) {
    let count = 0;
    for (const ch of rank) {
      if (/[1-8]/.test(ch)) {
        for (let i = 0; i < Number(ch); i++) board.push(null);
        count += Number(ch);
      } else if (isPiece(ch)) {
        board.push(ch);
        count += 1;
      } else {
        throw new Error(`Unexpected character "${ch}" in FEN`);
      }
    }
    if (count !== 8) throw new Error(`A rank has ${count} squares instead of 8`);
  }
  return board;
}

export function placementToFen(board: readonly Square[]): string {
  let out = '';
  for (let r = 0; r < 8; r++) {
    let gap = 0;
    for (let f = 0; f < 8; f++) {
      const p = board[r * 8 + f] ?? null;
      if (p === null) gap++;
      else {
        if (gap) out += String(gap);
        gap = 0;
        out += p;
      }
    }
    if (gap) out += String(gap);
    if (r < 7) out += '/';
  }
  return out;
}

export function parseFen(fen: string): Position {
  const parts = fen.trim().split(/\s+/);
  const board = parsePlacement(parts[0] ?? '');
  const turn = parts[1] ?? 'w';
  if (turn !== 'w' && turn !== 'b') throw new Error(`Side to move must be w or b, got "${turn}"`);
  const c = parts[2] ?? '-';
  if (!/^(-|K?Q?k?q?)$/.test(c) || c === '') throw new Error(`Bad castling field "${c}"`);
  const epField = parts[3] ?? '-';
  const ep = epField === '-' ? -1 : parseSquare(epField);
  const halfmove = Number(parts[4] ?? 0);
  const fullmove = Number(parts[5] ?? 1);
  if (!Number.isInteger(halfmove) || halfmove < 0) throw new Error('Bad halfmove clock');
  if (!Number.isInteger(fullmove) || fullmove < 1) throw new Error('Bad move number');
  return {
    board,
    turn,
    castling: { K: c.includes('K'), Q: c.includes('Q'), k: c.includes('k'), q: c.includes('q') },
    ep,
    halfmove,
    fullmove,
  };
}

export function castlingToFen(c: Castling): string {
  const s = (c.K ? 'K' : '') + (c.Q ? 'Q' : '') + (c.k ? 'k' : '') + (c.q ? 'q' : '');
  return s || '-';
}

export function toFen(p: Position): string {
  return [
    placementToFen(p.board),
    p.turn,
    castlingToFen(p.castling),
    p.ep < 0 ? '-' : squareName(p.ep),
    String(p.halfmove),
    String(p.fullmove),
  ].join(' ');
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

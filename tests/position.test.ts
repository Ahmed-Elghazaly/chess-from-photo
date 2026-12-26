import { describe, expect, it } from 'vitest';
import {
  clonePosition,
  colorOf,
  emptyBoard,
  isDark,
  makePiece,
  parseFen,
  parsePlacement,
  parseSquare,
  placementToFen,
  squareAt,
  squareName,
  START_FEN,
  toFen,
  typeOf,
} from '../src/chess/position';

describe('squares', () => {
  it('numbers squares in FEN order', () => {
    expect(squareName(0)).toBe('a8');
    expect(squareName(7)).toBe('h8');
    expect(squareName(56)).toBe('a1');
    expect(squareName(63)).toBe('h1');
    expect(parseSquare('e4')).toBe(36);
    expect(squareAt(4, 4)).toBe(36);
    expect(() => parseSquare('i9')).toThrow();
  });

  it('knows a1 and h8 are dark, h1 and a8 light', () => {
    expect(isDark(parseSquare('a1'))).toBe(true);
    expect(isDark(parseSquare('h8'))).toBe(true);
    expect(isDark(parseSquare('h1'))).toBe(false);
    expect(isDark(parseSquare('a8'))).toBe(false);
    expect(isDark(parseSquare('d4'))).toBe(true);
    expect(isDark(parseSquare('e4'))).toBe(false);
  });

  it('splits pieces into colour and type', () => {
    expect(colorOf('Q')).toBe('w');
    expect(colorOf('n')).toBe('b');
    expect(typeOf('K')).toBe('k');
    expect(makePiece('b', 'r')).toBe('r');
    expect(makePiece('w', 'p')).toBe('P');
  });
});

describe('FEN', () => {
  it('round-trips the start position and others', () => {
    for (const fen of [
      START_FEN,
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '8/8/8/8/8/8/8/8 b - - 12 40',
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
    ]) {
      expect(toFen(parseFen(fen))).toBe(fen);
    }
  });

  it('reads the dataset file-name form with dashes and defaults missing fields', () => {
    const b = parsePlacement('rnbqkbnr-pppppppp-8-8-8-8-PPPPPPPP-RNBQKBNR');
    expect(placementToFen(b)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
    expect(toFen(parseFen('8/8/8/8/8/8/8/K6k'))).toBe('8/8/8/8/8/8/8/K6k w - - 0 1');
  });

  it('rejects malformed FENs with a reason', () => {
    expect(() => parseFen('8/8/8/8/8/8/8 w - - 0 1')).toThrow(/8 ranks/);
    expect(() => parseFen('9/8/8/8/8/8/8/8 w - - 0 1')).toThrow();
    expect(() => parseFen('7/8/8/8/8/8/8/8 w - - 0 1')).toThrow(/7 squares/);
    expect(() => parseFen('8/8/8/8/8/8/8/7x w - - 0 1')).toThrow(/Unexpected/);
    expect(() => parseFen('8/8/8/8/8/8/8/8 x - - 0 1')).toThrow(/Side to move/);
    expect(() => parseFen('8/8/8/8/8/8/8/8 w KX - 0 1')).toThrow(/castling/);
    expect(() => parseFen('8/8/8/8/8/8/8/8 w - - -1 1')).toThrow(/halfmove/);
    expect(() => parseFen('8/8/8/8/8/8/8/8 w - - 0 0')).toThrow(/move number/);
  });

  it('clones deeply', () => {
    const a = parseFen(START_FEN);
    const b = clonePosition(a);
    b.board[0] = null;
    b.castling.K = false;
    expect(a.board[0]).toBe('r');
    expect(a.castling.K).toBe(true);
    expect(emptyBoard().every((s) => s === null)).toBe(true);
  });
});

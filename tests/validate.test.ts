import { describe, expect, it } from 'vitest';
import { hasErrors, minimumPromotions, possibleCastling, possibleEnPassant, validate } from '../src/chess/validate';
import { parseFen, parsePlacement, parseSquare, START_FEN } from '../src/chess/position';

const codes = (fen: string) => validate(parseFen(fen)).map((i) => i.code);

describe('validate', () => {
  it('accepts real positions', () => {
    expect(validate(parseFen(START_FEN))).toEqual([]);
    expect(codes('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1')).toEqual([]);
    expect(codes('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toEqual([]);
  });

  it('needs exactly one king each', () => {
    const issues = validate(parseFen('4k3/8/8/8/8/8/8/K3K3 w - - 0 1'));
    expect(issues[0]).toMatchObject({ code: 'king-count', squares: [parseSquare('a1'), parseSquare('e1')] });
    expect(issues[0]!.message).toBe('White has 2 kings (a1, e1).');
    expect(codes('8/8/8/8/8/8/8/4K3 w - - 0 1')).toContain('king-count');
  });

  it('rejects pawns on the back ranks, touching kings and too many pawns or pieces', () => {
    expect(codes('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')).toContain('pawn-back-rank');
    expect(codes('8/8/8/8/8/8/3k4/4K3 w - - 0 1')).toContain('kings-touch');
    expect(codes('4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1')).toContain('too-many-pawns');
    expect(codes('QQQQkQQQ/QQQQQQQQ/QQ6/8/8/8/8/4K3 w - - 0 1')).toContain('too-many-pieces');
  });

  it('counts promoted pieces, including two bishops on one colour', () => {
    const board = parsePlacement('4k3/8/8/8/8/8/PPPPPPPP/2B1KB1B');
    expect(minimumPromotions(board, 'w')).toBe(1);
    expect(codes('4k3/8/8/8/8/8/PPPPPPPP/2B1KB1B w - - 0 1')).toContain('too-many-promotions');
    expect(codes('4k3/8/8/8/8/8/PPPPPPP1/2B1KB1B w - - 0 1')).not.toContain('too-many-promotions');
    expect(codes('4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1')).toContain('too-many-promotions');
  });

  it('catches the side not to move being in check, and triple check', () => {
    const issues = validate(parseFen('4k3/8/8/8/8/8/8/4KR2 w - - 0 1'));
    expect(issues).toEqual([]);
    const wrong = validate(parseFen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1'));
    expect(wrong).toEqual([]);
    const bad = validate(parseFen('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1'));
    expect(bad.map((i) => i.code)).toEqual(['wrong-side-in-check']);
    expect(bad[0]!.message).toContain("Black is in check, but it's White's turn");
    expect(codes('4k3/8/3N1N2/8/8/8/8/K3R3 b - - 0 1')).toContain('too-many-checkers');
  });

  it('checks castling rights and en passant against the board', () => {
    expect(codes('4k3/8/8/8/8/8/8/4K2R w KQ - 0 1')).toEqual(['castling']);
    expect(possibleCastling(parseFen(START_FEN).board)).toEqual({ K: true, Q: true, k: true, q: true });
    const ep = parseFen('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1');
    expect(possibleEnPassant(ep.board, 'w')).toEqual([parseSquare('d6')]);
    expect(possibleEnPassant(ep.board, 'b')).toEqual([]);
    expect(codes('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).toEqual([]);
    expect(codes('4k3/8/8/3pP3/8/8/8/4K3 w - c6 0 1')).toEqual(['en-passant']);
    expect(hasErrors(validate(parseFen('4k3/8/8/3pP3/8/8/8/4K3 w - c6 0 1')))).toBe(true);
    const bep = parseFen('4k3/8/8/8/3Pp3/8/8/4K3 b - - 0 1');
    expect(possibleEnPassant(bep.board, 'b')).toEqual([parseSquare('d3')]);
  });
});

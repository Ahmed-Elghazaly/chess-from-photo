import { describe, expect, it } from 'vitest';
import { attacks, attackersOf, gameState, inCheck, legalMoves, makeMove, perft } from '../src/chess/movegen';
import { parseFen, parseSquare, START_FEN, toFen } from '../src/chess/position';

// Node counts from the Chess Programming Wiki's "Perft Results" page.
const PERFT: [string, string, number[]][] = [
  ['start', START_FEN, [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['position 4 mirrored', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467]],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['position 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];

describe('perft', () => {
  for (const [name, fen, counts] of PERFT) {
    it(`matches the published node counts for ${name}`, () => {
      const pos = parseFen(fen);
      counts.forEach((n, i) => {
        expect(perft(pos, i + 1)).toBe(n);
      });
    });
  }
});

describe('move details', () => {
  it('updates castling rights, en passant and clocks', () => {
    let pos = parseFen(START_FEN);
    const e4 = legalMoves(pos).find((m) => m.from === parseSquare('e2') && m.to === parseSquare('e4'))!;
    pos = makeMove(pos, e4);
    expect(toFen(pos)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
    const nf6 = legalMoves(pos).find((m) => m.to === parseSquare('f6'))!;
    pos = makeMove(pos, nf6);
    expect(toFen(pos)).toBe('rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2');
  });

  it('castles and moves the rook, losing both rights', () => {
    const pos = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const oo = legalMoves(pos).find((m) => m.special === 'K')!;
    expect(toFen(makeMove(pos, oo))).toBe('r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
    const after = makeMove(
      pos,
      legalMoves(pos).find((m) => m.from === parseSquare('a1') && m.to === parseSquare('a8'))!,
    );
    expect(toFen(after)).toBe('R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1');
  });

  it('captures en passant', () => {
    const pos = parseFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    const ep = legalMoves(pos).find((m) => m.special === 'ep')!;
    expect(toFen(makeMove(pos, ep))).toBe('4k3/8/3P4/8/8/8/8/4K3 b - - 0 1');
  });

  it('recognises checkmate and stalemate', () => {
    expect(gameState(parseFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'))).toBe('checkmate');
    expect(gameState(parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toBe('stalemate');
    expect(gameState(parseFen(START_FEN))).toBe('playing');
    expect(inCheck(parseFen('4k3/8/8/8/8/8/8/4KR2 b - - 0 1'))).toBe(false);
    expect(inCheck(parseFen('4k3/8/8/8/8/8/8/4RK2 b - - 0 1'))).toBe(true);
  });

  it('finds the attackers of a square, respecting blockers', () => {
    const pos = parseFen('4k3/8/8/8/1b6/2N5/4P3/R3K2R w - - 0 1');
    const e1 = parseSquare('e1');
    expect(attackersOf(pos.board, e1, 'b')).toEqual([]);
    const open = parseFen('4k3/8/8/8/1b6/8/8/R3K2R w - - 0 1');
    expect(attackersOf(open.board, e1, 'b')).toEqual([parseSquare('b4')]);
    expect(attacks(pos.board, parseSquare('c3'), parseSquare('e4'))).toBe(true);
    expect(attacks(pos.board, parseSquare('e2'), parseSquare('d3'))).toBe(true);
    expect(attacks(pos.board, parseSquare('a1'), parseSquare('a8'))).toBe(true);
    expect(attacks(pos.board, parseSquare('a1'), parseSquare('e1'))).toBe(true);
    expect(attacks(pos.board, parseSquare('a1'), parseSquare('h1'))).toBe(false);
    expect(attacks(pos.board, parseSquare('e1'), parseSquare('e1'))).toBe(false);
  });
});

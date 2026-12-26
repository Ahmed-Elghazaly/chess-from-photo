import { describe, expect, it } from 'vitest';
import { legalMoves } from '../src/chess/movegen';
import { formatLine, fromUci, lineToSan, toSan, toUci } from '../src/chess/notation';
import { parseFen, START_FEN } from '../src/chess/position';

const san = (fen: string, uci: string) => {
  const pos = parseFen(fen);
  const m = fromUci(pos, uci);
  if (!m) throw new Error(`illegal ${uci}`);
  return toSan(pos, m);
};

describe('SAN', () => {
  it('writes ordinary moves, captures and pawn captures', () => {
    expect(san(START_FEN, 'g1f3')).toBe('Nf3');
    expect(san(START_FEN, 'e2e4')).toBe('e4');
    expect(san('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4d5')).toBe('exd5');
    expect(san('4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1', 'c3d5')).toBe('Nxd5');
  });

  it('disambiguates by file, rank or both', () => {
    expect(san('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1', 'a1d1')).toBe('Rad1');
    expect(san('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a1a3')).toBe('R1a3');
    expect(san('4k3/8/8/8/Q1Q5/8/Q7/4K3 w - - 0 1', 'a4b3')).toBe('Qa4b3');
  });

  it('writes castling, promotion, en passant, check and mate', () => {
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1')).toBe('O-O');
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8c8')).toBe('O-O-O');
    expect(san('8/4P2k/8/8/8/8/8/4K3 w - - 0 1', 'e7e8q')).toBe('e8=Q');
    expect(san('8/4P3/8/8/8/8/8/k3K3 w - - 0 1', 'e7e8r')).toBe('e8=R');
    expect(san('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6')).toBe('exd6');
    expect(san('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'a1a8')).toBe('Ra8+');
    expect(san('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toBe('Ra8#');
  });

  it('rejects illegal or malformed UCI', () => {
    expect(fromUci(parseFen(START_FEN), 'e2e5')).toBeNull();
    expect(fromUci(parseFen(START_FEN), 'zz')).toBeNull();
    const m = legalMoves(parseFen(START_FEN))[0]!;
    expect(fromUci(parseFen(START_FEN), toUci(m))).toEqual(m);
  });

  it('turns a principal variation into numbered SAN, stopping at an illegal move', () => {
    const pos = parseFen(START_FEN);
    const { san: line } = lineToSan(pos, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'a1a8']);
    expect(line).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(formatLine(pos, line)).toBe('1. e4 e5 2. Nf3 Nc6');
    const black = parseFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(formatLine(black, ['e5', 'Nf3', 'Nc6'])).toBe('1... e5 2. Nf3 Nc6');
    expect(formatLine(black, ['e5', 'Nf3'], false)).toBe('…e5 Nf3');
    expect(formatLine(pos, ['e4', 'e5'], false)).toBe('e4 e5');
  });
});

import { describe, expect, it } from 'vitest';
import { formatScore, parseBestMove, parseInfo, whiteBarShare, whiteScore } from '../src/engine/uci';

describe('UCI parsing', () => {
  it('reads Stockfish info lines', () => {
    const l = parseInfo(
      'info depth 12 seldepth 19 multipv 2 score cp -22 nodes 117147 nps 418382 hashfull 33 time 280 pv d2d4 e5d4 f3d4',
    )!;
    expect(l).toEqual({
      depth: 12,
      seldepth: 19,
      multipv: 2,
      score: { kind: 'cp', value: -22 },
      nodes: 117147,
      nps: 418382,
      timeMs: 280,
      pv: ['d2d4', 'e5d4', 'f3d4'],
    });
    expect(parseInfo('info depth 30 score mate 3 lowerbound pv a1a8')?.score).toEqual({
      kind: 'mate',
      value: 3,
      bound: 'lower',
    });
    expect(parseInfo('info string NNUE evaluation using nn.nnue')).toBeNull();
    expect(parseInfo('info depth 3 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfo('bestmove e2e4')).toBeNull();
    expect(parseInfo('info depth 3 score xx 3 pv e2e4')).toBeNull();
  });

  it('reads bestmove lines', () => {
    expect(parseBestMove('bestmove d2d4 ponder e5d4')).toEqual({ best: 'd2d4', ponder: 'e5d4' });
    expect(parseBestMove('bestmove e7e8q')).toEqual({ best: 'e7e8q' });
    expect(parseBestMove('bestmove (none)')).toEqual({ best: null });
    expect(parseBestMove('info depth 1')).toBeNull();
  });

  it('turns scores to White’s view and formats them', () => {
    expect(whiteScore({ kind: 'cp', value: 50 }, 'b')).toEqual({ kind: 'cp', value: -50 });
    expect(whiteScore({ kind: 'cp', value: 50, bound: 'lower' }, 'b')).toEqual({
      kind: 'cp',
      value: -50,
      bound: 'upper',
    });
    expect(whiteScore({ kind: 'mate', value: 2 }, 'w')).toEqual({ kind: 'mate', value: 2 });
    expect(formatScore({ kind: 'cp', value: 34 })).toBe('+0.34');
    expect(formatScore({ kind: 'cp', value: -120 })).toBe('−1.20');
    expect(formatScore({ kind: 'cp', value: 0 })).toBe('0.00');
    expect(formatScore({ kind: 'mate', value: -2 })).toBe('#-2');
  });

  it('fills the evaluation bar on a logistic curve', () => {
    expect(whiteBarShare({ kind: 'cp', value: 0 })).toBe(0.5);
    expect(whiteBarShare({ kind: 'cp', value: 300 })).toBeGreaterThan(0.75);
    expect(whiteBarShare({ kind: 'cp', value: -300 })).toBeCloseTo(1 - whiteBarShare({ kind: 'cp', value: 300 }), 10);
    expect(whiteBarShare({ kind: 'mate', value: 1 })).toBe(1);
    expect(whiteBarShare({ kind: 'mate', value: -1 })).toBe(0);
    expect(whiteBarShare({ kind: 'mate', value: 0 })).toBe(0.5);
  });
});

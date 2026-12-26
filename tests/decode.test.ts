import { describe, expect, it } from 'vitest';
import { argmaxBoard, CLASSES, decodeLegal } from '../src/chess/decode';
import { parsePlacement, parseSquare, placementToFen } from '../src/chess/position';

/** Probabilities that put `sure` on the given label and spread the rest; `alts` gives second choices. */
function probsFor(placement: string, tweaks: Record<string, Record<string, number>> = {}): Float32Array {
  const board = parsePlacement(placement);
  const p = new Float32Array(64 * 13);
  for (let sq = 0; sq < 64; sq++) {
    const c = CLASSES.indexOf(board[sq] ?? '.');
    for (let k = 0; k < 13; k++) p[sq * 13 + k] = 0.002;
    p[sq * 13 + c] = 0.976;
  }
  for (const [name, dist] of Object.entries(tweaks)) {
    const sq = parseSquare(name);
    for (let k = 0; k < 13; k++) p[sq * 13 + k] = 0;
    for (const [label, v] of Object.entries(dist)) p[sq * 13 + CLASSES.indexOf(label)] = v;
  }
  return p;
}

describe('decodeLegal', () => {
  it('keeps a reading that already obeys the rules', () => {
    const d = decodeLegal(probsFor('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'));
    expect(placementToFen(d.board)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
    expect(d.changed).toEqual([]);
    expect(d.confidence[0]).toBeCloseTo(0.976, 5);
  });

  it('keeps one white king when two squares look like one', () => {
    // e1 is a king for sure; d1 looks 55% king, 40% queen.
    const p = probsFor('4k3/8/8/8/8/8/8/3QK3', { d1: { K: 0.55, Q: 0.4, '.': 0.05 } });
    expect(placementToFen(argmaxBoard(p))).toBe('4k3/8/8/8/8/8/8/3KK3');
    const d = decodeLegal(p);
    expect(placementToFen(d.board)).toBe('4k3/8/8/8/8/8/8/3QK3');
    expect(d.changed).toEqual([parseSquare('d1')]);
  });

  it('finds a missing king where it is most likely', () => {
    // No square looks like a black king; g8 is the most king-like queen.
    const p = probsFor('6q1/8/8/8/8/8/8/4K3', { g8: { q: 0.6, k: 0.35, '.': 0.05 } });
    expect(placementToFen(decodeLegal(p).board)).toBe('6k1/8/8/8/8/8/8/4K3');
  });

  it('never puts a pawn on the first or last rank', () => {
    const p = probsFor('4k3/8/8/8/8/8/8/4K2P', { h1: { P: 0.7, B: 0.25, '.': 0.05 } });
    expect(placementToFen(decodeLegal(p).board)).toBe('4k3/8/8/8/8/8/8/4K2B');
  });

  it('caps pawns at eight per side, demoting the least sure', () => {
    const p = probsFor('4k3/8/8/8/8/P7/PPPPPPPP/4K3', { a3: { P: 0.5, '.': 0.45, B: 0.05 } });
    expect(placementToFen(decodeLegal(p).board)).toBe('4k3/8/8/8/8/8/PPPPPPPP/4K3');
  });

  it('removes impossible promotions', () => {
    // Eight pawns and two queens: one "queen" must be something else.
    const p = probsFor('4k3/8/8/8/8/8/PPPPPPPP/QQ2K3', { b1: { Q: 0.6, K: 0.1, N: 0.3 } });
    expect(placementToFen(decodeLegal(p).board)).toBe('4k3/8/8/8/8/8/PPPPPPPP/QN2K3');
  });
});

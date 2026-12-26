import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine/Engine';
import { nodePort } from './stockfishPort';

describe('Engine (real Stockfish)', () => {
  const engine = new Engine(nodePort());

  it('finds mate in one', async () => {
    const r = await engine.analyse('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', { lines: 1, depth: 6 });
    expect(r.best).toBe('a1a8');
    expect(r.lines[0]!.score).toEqual({ kind: 'mate', value: 1 });
  });

  it('reports several lines, best first, and streams progress', async () => {
    const seen: number[] = [];
    const r = await engine.analyse('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', {
      lines: 3,
      depth: 10,
      onInfo: (ls) => seen.push(ls[0]!.depth),
    });
    expect(r.lines).toHaveLength(3);
    expect(r.lines.map((l) => l.multipv)).toEqual([1, 2, 3]);
    expect(r.best).toBe(r.lines[0]!.pv[0]);
    expect(seen.length).toBeGreaterThan(3);
    expect(Math.max(...seen)).toBe(10);
  });

  it('queues analyses and handles a position with one legal move', async () => {
    const [a, b] = await Promise.all([
      engine.analyse('7k/8/5K2/8/8/8/8/6R1 b - - 0 1', { lines: 1, depth: 4 }),
      engine.analyse('7k/8/8/8/8/8/8/K5R1 w - - 0 1', { lines: 1, depth: 4 }),
    ]);
    expect(a.best).toBe('h8h7');
    expect(b.best).not.toBeNull();
  });
});

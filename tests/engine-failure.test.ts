import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine/Engine';
import { nodePort } from './stockfishPort';

// Stockfish's WebAssembly build calls exit(1) after refusing a position; in a
// browser that ends the worker, in Node emscripten throws ExitStatus. Swallow
// that one, so the test sees what the app sees: a rejected analysis.
process.on('uncaughtException', (e: unknown) => {
  if ((e as { name?: string }).name !== 'ExitStatus') throw e;
});

describe('Engine failure', () => {
  it('rejects instead of hanging when Stockfish refuses an illegal position', async () => {
    const engine = new Engine(nodePort());
    // White to move while Black is in check: validate() blocks this in the app.
    await expect(engine.analyse('7k/8/8/8/8/8/8/K6R w - - 0 1', { lines: 1, depth: 4 })).rejects.toThrow(
      /Unsupported position/,
    );
    expect(engine.broken).toBe(true);
  });
});

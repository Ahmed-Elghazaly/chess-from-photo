import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, workerPort, type UciPort } from '../src/engine/Engine';

/** A scripted engine: answers uci/isready and a fixed search. */
function fakePort(opts: { silent?: boolean } = {}): UciPort & { sent: string[]; terminated: boolean } {
  const port: UciPort & { sent: string[]; terminated: boolean } = {
    sent: [],
    onLine: null,
    terminated: false,
    terminate() {
      port.terminated = true;
    },
    postMessage(cmd) {
      port.sent.push(cmd);
      if (opts.silent) return;
      const say = (l: string) => setTimeout(() => port.onLine?.(l), 0);
      if (cmd === 'uci') say('uciok');
      if (cmd === 'isready') say('readyok');
      if (cmd.startsWith('go')) {
        say('info depth 1 multipv 1 score cp 10 pv e2e4');
        say('info depth 1 multipv 1 score cp 15 lowerbound pv e2e4');
        say('bestmove e2e4');
      }
      if (cmd === 'stop') say('bestmove e2e4');
    },
  };
  return port;
}

describe('Engine protocol handling', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends the UCI handshake once, sets MultiPV, and ignores bound scores', async () => {
    const port = fakePort();
    const e = new Engine(port);
    const seen: number[] = [];
    const r = await e.analyse('8/8/8/8/8/8/8/K6k w - - 0 1', {
      lines: 9,
      movetimeMs: 50,
      onInfo: (l) => seen.push(l.length),
    });
    await e.analyse('8/8/8/8/8/8/8/K6k w - - 0 1', { lines: 1, depth: 3 });
    expect(port.sent.filter((c) => c === 'uci')).toHaveLength(1);
    expect(port.sent).toContain('setoption name MultiPV value 5');
    expect(port.sent).toContain('go movetime 50');
    expect(port.sent).toContain('go depth 3');
    expect(r).toEqual({ best: 'e2e4', lines: [expect.objectContaining({ score: { kind: 'cp', value: 10 } })] });
    expect(seen).toEqual([]); // 9 lines asked, 1 reported: no complete set to stream
    expect(e.log.at(-1)).toBe('bestmove e2e4');
    e.stop();
    expect(port.sent.at(-1)).toBe('stop');
    e.dispose();
    expect(port.terminated).toBe(true);
  });

  it('times out when the engine never answers', async () => {
    vi.useFakeTimers();
    const e = new Engine(fakePort({ silent: true }));
    const p = e.init(1000);
    vi.advanceTimersByTime(1001);
    await expect(p).rejects.toThrow(/did not answer in time/);
  });

  it('wraps a Web Worker, splitting multi-line messages and reporting errors', () => {
    const posted: unknown[] = [];
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: ((e: { message: string }) => void) | null = null;
      constructor(public url: string) {}
      postMessage(m: unknown) {
        posted.push(m);
      }
      terminated = false;
      terminate() {
        this.terminated = true;
      }
    }
    const made: FakeWorker[] = [];
    vi.stubGlobal(
      'Worker',
      class extends FakeWorker {
        constructor(url: string) {
          super(url);
          made.push(this);
        }
      },
    );
    const port = workerPort('engine.js');
    const lines: string[] = [];
    port.onLine = (l) => lines.push(l);
    port.postMessage('uci');
    expect(posted).toEqual(['uci']);
    const worker = made[0]!;
    worker.onmessage!({ data: 'id name Stockfish\nuciok\n' });
    worker.onmessage!({ data: 42 });
    worker.onerror!({ message: 'boom' });
    expect(lines).toEqual(['id name Stockfish', 'uciok', '42', 'error boom']);
    port.terminate();
    expect(worker.terminated).toBe(true);
  });

  it('refuses to send anything once the engine has crashed', async () => {
    const port = fakePort();
    const e = new Engine(port);
    await e.init();
    port.onLine?.('error out of memory');
    expect(e.broken).toBe(true);
    await expect(e.analyse('8/8/8/8/8/8/8/K6k w - - 0 1', { lines: 1, depth: 1 })).rejects.toThrow(/out of memory/);
  });
});

/**
 * Stockfish in a Web Worker, spoken to over UCI.
 *
 * The engine (Stockfish 19, the "lite single-threaded" WebAssembly build from
 * the `stockfish` npm package, GPL-3.0) is a separate program: this module
 * only sends it text commands and reads its text replies. The single-threaded
 * build needs no SharedArrayBuffer, so it runs on any static host, including
 * framed previews.
 */
import { parseBestMove, parseInfo, type InfoLine } from './uci';

/** Anything that talks UCI by message passing: a Worker in the browser, a wrapper in tests. */
export interface UciPort {
  postMessage(cmd: string): void;
  onLine: ((line: string) => void) | null;
  terminate(): void;
}

export function workerPort(url: string): UciPort {
  const w = new Worker(url);
  const port: UciPort = {
    onLine: null,
    postMessage: (cmd) => {
      w.postMessage(cmd);
    },
    terminate: () => {
      w.terminate();
    },
  };
  w.onmessage = (e: MessageEvent<unknown>) => {
    const text = typeof e.data === 'string' ? e.data : String(e.data);
    for (const line of text.split('\n')) if (line) port.onLine?.(line);
  };
  w.onerror = (e) => {
    port.onLine?.(`error ${e.message}`);
  };
  return port;
}

export interface AnalysisOptions {
  /** Principal variations to report (1..5). */
  lines: number;
  /** Stop after this many milliseconds ... */
  movetimeMs?: number;
  /** ... or at this depth. */
  depth?: number;
  onInfo?: (lines: InfoLine[]) => void;
}

export interface AnalysisResult {
  best: string | null;
  lines: InfoLine[];
}

interface Waiter {
  /** Sees each line; returns true when done. */
  test: (line: string) => boolean;
  fail?: (e: Error) => void;
}

export class Engine {
  private queue: Waiter[] = [];
  private ready: Promise<void> | null = null;
  private busy: Promise<unknown> = Promise.resolve();
  private failed: Error | null = null;
  readonly log: string[] = [];

  constructor(private readonly port: UciPort) {
    port.onLine = (line) => {
      this.log.push(line);
      if (this.log.length > 200) this.log.shift();
      if (line.startsWith('error ') || line.includes('CRITICAL ERROR')) {
        // Stockfish refuses (and the WebAssembly build then exits) on positions it can't handle.
        // validate() should have caught them first; this is the backstop.
        this.failed = new Error(`The chess engine stopped: ${line.replace(/^error |^info string /, '')}`);
        const waiting = this.queue;
        this.queue = [];
        for (const w of waiting) w.fail?.(this.failed);
        return;
      }
      // Each waiter sees each line until it returns true (done).
      this.queue = this.queue.filter((w) => !w.test(line));
    };
  }

  private send(cmd: string): void {
    if (this.failed) throw this.failed;
    this.port.postMessage(cmd);
  }

  /** True once the engine has crashed; make a new Engine to continue. */
  get broken(): boolean {
    return this.failed !== null;
  }

  private waitFor(pred: (line: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.queue = this.queue.filter((w) => w !== waiter);
        reject(this.failed ?? new Error('The chess engine did not answer in time'));
      }, timeoutMs);
      const waiter: Waiter = {
        test: (line) => {
          if (!pred(line)) return false;
          clearTimeout(timer);
          resolve(line);
          return true;
        },
        fail: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      this.queue.push(waiter);
    });
  }

  /** Starts the engine; resolves once it has said `uciok` and `readyok`. */
  init(timeoutMs = 30_000): Promise<void> {
    this.ready ??= (async () => {
      const ok = this.waitFor((l) => l === 'uciok', timeoutMs);
      this.send('uci');
      await ok;
      await this.isReady(timeoutMs);
    })();
    return this.ready;
  }

  private async isReady(timeoutMs = 10_000): Promise<void> {
    const ok = this.waitFor((l) => l === 'readyok', timeoutMs);
    this.send('isready');
    await ok;
  }

  /** Analyses one position. Calls queue: a new analysis waits for the previous one to finish. */
  analyse(fen: string, opts: AnalysisOptions): Promise<AnalysisResult> {
    const run = async (): Promise<AnalysisResult> => {
      await this.init();
      this.send('ucinewgame');
      this.send(`setoption name MultiPV value ${Math.max(1, Math.min(5, opts.lines))}`);
      await this.isReady();
      const lines: InfoLine[] = [];
      const collector: Waiter = {
        test: (line) => {
          const info = parseInfo(line);
          if (info && !info.score.bound) {
            lines[info.multipv - 1] = info;
            // Report once the last line of a set for this depth is in.
            if (info.multipv === opts.lines) opts.onInfo?.(lines.filter(Boolean).slice());
          }
          return false;
        },
      };
      this.queue.push(collector);
      const done = this.waitFor((l) => l.startsWith('bestmove'), (opts.movetimeMs ?? 60_000) + 30_000);
      this.send(`position fen ${fen}`);
      this.send(opts.depth ? `go depth ${opts.depth}` : `go movetime ${opts.movetimeMs ?? 2000}`);
      const bestLine = await done;
      this.queue = this.queue.filter((w) => w !== collector);
      const best = parseBestMove(bestLine)?.best ?? null;
      return { best, lines: lines.filter(Boolean) };
    };
    const p = this.busy.then(run, run);
    this.busy = p.catch(() => undefined);
    return p;
  }

  /** Asks the engine to stop the current search early; the pending analyse() resolves with what it has. */
  stop(): void {
    this.send('stop');
  }

  dispose(): void {
    this.port.terminate();
  }
}

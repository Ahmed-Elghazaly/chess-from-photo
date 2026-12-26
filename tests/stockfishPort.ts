import { createRequire } from 'node:module';
import type { UciPort } from '../src/engine/Engine';

/** The real Stockfish 19 lite build from the npm package, run in Node behind the same UCI port the browser uses. */
export function nodePort(): UciPort {
  const require = createRequire(import.meta.url);
  const port: UciPort = { onLine: null, postMessage: () => undefined, terminate: () => undefined };
  const sf = (
    require('stockfish') as (
      flavour: string,
      cb: (l: string) => void,
    ) => {
      processCommand(c: string): void;
      terminate?: () => void;
    }
  )('lite-single', (line) => port.onLine?.(line));
  port.postMessage = (c) => {
    // The engine answers synchronously in Node; defer like a worker would.
    setTimeout(() => {
      sf.processCommand(c);
    }, 0);
  };
  port.terminate = () => sf.terminate?.();
  return port;
}

/** Parsing the Universal Chess Interface (UCI) lines Stockfish prints. */

export interface Score {
  /** Centipawns, or moves to mate, from the side to move's point of view. */
  kind: 'cp' | 'mate';
  value: number;
  /** The engine reports a bound while it is still searching: the true score is at least / at most this. */
  bound?: 'lower' | 'upper';
}

export interface InfoLine {
  depth: number;
  seldepth?: number;
  multipv: number;
  score: Score;
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pv: string[];
}

/** Parses an `info ... pv ...` line; returns null for any other line (including info lines without a score or pv). */
export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null;
  const t = line.trim().split(/\s+/);
  const out: Partial<InfoLine> & { multipv: number } = { multipv: 1 };
  for (let i = 1; i < t.length; i++) {
    const w = t[i]!;
    const next = () => Number(t[++i]);
    switch (w) {
      case 'depth':
        out.depth = next();
        break;
      case 'seldepth':
        out.seldepth = next();
        break;
      case 'multipv':
        out.multipv = next();
        break;
      case 'nodes':
        out.nodes = next();
        break;
      case 'nps':
        out.nps = next();
        break;
      case 'time':
        out.timeMs = next();
        break;
      case 'score': {
        const kind = t[++i];
        const value = next();
        if ((kind !== 'cp' && kind !== 'mate') || !Number.isFinite(value)) return null;
        out.score = { kind, value };
        const b = t[i + 1];
        if (b === 'lowerbound' || b === 'upperbound') {
          out.score.bound = b === 'lowerbound' ? 'lower' : 'upper';
          i++;
        }
        break;
      }
      case 'pv':
        out.pv = t.slice(i + 1);
        i = t.length;
        break;
      case 'string':
        return null;
      default:
        break;
    }
  }
  if (out.depth === undefined || !out.score || !out.pv?.length) return null;
  return out as InfoLine;
}

export function parseBestMove(line: string): { best: string | null; ponder?: string } | null {
  const m = /^bestmove\s+(\S+)(?:\s+ponder\s+(\S+))?/.exec(line.trim());
  if (!m) return null;
  return { best: m[1] === '(none)' ? null : m[1]!, ...(m[2] ? { ponder: m[2] } : {}) };
}

/** The score from White's point of view (the engine reports it for the side to move). */
export function whiteScore(s: Score, turn: 'w' | 'b'): Score {
  if (turn === 'w') return s;
  const flipped: Score = { kind: s.kind, value: -s.value };
  if (s.bound) flipped.bound = s.bound === 'lower' ? 'upper' : 'lower';
  return flipped;
}

/** "+0.34", "-1.20", "#3" (White mates in 3), "#-2" (Black mates in 2). */
export function formatScore(s: Score): string {
  if (s.kind === 'mate') return `#${s.value}`;
  const v = s.value / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
}

/**
 * Share of the evaluation bar for White, 0..1. A logistic curve with
 * Lichess's published win-probability constant: 0.5 + 0.5·(2/(1+e^(−0.00368208·cp)) − 1).
 */
export function whiteBarShare(s: Score): number {
  if (s.kind === 'mate') return s.value > 0 ? 1 : s.value < 0 ? 0 : 0.5;
  const w = 2 / (1 + Math.exp(-0.00368208 * s.value)) - 1;
  return 0.5 + 0.5 * w;
}

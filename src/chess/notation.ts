/** Standard algebraic notation (SAN) and UCI conversions for moves. */
import { type Move, legalMoves, makeMove, gameState, inCheck } from './movegen';
import { type Position, fileOf, rankOf, squareName, parseSquare, typeOf } from './position';

export function toUci(m: Move): string {
  return squareName(m.from) + squareName(m.to) + (m.promotion ?? '');
}

/** Finds the legal move a UCI string such as `e2e4` or `e7e8q` names, or null if there is none. */
export function fromUci(pos: Position, uci: string): Move | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  const from = parseSquare(uci.slice(0, 2));
  const to = parseSquare(uci.slice(2, 4));
  const promo = uci[4] ?? null;
  return legalMoves(pos).find((m) => m.from === from && m.to === to && (m.promotion ?? null) === promo) ?? null;
}

export function toSan(pos: Position, m: Move): string {
  let san: string;
  if (m.special === 'K') san = 'O-O';
  else if (m.special === 'Q') san = 'O-O-O';
  else {
    const t = typeOf(m.piece);
    const capture = m.captured !== null;
    if (t === 'p') {
      san = (capture ? 'abcdefgh'[fileOf(m.from)]! + 'x' : '') + squareName(m.to);
      if (m.promotion) san += '=' + m.promotion.toUpperCase();
    } else {
      const rivals = legalMoves(pos).filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some((o) => fileOf(o.from) === fileOf(m.from));
        const sameRank = rivals.some((o) => rankOf(o.from) === rankOf(m.from));
        if (!sameFile) dis = 'abcdefgh'[fileOf(m.from)]!;
        else if (!sameRank) dis = String(rankOf(m.from));
        else dis = squareName(m.from);
      }
      san = t.toUpperCase() + dis + (capture ? 'x' : '') + squareName(m.to);
    }
  }
  const after = makeMove(pos, m);
  if (gameState(after) === 'checkmate') san += '#';
  else if (inCheck(after)) san += '+';
  return san;
}

/**
 * Converts a line of UCI moves (an engine's principal variation) to SAN,
 * stopping at the first move that is not legal.
 */
export function lineToSan(pos: Position, uciMoves: readonly string[]): { san: string[]; end: Position } {
  const san: string[] = [];
  let cur = pos;
  for (const u of uciMoves) {
    const m = fromUci(cur, u);
    if (!m) break;
    san.push(toSan(cur, m));
    cur = makeMove(cur, m);
  }
  return { san, end: cur };
}

/**
 * Formats a SAN line. With numbers: "12. Nf3 Nc6 13. Bb5" or "12... Nc6 13. Bb5".
 * Without (a photo can't tell the move number): "Nf3 Nc6 Bb5", or "…Nc6 Bb5"
 * when Black starts.
 */
export function formatLine(pos: Position, san: readonly string[], numbers = true): string {
  if (!numbers) return (pos.turn === 'b' && san.length ? '…' : '') + san.join(' ');
  const parts: string[] = [];
  let n = pos.fullmove;
  let white = pos.turn === 'w';
  san.forEach((s, i) => {
    if (white) parts.push(`${n}. ${s}`);
    else parts.push(i === 0 ? `${n}... ${s}` : s);
    if (!white) n++;
    white = !white;
  });
  return parts.join(' ');
}

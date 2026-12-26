/**
 * An original, simple Staunton-style piece set drawn as SVG on a 100 x 100
 * grid. Each piece is a base, a body and a head built from plain shapes, so
 * it stays crisp at any size and needs no font or image files.
 */
import type { Piece, PieceType } from '../chess/position';

const BASE = '<path d="M22 86h56a4 4 0 0 1 4 4v2H18v-2a4 4 0 0 1 4-4z"/><path d="M28 78h44l4 8H24z"/>';

const SHAPES: Record<PieceType, string> = {
  p: `${BASE}<path d="M38 78c2-12 4-20 6-26h12c2 6 4 14 6 26z"/><path d="M36 52h28a3 3 0 0 0 0-6H36a3 3 0 0 0 0 6z"/><circle cx="50" cy="35" r="12"/>`,
  r: `${BASE}<path d="M33 78l3-34h28l3 34z"/><path d="M30 44h40v-6H30z"/><path d="M28 38V20h9v7h7v-7h12v7h7v-7h9v18z"/>`,
  n: `${BASE}<path d="M30 78c0-14 6-22 14-28-6 1-10 4-14 6-4 2-8 0-9-4-1-3 2-6 6-10 6-6 10-12 13-18l3-7 4 6c12 1 21 8 25 20 3 10 2 24-1 35z"/><circle class="detail" cx="44" cy="30" r="2.6"/><path class="detail-line" d="M30 46c3-1 6-3 8-5"/>`,
  b: `${BASE}<path d="M37 78c1-10 3-17 6-22h14c3 5 5 12 6 22z"/><path d="M35 56h30a3 3 0 0 0 0-6H35a3 3 0 0 0 0 6z"/><path d="M50 18c-10 8-15 16-15 23 0 5 4 9 15 9s15-4 15-9c0-7-5-15-15-23z"/><circle cx="50" cy="15" r="4.5"/><path class="detail-line" d="M52 28l-7 9"/>`,
  q: `${BASE}<path d="M35 78l3-22h24l3 22z"/><path d="M33 56h34a3 3 0 0 0 0-6H33a3 3 0 0 0 0 6z"/><path d="M32 50l-6-26 12 14 4-20 8 18 8-18 4 20 12-14-6 26z"/><circle cx="26" cy="22" r="4"/><circle cx="42" cy="16" r="4"/><circle cx="58" cy="16" r="4"/><circle cx="74" cy="22" r="4"/>`,
  k: `${BASE}<path d="M35 78l3-22h24l3 22z"/><path d="M33 56h34a3 3 0 0 0 0-6H33a3 3 0 0 0 0 6z"/><path d="M30 50c-4-8-4-16 4-18 6-2 12 2 16 8 4-6 10-10 16-8 8 2 8 10 4 18z"/><path d="M46 8h8v6h6v8h-6v10h-8V22h-6v-8h6z"/>`,
};

export function pieceSvg(p: Piece, title?: string): string {
  const white = p === p.toUpperCase();
  const t = p.toLowerCase() as PieceType;
  return `<svg class="piece ${white ? 'piece-w' : 'piece-b'}" viewBox="0 0 100 100" role="img" aria-label="${title ?? pieceName(p)}">${SHAPES[t]}</svg>`;
}

const NAMES: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export function pieceName(p: Piece): string {
  return `${p === p.toUpperCase() ? 'white' : 'black'} ${NAMES[p.toLowerCase() as PieceType]}`;
}

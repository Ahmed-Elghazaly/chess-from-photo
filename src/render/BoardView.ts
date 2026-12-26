/** The digital board: the position as read, marks for uncertain/changed/edited squares, and the best-move arrow. */
import { fileOf, isDark, rankOf, squareName, type Square } from '../chess/position';
import { pieceName, pieceSvg } from './pieces';

export interface BoardState {
  board: readonly Square[];
  confidence: Float32Array | null;
  changed: ReadonlySet<number>;
  edited: ReadonlySet<number>;
  issues: ReadonlySet<number>;
  arrow: [number, number] | null;
}

export const UNSURE_BELOW = 0.9;

export class BoardView {
  private readonly squares: HTMLButtonElement[] = [];
  private readonly arrowSvg: SVGSVGElement;
  onSquareClick: ((sq: number) => void) | null = null;

  constructor(root: HTMLElement) {
    root.textContent = '';
    for (let sq = 0; sq < 64; sq++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sq${isDark(sq) ? ' dark' : ''}`;
      b.dataset.sq = squareName(sq);
      b.setAttribute('role', 'gridcell');
      b.addEventListener('click', () => this.onSquareClick?.(sq));
      root.append(b);
      this.squares.push(b);
    }
    this.arrowSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.arrowSvg.setAttribute('viewBox', '0 0 8 8');
    this.arrowSvg.setAttribute('class', 'board-arrows');
    this.arrowSvg.setAttribute('aria-hidden', 'true');
    root.append(this.arrowSvg);
  }

  render(s: BoardState): void {
    for (let sq = 0; sq < 64; sq++) {
      const el = this.squares[sq]!;
      const p = s.board[sq] ?? null;
      const conf = s.confidence?.[sq] ?? 1;
      const mark = s.edited.has(sq) ? 'edited' : s.changed.has(sq) ? 'fixed' : conf < UNSURE_BELOW ? 'unsure' : '';
      let html = p ? pieceSvg(p) : '';
      if (fileOf(sq) === 0) html += `<span class="coord rank">${rankOf(sq)}</span>`;
      if (rankOf(sq) === 1) html += `<span class="coord file">${'abcdefgh'[fileOf(sq)]!}</span>`;
      if (mark) html += `<span class="mark ${mark}"></span>`;
      el.innerHTML = html;
      el.classList.toggle('issue', s.issues.has(sq));
      el.classList.toggle('last-from', s.arrow?.[0] === sq);
      el.classList.toggle('last-to', s.arrow?.[1] === sq);
      const what = p ? pieceName(p) : 'empty';
      const note =
        mark === 'unsure'
          ? `, less sure (${Math.round(conf * 100)}%)`
          : mark === 'fixed'
            ? ', changed to keep the position legal'
            : mark === 'edited'
              ? ', edited'
              : '';
      el.setAttribute('aria-label', `${squareName(sq)}: ${what}${note}. Change`);
    }
    this.drawArrow(s.arrow);
  }

  private drawArrow(a: [number, number] | null): void {
    if (!a) {
      this.arrowSvg.innerHTML = '';
      return;
    }
    const c = (sq: number) => [fileOf(sq) + 0.5, 8 - rankOf(sq) + 0.5] as const;
    const [x1, y1] = c(a[0]);
    const [x2, y2] = c(a[1]);
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const ex = x2 - ux * 0.34;
    const ey = y2 - uy * 0.34;
    this.arrowSvg.innerHTML = `<defs><marker id="ah" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0 10 5 0 10z" fill="rgba(127,176,105,0.92)"/></marker></defs><line x1="${x1 + ux * 0.18}" y1="${y1 + uy * 0.18}" x2="${ex}" y2="${ey}" stroke="rgba(127,176,105,0.92)" stroke-width="0.17" stroke-linecap="round" marker-end="url(#ah)"/>`;
  }
}

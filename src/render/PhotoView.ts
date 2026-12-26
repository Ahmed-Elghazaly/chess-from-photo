/**
 * The photo with the board outline drawn over it: grid lines through the
 * homography, the label of each square as read, the best move as an arrow in
 * the photo's own perspective, and four corner handles the user can drag. A
 * magnifier follows the finger while dragging, so a corner can be placed to
 * the pixel on a phone.
 */
import { applyH, boardToImage, type Point } from '../vision/homography';
import { cellForSquare, type Orientation } from '../vision/recognize';
import type { Square } from '../chess/position';

export interface Overlay {
  corners: [Point, Point, Point, Point];
  orientation: Orientation;
  board: readonly Square[] | null;
  confidence: Float32Array | null;
  showLabels: boolean;
  /** Best move as [from, to] squares. */
  arrow: [number, number] | null;
  issues: readonly number[];
}

const HANDLE_HIT = 34; // CSS px

export class PhotoView {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly loupeCtx: CanvasRenderingContext2D;
  private source: CanvasImageSource | null = null;
  private srcW = 1;
  private srcH = 1;
  private overlay: Overlay | null = null;
  private drag: number | null = null;
  /** The part of the photo shown: the board and some room around it. */
  private view = { x: 0, y: 0, w: 1, h: 1 };
  onCornersChange: ((c: [Point, Point, Point, Point]) => void) | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly loupe: HTMLCanvasElement,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.loupeCtx = loupe.getContext('2d')!;
    canvas.addEventListener('pointerdown', (e) => {
      this.onDown(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      this.onMove(e);
    });
    const up = (e: PointerEvent) => {
      this.onUp(e);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    new ResizeObserver(() => {
      this.draw();
    }).observe(canvas.parentElement!);
  }

  setPhoto(source: CanvasImageSource, width: number, height: number): void {
    this.source = source;
    this.srcW = width;
    this.srcH = height;
    this.view = { x: 0, y: 0, w: width, h: height };
    this.draw();
  }

  setOverlay(o: Overlay | null): void {
    this.overlay = o;
    if (o && this.drag === null) this.frame(o.corners);
    this.draw();
  }

  /** Zooms to the board: its bounding box plus 30% on each side, at the photo's aspect ratio or squarer. */
  private frame(c: readonly Point[]): void {
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const pad = 0.3 * Math.max(x1 - x0, y1 - y0);
    let w = Math.min(this.srcW, x1 - x0 + 2 * pad);
    let h = Math.min(this.srcH, y1 - y0 + 2 * pad);
    // Keep the shape between square and the photo's own shape.
    const aspect = this.srcW / this.srcH;
    const target = Math.min(Math.max(w / h, Math.min(1, aspect)), Math.max(1, aspect));
    if (w / h < target) w = Math.min(this.srcW, h * target);
    else h = Math.min(this.srcH, w / target);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const x = Math.max(0, Math.min(this.srcW - w, cx - w / 2));
    const y = Math.max(0, Math.min(this.srcH - h, cy - h / 2));
    this.view = { x, y, w, h };
  }

  /** Canvas pixels per photo pixel. */
  private k(): number {
    return this.canvas.width / this.view.w;
  }

  private draw(): void {
    const cssW = this.canvas.parentElement!.clientWidth || 800;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(cssW * dpr);
    const h = Math.round((w * this.view.h) / this.view.w);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (!this.source) return;
    const v = this.view;
    ctx.drawImage(this.source, v.x, v.y, v.w, v.h, 0, 0, w, h);
    const o = this.overlay;
    if (!o) return;
    const k = this.k();
    const H = boardToImage(o.corners);
    if (!H) return;
    const P = (bx: number, by: number): [number, number] => {
      const [x, y] = applyH(H, bx, by);
      return [(x - v.x) * k, (y - v.y) * k];
    };
    ctx.save();
    ctx.globalAlpha = o.board ? 0.18 : 0.12;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    const c0 = P(0, 0);
    ctx.moveTo(...c0);
    for (const [bx, by] of [
      [0, 8],
      [8, 8],
      [8, 0],
    ] as const)
      ctx.lineTo(...P(bx, by));
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    ctx.lineWidth = Math.max(1, 1.2 * dpr);
    ctx.strokeStyle = 'rgba(233,196,106,0.85)';
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      ctx.moveTo(...P(i, 0));
      ctx.lineTo(...P(i, 8));
      ctx.moveTo(...P(0, i));
      ctx.lineTo(...P(8, i));
    }
    ctx.stroke();

    // Labels
    if (o.board && o.showLabels) {
      const font = Math.max(10, Math.round(Math.hypot(...sub(P(1, 0), P(0, 0))) * 0.3));
      ctx.font = `700 ${font}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let sq = 0; sq < 64; sq++) {
        const p = o.board[sq];
        const unsure = o.confidence ? o.confidence[sq]! < 0.9 : false;
        const issue = o.issues.includes(sq);
        if (!p && !unsure && !issue) continue;
        const [row, col] = cellForSquare(sq, o.orientation);
        const [x, y] = P(col + 0.5, row + 0.5);
        const r = font * 0.75;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = issue ? 'rgba(255,123,114,0.92)' : unsure ? 'rgba(244,162,97,0.92)' : 'rgba(16,19,15,0.72)';
        ctx.fill();
        if (p) {
          ctx.fillStyle = p === p.toUpperCase() ? '#fbf8ef' : '#9fd3ff';
          ctx.fillText(p === p.toUpperCase() ? p : p.toUpperCase(), x, y + 1);
        } else {
          ctx.fillStyle = '#1c1606';
          ctx.fillText('·', x, y);
        }
      }
    }

    // Best move arrow, drawn in the board plane so it follows the perspective.
    if (o.arrow) {
      const [from, to] = o.arrow;
      const [fr, fc] = cellForSquare(from, o.orientation);
      const [tr, tc] = cellForSquare(to, o.orientation);
      const a = [fc + 0.5, fr + 0.5] as const;
      const b = [tc + 0.5, tr + 0.5] as const;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      const nx = -uy;
      const ny = ux;
      const shaft = 0.13;
      const head = 0.32;
      const tip = [b[0] - ux * 0.12, b[1] - uy * 0.12];
      const base = [tip[0]! - ux * 0.42, tip[1]! - uy * 0.42];
      const start = [a[0] + ux * 0.2, a[1] + uy * 0.2];
      const poly = [
        [start[0]! + nx * shaft, start[1]! + ny * shaft],
        [base[0]! + nx * shaft, base[1]! + ny * shaft],
        [base[0]! + nx * head, base[1]! + ny * head],
        tip,
        [base[0]! - nx * head, base[1]! - ny * head],
        [base[0]! - nx * shaft, base[1]! - ny * shaft],
        [start[0]! - nx * shaft, start[1]! - ny * shaft],
      ];
      ctx.beginPath();
      poly.forEach(([bx, by], i) => {
        const [x, y] = P(bx!, by!);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(127,176,105,0.88)';
      ctx.strokeStyle = 'rgba(10,30,5,0.9)';
      ctx.lineWidth = 2 * dpr;
      ctx.fill();
      ctx.stroke();
    }

    // Corner handles
    o.corners.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc((x - v.x) * k, (y - v.y) * k, 9 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = this.drag === i ? '#e9c46a' : 'rgba(233,196,106,0.95)';
      ctx.fill();
      ctx.lineWidth = 2.5 * dpr;
      ctx.strokeStyle = '#10130f';
      ctx.stroke();
    });
  }

  private toPhoto(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    const v = this.view;
    return [v.x + ((e.clientX - r.left) / r.width) * v.w, v.y + ((e.clientY - r.top) / r.height) * v.h];
  }

  private onDown(e: PointerEvent): void {
    if (!this.overlay) return;
    const r = this.canvas.getBoundingClientRect();
    const p = this.toPhoto(e);
    const perCss = this.view.w / r.width;
    let best = -1;
    let bestD = HANDLE_HIT * perCss;
    this.overlay.corners.forEach(([x, y], i) => {
      const d = Math.hypot(x - p[0], y - p[1]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) return;
    this.drag = best;
    this.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    this.onMove(e);
  }

  private onMove(e: PointerEvent): void {
    if (this.drag === null || !this.overlay) return;
    const p = this.toPhoto(e);
    const x = Math.max(0, Math.min(this.srcW, p[0]));
    const y = Math.max(0, Math.min(this.srcH, p[1]));
    const corners = this.overlay.corners.slice() as [Point, Point, Point, Point];
    corners[this.drag] = [x, y];
    this.overlay = { ...this.overlay, corners, board: null, arrow: null };
    this.draw();
    this.showLoupe(e, x, y);
  }

  private onUp(e: PointerEvent): void {
    if (this.drag === null || !this.overlay) return;
    this.drag = null;
    this.loupe.hidden = true;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.draw();
    this.onCornersChange?.(this.overlay.corners);
  }

  private showLoupe(e: PointerEvent, x: number, y: number): void {
    if (!this.source) return;
    const wrap = this.canvas.getBoundingClientRect();
    const size = 150;
    const zoom = 3;
    const cssPerPhoto = wrap.width / this.view.w;
    const srcSize = size / zoom / cssPerPhoto;
    const ctx = this.loupeCtx;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.source, x - srcSize / 2, y - srcSize / 2, srcSize, srcSize, 0, 0, size, size);
    ctx.strokeStyle = '#e9c46a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size / 2, size / 2 - 14);
    ctx.lineTo(size / 2, size / 2 + 14);
    ctx.moveTo(size / 2 - 14, size / 2);
    ctx.lineTo(size / 2 + 14, size / 2);
    ctx.stroke();
    const lx = e.clientX - wrap.left;
    const ly = e.clientY - wrap.top;
    this.loupe.style.left = `${Math.max(0, Math.min(wrap.width - size, lx - size / 2))}px`;
    this.loupe.style.top = `${ly - size - 40 < 0 ? ly + 40 : ly - size - 40}px`;
    this.loupe.hidden = false;
  }
}

function sub(a: readonly number[], b: readonly number[]): [number, number] {
  return [a[0]! - b[0]!, a[1]! - b[1]!];
}

/** Wires the page together: photo in, board found, pieces read, position checked, engine asked. */
import { decodeLegal } from '../chess/decode';
import { gameState, legalMoves } from '../chess/movegen';
import { formatLine, fromUci, lineToSan } from '../chess/notation';
import {
  type Castling,
  type Piece,
  type Position,
  type Square,
  PIECES,
  castlingToFen,
  parseFen,
  placementToFen,
  squareName,
  toFen,
} from '../chess/position';
import { hasErrors, possibleCastling, possibleEnPassant, validate, type Issue } from '../chess/validate';
import { Engine, workerPort } from '../engine/Engine';
import { formatScore, whiteBarShare, whiteScore, type InfoLine } from '../engine/uci';
import { BoardView, UNSURE_BELOW } from '../render/BoardView';
import { PhotoView } from '../render/PhotoView';
import { pieceName, pieceSvg } from '../render/pieces';
import type { Point } from '../vision/homography';
import type { Reading } from '../vision/pipeline';
import { probsForSquares, type Orientation } from '../vision/recognize';
import { cameraErrorMessage, startCamera, takePhoto, type Camera } from './camera';
import { loadPhoto, type LoadedPhoto } from './photo';
import { Reader } from './reader';
import { SAMPLES, type Sample } from './samples';
import accuracy from './accuracy.json';

// The element type is the caller's promise about the markup in index.html.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ANALYSIS_DEPTH = 18;

interface State {
  photo: LoadedPhoto | null;
  sample: Sample | null;
  reading: Reading | null;
  foundCorners: [Point, Point, Point, Point] | null;
  corners: [Point, Point, Point, Point] | null;
  orientation: Orientation;
  userTurnedBoard: boolean;
  position: Position;
  confidence: Float32Array | null;
  changed: Set<number>;
  edited: Set<number>;
  issues: Issue[];
  best: [number, number] | null;
}

export class App {
  private readonly app = $('app');
  private readonly reader = new Reader(`${import.meta.env.BASE_URL}${__MODEL_FILE__}`);
  private engine: Engine | null = null;
  private engineKind: 'wasm' | 'asm' = 'wasm';
  private enginePromise: Promise<Engine> | null = null;
  private analysisToken = 0;
  private analysisTimer = 0;
  private camera: Camera | null = null;
  private facing: 'environment' | 'user' = 'environment';
  private readonly photoView = new PhotoView($<HTMLCanvasElement>('photo-canvas'), $<HTMLCanvasElement>('loupe'));
  private readonly boardView = new BoardView($('board'));
  private pickerSquare = -1;
  private s: State = {
    photo: null,
    sample: null,
    reading: null,
    foundCorners: null,
    corners: null,
    orientation: 0,
    userTurnedBoard: false,
    position: parseFen('8/8/8/8/8/8/8/8 w - - 0 1'),
    confidence: null,
    changed: new Set(),
    edited: new Set(),
    issues: [],
    best: null,
  };

  start(): void {
    this.renderSamples();
    this.bind();
    $('help-accuracy').textContent = accuracyLine();
    // Warm up: fetch the model while the user picks a photo.
    this.reader.loadModel().catch((e: unknown) => {
      this.setStatus('start-status', `The piece reader could not load: ${errText(e)}`);
    });
    if (new URLSearchParams(location.search).has('sample')) {
      const i = Number(new URLSearchParams(location.search).get('sample')) || 0;
      void this.openSample(SAMPLES[Math.min(SAMPLES.length - 1, Math.max(0, i))]!);
    }
  }

  // ---------- screens ----------

  private screen(name: 'start' | 'camera' | 'result'): void {
    this.app.dataset.screen = name;
    $('btn-new').hidden = name !== 'result';
    window.scrollTo({ top: 0 });
  }

  private busy(text: string | null): void {
    $('busy').hidden = text === null;
    if (text) $('busy-text').textContent = text;
  }

  private setStatus(id: string, text: string, warn = false): void {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('warn', warn);
  }

  private toast(text: string): void {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    window.clearTimeout(Number(t.dataset.timer));
    t.dataset.timer = String(window.setTimeout(() => (t.hidden = true), 2600));
  }

  // ---------- inputs ----------

  private bind(): void {
    $('home').addEventListener('click', (e) => {
      e.preventDefault();
      this.goHome();
    });
    $('btn-new').addEventListener('click', () => {
      this.goHome();
    });
    $('btn-help').addEventListener('click', () => {
      $<HTMLDialogElement>('help').showModal();
    });
    const file = $<HTMLInputElement>('file-input');
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (f) void this.openFile(f);
    });
    $('btn-camera').addEventListener('click', () => void this.openCamera());
    $('btn-camera-cancel').addEventListener('click', () => {
      this.closeCamera();
      this.screen('start');
    });
    $('btn-camera-flip').addEventListener('click', () => {
      this.facing = this.facing === 'environment' ? 'user' : 'environment';
      void this.openCamera();
    });
    $('btn-shutter').addEventListener('click', () => void this.shoot());

    // Drag and drop anywhere.
    const zone = $('drop-zone');
    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      zone.hidden = false;
    });
    zone.addEventListener('dragleave', () => (zone.hidden = true));
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.hidden = true;
      const f = e.dataTransfer?.files[0];
      if (f) void this.openFile(f);
    });
    window.addEventListener('paste', (e) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) void this.openFile(f);
    });

    // Result screen controls.
    this.photoView.onCornersChange = (c) => void this.reread(c);
    this.boardView.onSquareClick = (sq) => {
      this.openPicker(sq);
    };
    $('btn-rotate').addEventListener('click', () => {
      this.turnBoard();
    });
    $('btn-reset-corners').addEventListener('click', () => {
      if (this.s.foundCorners) void this.reread(this.s.foundCorners);
    });
    $<HTMLInputElement>('chk-overlay').addEventListener('change', () => {
      this.drawPhoto();
    });
    for (const c of ['w', 'b'] as const) {
      $(`turn-${c}`).addEventListener('click', () => {
        this.s.position.turn = c;
        this.s.position.ep = -1;
        this.update();
      });
    }
    for (const box of $('castling').querySelectorAll<HTMLInputElement>('input[data-c]')) {
      box.addEventListener('change', () => {
        this.s.position.castling[box.dataset.c as keyof Castling] = box.checked;
        this.update();
      });
    }
    $<HTMLSelectElement>('ep-select').addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.s.position.ep = v === '-' ? -1 : Number(v);
      this.update();
    });
    const fen = $<HTMLInputElement>('fen');
    fen.addEventListener('change', () => {
      try {
        const p = parseFen(fen.value);
        p.board.forEach((q, i) => {
          if (q !== this.s.position.board[i]) this.s.edited.add(i);
        });
        this.s.position = p;
        this.update();
      } catch (err) {
        this.toast(`That FEN doesn't parse: ${errText(err)}`);
      }
    });
    $('btn-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(toFen(this.s.position)).then(
        () => {
          this.toast('FEN copied');
        },
        () => {
          fen.select();
          this.toast('Select the FEN and copy it');
        },
      );
    });
    $<HTMLDialogElement>('picker').addEventListener('close', () => {
      const v = $<HTMLDialogElement>('picker').returnValue;
      if (v && v !== 'cancel' && this.pickerSquare >= 0) {
        this.setSquare(this.pickerSquare, v === 'empty' ? null : (v as Piece));
      }
      this.pickerSquare = -1;
    });
  }

  private goHome(): void {
    this.closeCamera();
    this.analysisToken++;
    this.engine?.stop();
    this.screen('start');
  }

  private renderSamples(): void {
    const grid = $('samples');
    for (const sample of SAMPLES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sample';
      b.innerHTML = `<img src="${import.meta.env.BASE_URL}samples/${sample.file}" alt="" loading="lazy" width="300" height="200" /><span>${sample.caption}</span>`;
      b.setAttribute('aria-label', `Sample photo: ${sample.caption}`);
      b.addEventListener('click', () => void this.openSample(sample));
      grid.append(b);
    }
  }

  private async openSample(sample: Sample): Promise<void> {
    this.busy('Loading the sample photo…');
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}samples/${sample.file}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const photo = await loadPhoto(await res.blob(), sample.caption);
      await this.openPhoto(photo, sample);
    } catch (e) {
      this.busy(null);
      this.setStatus('start-status', `Couldn't open the sample: ${errText(e)}`);
    }
  }

  private async openFile(f: File): Promise<void> {
    if (!f.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/i.test(f.name)) {
      this.setStatus('start-status', `${f.name} isn't an image.`);
      return;
    }
    this.busy('Opening the photo…');
    try {
      await this.openPhoto(await loadPhoto(f, f.name), null);
    } catch (e) {
      this.busy(null);
      this.screen('start');
      this.setStatus(
        'start-status',
        `This browser couldn't open ${f.name} (${errText(e)}). Try a JPEG or PNG; on an iPhone, "Most Compatible" camera format.`,
      );
    }
  }

  private async openCamera(): Promise<void> {
    this.closeCamera();
    this.screen('camera');
    this.setStatus('camera-status', 'Starting the camera…');
    try {
      this.camera = await startCamera($<HTMLVideoElement>('video'), this.facing);
      this.setStatus('camera-status', '');
    } catch (e) {
      this.closeCamera();
      this.screen('start');
      this.setStatus('start-status', cameraErrorMessage(e));
    }
  }

  private closeCamera(): void {
    this.camera?.stop();
    this.camera = null;
  }

  private async shoot(): Promise<void> {
    if (!this.camera) return;
    this.busy('Taking the photo…');
    try {
      const shot = await takePhoto(this.camera);
      this.closeCamera();
      await this.openPhoto(await loadPhoto(shot, 'Camera photo'), null);
    } catch (e) {
      this.busy(null);
      this.setStatus('camera-status', `Couldn't take the photo: ${errText(e)}`);
    }
  }

  // ---------- reading ----------

  private async openPhoto(photo: LoadedPhoto, sample: Sample | null): Promise<void> {
    this.analysisToken++;
    this.engine?.stop();
    this.s.photo = photo;
    this.s.sample = sample;
    this.s.userTurnedBoard = false;
    this.s.position.turn = sample?.turn ?? 'w';
    this.busy('Finding the board…');
    try {
      await this.reader.setPhoto(photo.image);
      this.busy('Reading the pieces…');
      const reading = await this.reader.read();
      this.screen('result');
      this.photoView.setPhoto(photo.canvas, photo.image.width, photo.image.height);
      if (!reading) {
        const { width: w, height: h } = photo.image;
        const m = Math.min(w, h) * 0.2;
        const guess: [Point, Point, Point, Point] = [
          [w / 2 - (h / 2 - m), m],
          [w / 2 + (h / 2 - m), m],
          [w / 2 + (h / 2 - m), h - m],
          [w / 2 - (h / 2 - m), h - m],
        ];
        this.s.reading = null;
        this.s.foundCorners = null;
        this.s.corners = guess;
        this.s.position = { ...parseFen('8/8/8/8/8/8/8/8 w - - 0 1'), turn: this.s.position.turn };
        this.s.confidence = null;
        this.s.changed = new Set();
        this.s.edited = new Set();
        this.setStatus(
          'photo-status',
          "I couldn't find the board. Drag the four dots onto the corners of the 8 × 8 squares, and I'll read it.",
          true,
        );
        this.update();
      } else {
        this.s.foundCorners = reading.corners;
        this.applyReading(reading, true);
      }
    } catch (e) {
      this.screen('start');
      this.setStatus('start-status', `Something went wrong reading the photo: ${errText(e)}`);
    } finally {
      this.busy(null);
    }
  }

  private async reread(corners: [Point, Point, Point, Point]): Promise<void> {
    if (!this.s.photo) return;
    this.busy('Reading the pieces…');
    try {
      const reading = await this.reader.read(corners);
      if (reading) this.applyReading(reading, false);
    } catch (e) {
      this.toast(`Couldn't read that: ${errText(e)}`);
    } finally {
      this.busy(null);
    }
  }

  private applyReading(r: Reading, fresh: boolean): void {
    this.s.reading = r;
    this.s.corners = r.corners;
    if (!this.s.userTurnedBoard) this.s.orientation = r.orientation.orientation;
    this.decode();
    const det = r.detection;
    const secs = ((r.timings.detectMs + r.timings.readMs) / 1000).toFixed(1);
    if (fresh && det) {
      const sure = det.confidence > 0.6;
      this.setStatus(
        'photo-status',
        sure
          ? `Found the board (${det.matched} of 49 inner corners) and read it in ${secs} s.`
          : `Found something board-like, but I'm not sure (${det.matched} of 49 corners). Check the outline.`,
        !sure,
      );
    } else if (!fresh) {
      this.setStatus('photo-status', `Read again with your corners in ${(r.timings.readMs / 1000).toFixed(1)} s.`);
    }
    if (r.orientation.guessed && !this.s.userTurnedBoard) {
      this.toast("I guessed which side is White's. Use “Turn board” if it's wrong.");
    }
  }

  /** Turns the grid probabilities into a position for the current orientation. */
  private decode(): void {
    const r = this.s.reading;
    if (!r) return;
    const probs = probsForSquares(r.gridProbs, this.s.orientation);
    const d = decodeLegal(probs);
    const turn = this.s.position.turn;
    this.s.position = {
      board: d.board,
      turn,
      castling: possibleCastling(d.board),
      ep: -1,
      halfmove: 0,
      fullmove: 1,
    };
    this.s.confidence = d.confidence;
    this.s.changed = new Set(d.changed);
    this.s.edited = new Set();
    this.update();
  }

  private turnBoard(): void {
    if (!this.s.reading) return;
    this.s.orientation = ((this.s.orientation + 1) % 4) as Orientation;
    this.s.userTurnedBoard = true;
    const hadEdits = this.s.edited.size > 0;
    this.decode();
    const sides = ['bottom', 'left', 'top', 'right'];
    this.toast(
      `White now plays from the ${sides[this.s.orientation]!} of the photo${hadEdits ? '; edits cleared' : ''}.`,
    );
  }

  private setSquare(sq: number, p: Square): void {
    if (this.s.position.board[sq] === p) return;
    this.s.position.board[sq] = p;
    this.s.edited.add(sq);
    this.s.changed.delete(sq);
    // Rights the new board can't support are dropped; the user can re-tick ones it can.
    const allowed = possibleCastling(this.s.position.board);
    for (const k of ['K', 'Q', 'k', 'q'] as const) if (!allowed[k]) this.s.position.castling[k] = false;
    this.s.position.ep = -1;
    this.update();
  }

  private openPicker(sq: number): void {
    if (!this.s.photo) return;
    this.pickerSquare = sq;
    const cur = this.s.position.board[sq] ?? null;
    const conf = this.s.confidence?.[sq];
    $('picker-title').textContent = `What's on ${squareName(sq)}?${
      conf !== undefined && !this.s.edited.has(sq)
        ? ` (read as ${cur ? pieceName(cur) : 'empty'}, ${Math.round(conf * 100)}% sure)`
        : ''
    }`;
    const grid = $('picker-grid');
    grid.textContent = '';
    const add = (value: string, html: string, label: string, pressed: boolean, cls = '') => {
      const b = document.createElement('button');
      b.value = value;
      b.innerHTML = html;
      b.className = cls;
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-pressed', String(pressed));
      grid.append(b);
    };
    for (const p of PIECES) add(p, pieceSvg(p), pieceName(p), cur === p);
    add('empty', 'empty', 'Empty square', cur === null, 'empty');
    $<HTMLDialogElement>('picker').showModal();
  }

  // ---------- rendering ----------

  private update(): void {
    const pos = this.s.position;
    this.s.issues = this.s.reading ? validate(pos) : [];
    const issueSquares = new Set(this.s.issues.flatMap((i) => i.squares));
    this.s.best = null;
    this.renderBoard(issueSquares);
    this.renderControls();
    this.renderIssues();
    this.renderReadMeta();
    this.drawPhoto();
    this.scheduleAnalysis();
  }

  private renderBoard(issueSquares: Set<number>): void {
    this.boardView.render({
      board: this.s.position.board,
      confidence: this.s.confidence,
      changed: this.s.changed,
      edited: this.s.edited,
      issues: issueSquares,
      arrow: this.s.best,
    });
  }

  private drawPhoto(): void {
    if (!this.s.corners) return;
    this.photoView.setOverlay({
      corners: this.s.corners,
      orientation: this.s.orientation,
      board: this.s.reading ? this.s.position.board : null,
      confidence: this.s.confidence,
      showLabels: $<HTMLInputElement>('chk-overlay').checked,
      arrow: this.s.best,
      issues: this.s.issues.flatMap((i) => i.squares),
    });
  }

  private renderControls(): void {
    const pos = this.s.position;
    for (const c of ['w', 'b'] as const) $(`turn-${c}`).setAttribute('aria-checked', String(pos.turn === c));
    const allowed = possibleCastling(pos.board);
    for (const box of $('castling').querySelectorAll<HTMLInputElement>('input[data-c]')) {
      const k = box.dataset.c as keyof Castling;
      box.disabled = !allowed[k];
      box.checked = pos.castling[k] && allowed[k];
    }
    const ep = $<HTMLSelectElement>('ep-select');
    const opts = possibleEnPassant(pos.board, pos.turn);
    ep.innerHTML =
      '<option value="-">none</option>' + opts.map((sq) => `<option value="${sq}">${squareName(sq)}</option>`).join('');
    ep.value = opts.includes(pos.ep) ? String(pos.ep) : '-';
    const fen = toFen(pos);
    $<HTMLInputElement>('fen').value = fen;
    $<HTMLAnchorElement>('lichess').href = `https://lichess.org/analysis/standard/${encodeURI(
      `${placementToFen(pos.board)}_${pos.turn}_${castlingToFen(pos.castling)}_-`,
    )}`;
  }

  private renderIssues(): void {
    const ul = $('issues');
    ul.textContent = '';
    for (const i of this.s.issues) {
      const li = document.createElement('li');
      li.textContent = i.message;
      ul.append(li);
    }
    if (this.s.changed.size && !this.s.issues.length) {
      const li = document.createElement('li');
      li.className = 'note';
      const list = [...this.s.changed].map(squareName).join(', ');
      li.textContent = `The best guess broke a rule of chess (for example two white kings), so I changed ${list} to the next most likely reading. Check ${this.s.changed.size > 1 ? 'them' : 'it'}.`;
      ul.append(li);
    }
    const s = this.s.sample;
    if (s && this.s.reading) {
      const truth = parseFen(`${s.fen} w - - 0 1`).board;
      const wrong = truth.flatMap((p, i) => (p !== this.s.position.board[i] ? [i] : []));
      const li = document.createElement('li');
      li.className = 'note';
      li.textContent = wrong.length
        ? `Compared with the dataset's label for this photo, ${wrong.length} square${wrong.length > 1 ? 's differ' : ' differs'}: ${wrong.map(squareName).join(', ')}.`
        : "Compared with the dataset's label for this photo: all 64 squares match.";
      ul.append(li);
    }
  }

  private renderReadMeta(): void {
    const c = this.s.confidence;
    if (!c || !this.s.reading) {
      $('read-meta').textContent = '';
      return;
    }
    let unsure = 0;
    for (let i = 0; i < 64; i++) if (c[i]! < UNSURE_BELOW && !this.s.edited.has(i)) unsure++;
    $('read-meta').textContent = unsure
      ? `${unsure} square${unsure > 1 ? 's' : ''} to check`
      : 'All squares read clearly';
  }

  // ---------- engine ----------

  private scheduleAnalysis(): void {
    window.clearTimeout(this.analysisTimer);
    const token = ++this.analysisToken;
    this.engine?.stop();
    const pos = this.s.position;
    const best = $('best-move');
    const score = $('best-score');
    const lines = $('lines');
    const meta = $('engine-meta');
    lines.textContent = '';
    score.textContent = '';
    this.setBar(null);
    if (!this.s.photo) return;
    if (!this.s.reading) {
      best.textContent = '—';
      meta.textContent = 'Waiting for the board: drag the corners onto it.';
      return;
    }
    if (hasErrors(this.s.issues)) {
      best.textContent = '—';
      meta.textContent = 'Fix the position first: the engine only analyses legal positions.';
      return;
    }
    const state = gameState(pos);
    if (state !== 'playing') {
      best.textContent = state === 'checkmate' ? 'Checkmate' : 'Stalemate';
      meta.textContent =
        state === 'checkmate'
          ? `${pos.turn === 'w' ? 'Black' : 'White'} has won: ${pos.turn === 'w' ? 'White' : 'Black'} is in check with no legal move.`
          : `${pos.turn === 'w' ? 'White' : 'Black'} has no legal move but isn't in check: a draw.`;
      this.setBar(state === 'checkmate' ? (pos.turn === 'w' ? 0 : 1) : 0.5);
      return;
    }
    best.textContent = '…';
    meta.textContent = 'Starting Stockfish…';
    this.analysisTimer = window.setTimeout(() => void this.analyse(token, pos), 200);
  }

  private async analyse(token: number, pos: Position): Promise<void> {
    try {
      const engine = await this.startEngine();
      if (token !== this.analysisToken) return;
      const fen = toFen(pos);
      const nLines = Math.min(3, legalMoves(pos).length);
      const result = await engine.analyse(fen, {
        lines: nLines,
        depth: this.depth(),
        onInfo: (lines) => {
          if (token === this.analysisToken) this.showLines(pos, lines, false);
        },
      });
      if (token !== this.analysisToken) return;
      this.showLines(pos, result.lines, true);
    } catch (e) {
      // A crashed engine can't be reused: start afresh next time.
      if (this.engine?.broken) {
        this.engine.dispose();
        this.engine = null;
        this.enginePromise = null;
      }
      if (token !== this.analysisToken) return;
      $('best-move').textContent = '—';
      $('engine-meta').textContent =
        `The engine couldn't run here: ${errText(e)}. The FEN below works in any chess app.`;
    }
  }

  private depth(): number {
    return this.engineKind === 'wasm' ? ANALYSIS_DEPTH : 14;
  }

  /**
   * Starts Stockfish: the WebAssembly build first; if the page may not compile
   * WebAssembly (some embedding frames forbid it), the plain-JavaScript build.
   */
  private startEngine(): Promise<Engine> {
    this.enginePromise ??= (async () => {
      const base = `${import.meta.env.BASE_URL}engine/`;
      const wasm = new Engine(workerPort(`${base}stockfish-19-lite-single.js`));
      try {
        await wasm.init(12_000);
        this.engineKind = 'wasm';
        this.engine = wasm;
        return wasm;
      } catch {
        wasm.dispose();
        $('engine-meta').textContent = 'Starting the slower JavaScript engine…';
        const asm = new Engine(workerPort(`${base}stockfish-19-asm.js`));
        await asm.init(60_000);
        this.engineKind = 'asm';
        this.engine = asm;
        return asm;
      }
    })();
    this.enginePromise.catch(() => {
      this.enginePromise = null;
    });
    return this.enginePromise;
  }

  private showLines(pos: Position, lines: InfoLine[], done: boolean): void {
    const first = lines[0];
    if (!first) return;
    const ol = $('lines');
    ol.textContent = '';
    for (const l of lines) {
      const { san } = lineToSan(pos, l.pv.slice(0, 8));
      const li = document.createElement('li');
      const sc = document.createElement('span');
      sc.className = 'score';
      sc.textContent = formatScore(whiteScore(l.score, pos.turn));
      const pv = document.createElement('span');
      pv.className = 'pv';
      pv.textContent = formatLine(pos, san, false);
      li.append(sc, pv);
      ol.append(li);
    }
    const m = fromUci(pos, first.pv[0]!);
    const sanBest = m ? lineToSan(pos, [first.pv[0]!]).san[0]! : first.pv[0]!;
    $('best-move').textContent = sanBest;
    const ws = whiteScore(first.score, pos.turn);
    $('best-score').textContent = describeScore(ws);
    this.setBar(whiteBarShare(ws));
    const name = this.engineKind === 'wasm' ? 'Stockfish 19 (lite)' : 'Stockfish 19 (JavaScript build)';
    $('engine-meta').textContent = done
      ? `${name}, depth ${first.depth}, ${(first.nodes ?? 0).toLocaleString()} positions.`
      : `Thinking… depth ${first.depth} of ${this.depth()}`;
    if (m) {
      this.s.best = [m.from, m.to];
      this.renderBoard(new Set(this.s.issues.flatMap((i) => i.squares)));
      this.drawPhoto();
    }
  }

  private setBar(white: number | null): void {
    const fill = $('eval-fill');
    fill.style.height = `${Math.round((white ?? 0.5) * 100)}%`;
    $('eval-bar').style.opacity = white === null ? '0.35' : '1';
  }
}

function describeScore(s: ReturnType<typeof whiteScore>): string {
  if (s.kind === 'mate') {
    if (s.value === 0) return 'mate';
    return `${s.value > 0 ? 'White' : 'Black'} mates in ${Math.abs(s.value)}`;
  }
  const v = s.value / 100;
  const who = v > 0 ? 'White' : 'Black';
  const a = Math.abs(v);
  const words =
    a < 0.3 ? 'about equal' : a < 1 ? `${who} slightly better` : a < 2.5 ? `${who} better` : `${who} winning`;
  return `${formatScore(s)} · ${words}`;
}

function accuracyLine(): string {
  const a = accuracy;
  return `Measured on ${a.photos} real photos it never trained on: ${a.squareAccuracy.toFixed(3)}% of squares read right, and ${a.boardsExact} of ${a.photos} boards exactly right (${a.boardsAtMostOneWrong} with at most one square to fix) once White's side is right, which it guessed by itself on ${a.orientationRight}. Those photos all show one board and one set from above, so other sets may need more corrections.`;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const _test = { describeScore };

/**
 * Measures the reader on real photos, through the app's own TypeScript code.
 *
 *   npm run evaluate -- <photos dir> <corners.json> <split.json> <model.bin> [split] [out.json]
 *
 * <photos dir> holds the photos at the app's working size (long side 2048,
 * see ml/resize.py); corners.json holds reference board corners in original
 * photo pixels (ml/register.py); split.json says which photos are held out
 * (ml/split.py). Labels come from the file names (FEN placement with - as
 * the rank separator, as in the dataset).
 *
 * Reports, for the chosen split (default: test):
 * - board finding: how far the automatic corners are from the reference, in squares;
 * - square reading: per-square accuracy and whole-board results, both from the
 *   automatic corners (what a user gets) and from the reference corners;
 * - the effect of the legal-position decoder;
 * - orientation guessing;
 * - a confusion matrix.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { argmaxBoard, CLASSES } from '../src/chess/decode';
import { parsePlacement, type Square } from '../src/chess/position';
import type { Point } from '../src/vision/homography';
import { fromRGBA } from '../src/vision/image';
import { Net } from '../src/vision/net';
import { decodeFor, prepare, readPhoto } from '../src/vision/pipeline';

const [dir, cornersPath, splitPath, modelPath, which = 'test', outPath] = process.argv.slice(2);
if (!dir || !cornersPath || !splitPath || !modelPath) {
  console.error('usage: evaluate <photos dir> <corners.json> <split.json> <model.bin> [split] [out.json]');
  process.exit(2);
}
const gt = JSON.parse(readFileSync(cornersPath, 'utf8')) as Record<string, { corners: number[][]; size: number[] }>;
const split = (JSON.parse(readFileSync(splitPath, 'utf8')) as { split: Record<string, string> }).split;
const buf = readFileSync(modelPath);
const net = new Net(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

const names = Object.keys(gt)
  .filter((n) => which === 'all' || split[n] === which)
  .sort();
const files = new Set(readdirSync(dir));

interface Tally {
  squares: number;
  correct: number;
  boards: number;
  exact: number;
  oneOff: number;
}
const tally = (): Tally => ({ squares: 0, correct: 0, boards: 0, exact: 0, oneOff: 0 });
// auto*: detected corners, true orientation (isolates reading); autoGuess: detected corners and guessed
// orientation, i.e. exactly what the app shows before the user touches anything.
const T = { auto: tally(), autoLegal: tally(), autoGuess: tally(), ref: tally(), refLegal: tally() };
const confusion = Array.from({ length: 13 }, () => new Array<number>(13).fill(0));
const cornerErr: number[] = [];
let detectFail = 0;
let orientRight = 0;
let orientGuessed = 0;
let decoderFixed = 0;
let decoderBroke = 0;
const timings: number[] = [];
const perPhoto: { name: string; cornerErr: number; wrongAuto: number; wrongRef: number }[] = [];

function score(t: Tally, got: readonly Square[], truth: readonly Square[]): number {
  let wrong = 0;
  for (let i = 0; i < 64; i++) if (got[i] !== truth[i]) wrong++;
  t.squares += 64;
  t.correct += 64 - wrong;
  t.boards++;
  if (wrong === 0) t.exact++;
  if (wrong <= 1) t.oneOff++;
  return wrong;
}

for (const name of names) {
  const file = name.replace(/\.[^.]+$/, '') + '.jpg';
  if (!files.has(file)) continue;
  const truth = parsePlacement(name.replace(/\.[^.]+$/, '').split('_')[0]!);
  const raw = jpeg.decode(readFileSync(join(dir, file)), { useTArray: true, maxMemoryUsageInMB: 2048 });
  const ctx = prepare(fromRGBA(raw.data, raw.width, raw.height));
  const s = raw.width / gt[name]!.size[0]!;
  const ref = gt[name]!.corners.map(([x, y]) => [x! * s, y! * s] as Point);
  const side =
    (Math.hypot(ref[1]![0] - ref[0]![0], ref[1]![1] - ref[0]![1]) +
      Math.hypot(ref[2]![0] - ref[1]![0], ref[2]![1] - ref[1]![1])) /
    2;

  // Reference corners: reference order is a8, h8, h1, a1, i.e. orientation 0.
  const r = readPhoto(ctx, net, ref)!;
  const refArg = argmaxBoard(decodeFor(r.gridProbs, 0).probs);
  const refLegal = decodeFor(r.gridProbs, 0).board;
  const wrongRef = score(T.ref, refArg, truth);
  score(T.refLegal, refLegal, truth);

  const a = readPhoto(ctx, net);
  let wrongAuto = 64;
  let ce = Infinity;
  if (!a) {
    detectFail++;
    for (const t of [T.auto, T.autoLegal, T.autoGuess]) {
      t.squares += 64;
      t.boards++;
    }
  } else {
    timings.push(a.timings.detectMs + a.timings.readMs);
    // Match detected corners to reference ones (any cyclic shift), measure error in squares.
    let bestShift = 0;
    for (let k = 0; k < 4; k++) {
      let m = 0;
      for (let i = 0; i < 4; i++) {
        const p = a.corners[(i + k) % 4]!;
        m = Math.max(m, Math.hypot(p[0] - ref[i]![0], p[1] - ref[i]![1]));
      }
      if (m < ce) {
        ce = m;
        bestShift = k;
      }
    }
    ce /= side / 8;
    // Reference corner 0 is a8, and it matched detected corner `bestShift`. Detected corners run
    // clockwise from the photo's top-left, so a8 sits at detected corner k exactly in orientation k.
    const trueO = bestShift as 0 | 1 | 2 | 3;
    const o = a.orientation.orientation;
    if (o === trueO) orientRight++;
    if (a.orientation.guessed) orientGuessed++;
    const arg = argmaxBoard(decodeFor(a.gridProbs, trueO).probs);
    const legal = decodeFor(a.gridProbs, trueO).board;
    wrongAuto = score(T.auto, arg, truth);
    score(T.autoLegal, legal, truth);
    score(T.autoGuess, decodeFor(a.gridProbs, o).board, truth);
    for (let i = 0; i < 64; i++) {
      if (arg[i] !== truth[i] && legal[i] === truth[i]) decoderFixed++;
      if (arg[i] === truth[i] && legal[i] !== truth[i]) decoderBroke++;
      confusion[CLASSES.indexOf(truth[i] ?? '.')]![CLASSES.indexOf(legal[i] ?? '.')]!++;
    }
  }
  cornerErr.push(ce);
  perPhoto.push({ name, cornerErr: ce, wrongAuto, wrongRef });
  if (wrongAuto > 0 || ce > 0.1) console.log(`${name}: corners off by ${ce.toFixed(3)} sq, ${wrongAuto} squares wrong`);
}

const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);
const sorted = [...cornerErr].sort((x, y) => x - y);
const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
const summary = {
  split: which,
  photos: names.length,
  boardFinding: {
    found: names.length - detectFail,
    within01: cornerErr.filter((e) => e < 0.1).length,
    within02: cornerErr.filter((e) => e < 0.2).length,
    medianSquares: q(0.5),
    p90Squares: q(0.9),
    maxSquares: sorted[sorted.length - 1],
  },
  reading: Object.fromEntries(
    Object.entries(T).map(([k, t]) => [
      k,
      {
        squareAccuracy: pct(t.correct, t.squares),
        wrongSquares: t.squares - t.correct,
        boardsExact: t.exact,
        boardsAtMostOneWrong: t.oneOff,
        boards: t.boards,
      },
    ]),
  ),
  decoder: { fixed: decoderFixed, broke: decoderBroke },
  orientation: { right: orientRight, of: names.length - detectFail, flaggedAsGuess: orientGuessed },
  msPerPhotoMedian: [...timings].sort((x, y) => x - y)[Math.floor(timings.length / 2)],
  classes: CLASSES,
  confusion,
  perPhoto,
};
console.log(JSON.stringify({ ...summary, confusion: undefined, perPhoto: undefined }, null, 2));
console.log('confusion (rows = truth, cols = read), order', CLASSES);
confusion.forEach((row, i) => {
  console.log(CLASSES[i], row.map((v) => String(v).padStart(5)).join(''));
});
if (outPath) writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n');

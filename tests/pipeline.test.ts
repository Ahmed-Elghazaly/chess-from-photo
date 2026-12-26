import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { placementToFen } from '../src/chess/position';
import { SAMPLES } from '../src/app/samples';
import { fromRGBA } from '../src/vision/image';
import { Net } from '../src/vision/net';
import { decodeFor, prepare, readPhoto } from '../src/vision/pipeline';

const modelBytes = readFileSync(new URL('../public/models/pieces.bin', import.meta.url));
const net = new Net(modelBytes.buffer.slice(modelBytes.byteOffset, modelBytes.byteOffset + modelBytes.byteLength));

function load(file: string) {
  const raw = jpeg.decode(readFileSync(new URL(`../public/samples/${file}`, import.meta.url)), {
    useTArray: true,
    maxMemoryUsageInMB: 1024,
  });
  return prepare(fromRGBA(raw.data, raw.width, raw.height));
}

const expand = (fen: string) => fen.replace(/\d/g, (n) => '.'.repeat(Number(n))).replace(/\//g, '');

describe('the model file', () => {
  it('matches PyTorch on golden inputs', () => {
    const gold = JSON.parse(readFileSync(new URL('./fixtures/net-golden.json', import.meta.url), 'utf8')) as {
      label: number;
      input: number[];
      logits: number[];
    }[];
    expect(gold.length).toBeGreaterThanOrEqual(3);
    for (const g of gold) {
      const out = net.logits(Float32Array.from(g.input));
      g.logits.forEach((v, i) => {
        expect(out[i]).toBeCloseTo(v, 3);
      });
    }
    expect(net.classes).toBe('.PNBRQKpnbrqk');
  });

  it('rejects files that are not models or are cut short', () => {
    expect(() => new Net(new TextEncoder().encode('nope').buffer)).toThrow(/Not a Boardshot model/);
    const cut = modelBytes.buffer.slice(modelBytes.byteOffset, modelBytes.byteOffset + 4000);
    expect(() => new Net(cut)).toThrow(/parameters/);
    expect(() => net.logits(new Float32Array(10))).toThrow(/Expected/);
  });
});

// The six bundled samples are real photos from the held-out test split.
describe('reading real photos end to end', () => {
  for (const s of SAMPLES) {
    it(`reads "${s.caption}" with at most one square wrong`, () => {
      const r = readPhoto(load(s.file), net)!;
      expect(r).not.toBeNull();
      expect(r.detection!.matched).toBeGreaterThanOrEqual(30);
      expect(r.orientation.orientation).toBe(0);
      const got = expand(placementToFen(decodeFor(r.gridProbs, r.orientation.orientation).board));
      const want = expand(s.fen);
      const wrong = [...Array(64).keys()].filter((i) => got.charAt(i) !== want.charAt(i)).length;
      expect(wrong).toBeLessThanOrEqual(1);
    });
  }

  it('reads with corners the user gives, and turning the board relabels the squares', () => {
    const ctx = load(SAMPLES[0]!.file);
    const auto = readPhoto(ctx, net)!;
    const again = readPhoto(ctx, net, auto.corners)!;
    expect(again.detection).toBeNull();
    expect(Array.from(again.gridProbs)).toEqual(Array.from(auto.gridProbs));
    const turned = placementToFen(decodeFor(auto.gridProbs, 2).board);
    expect(turned).not.toBe(SAMPLES[0]!.fen);
  });
});

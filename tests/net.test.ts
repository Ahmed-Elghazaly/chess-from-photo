import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeModelJson } from '../src/vision/loadModel';
import { Net, softmax } from '../src/vision/net';

const bytes = readFileSync(new URL('../public/models/pieces.bin', import.meta.url));
const buf = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const gold = JSON.parse(readFileSync(new URL('./fixtures/net-golden.json', import.meta.url), 'utf8')) as {
  input: number[];
  logits: number[];
}[];

describe('CNN runtime', () => {
  const simd = new Net(buf());
  const js = new Net(buf(), 'js');

  it('uses the SIMD WebAssembly kernel when it can, and TypeScript when asked', () => {
    expect(simd.backend).toBe('wasm-simd');
    expect(js.backend).toBe('js');
  });

  it('gives the same answers on both backends and matches PyTorch', () => {
    for (const g of gold) {
      const x = Float32Array.from(g.input);
      const a = simd.logits(x);
      const b = js.logits(x);
      for (let i = 0; i < 13; i++) {
        expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(1e-4);
        expect(Math.abs(a[i]! - g.logits[i]!)).toBeLessThan(1e-3);
      }
    }
  });

  it('reads the header and normalises probabilities', () => {
    expect(simd.header.input).toEqual([3, 72, 72]);
    expect(simd.header.square_px).toBe(48);
    const p = simd.probabilities(Float32Array.from(gold[0]!.input));
    expect(p.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 5);
    expect(Array.from(softmax(Float32Array.from([1000, 1000])))).toEqual([0.5, 0.5]);
  });

  it('refuses unknown formats', () => {
    const b = new Uint8Array(buf());
    const len = new DataView(b.buffer).getUint32(4, true);
    const header = new TextDecoder().decode(b.subarray(8, 8 + len)).replace('boardshot-net-1', 'boardshot-net-9');
    const bad = new Uint8Array(b.length);
    bad.set(b);
    bad.set(new TextEncoder().encode(header), 8);
    expect(() => new Net(bad.buffer)).toThrow(/Unknown model format boardshot-net-9/);
  });
});

describe('model as base64 JSON (for hosts that only serve known file types)', () => {
  it('decodes to the same bytes', () => {
    const json = JSON.stringify({ format: 'boardshot-net-1+base64', data: bytes.toString('base64') });
    expect(new Uint8Array(decodeModelJson(json))).toEqual(new Uint8Array(buf()));
    expect(() => decodeModelJson('{"format":"x"}')).toThrow(/Not a Boardshot model/);
  });
});

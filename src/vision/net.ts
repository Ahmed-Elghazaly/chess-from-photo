/**
 * A tiny convolutional-network runtime for the square classifier: 3x3
 * convolutions with ReLU, 2x2 max pooling, global average pooling and a dense
 * layer. That is all the model uses, so no ML framework is shipped; the
 * weights file is 0.3 MB.
 *
 * File format (written by ml/train.py): "BSN1", a little-endian uint32 header
 * length, a JSON header, zero padding to a multiple of 4 bytes, then all
 * float32 parameters in layer order (conv: weights O x I x 3 x 3, then bias;
 * dense: weights O x I, then bias). BatchNorm and the input normalisation are
 * already folded into the convolutions; the per-channel input mean and
 * standard deviation are in the header and applied here (folding them into
 * the first convolution would change what its zero padding means).
 *
 * Activations are kept channel-last (HWC), with weights rearranged at load
 * time to [ky][kx][in][out], so the innermost loop runs over output channels
 * through contiguous memory; that is about twice as fast in JavaScript
 * engines as the textbook plane-by-plane loop.
 */

export type Layer =
  | { type: 'conv3x3_relu'; in: number; out: number }
  | { type: 'maxpool2' }
  | { type: 'global_avg_pool' }
  | { type: 'dense'; in: number; out: number };

export interface NetHeader {
  format: 'boardshot-net-1';
  input: [number, number, number];
  /** Warped-board pixels per square the model was trained at. */
  square_px: number;
  mean: [number, number, number];
  std: [number, number, number];
  classes: string;
  layers: Layer[];
  params: number;
  val_accuracy?: number;
}

import { CONV_WASM_BASE64 } from './kernel/wasm';

interface Tensor {
  c: number;
  h: number;
  w: number;
  data: Float32Array;
}

/** The SIMD convolution kernel (src/vision/kernel/conv.c), with weights copied into its memory once. */
class WasmConv {
  private readonly mem: WebAssembly.Memory;
  private readonly fn: (
    inp: number,
    h: number,
    w: number,
    c: number,
    wt: number,
    b: number,
    o: number,
    out: number,
  ) => void;
  private top = 1 << 16;

  constructor() {
    const bytes = Uint8Array.from(atob(CONV_WASM_BASE64), (ch) => ch.charCodeAt(0));
    const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
    this.mem = inst.exports.memory as WebAssembly.Memory;
    this.fn = inst.exports.conv3x3_relu as WasmConv['fn'];
  }

  /** Copies floats into the module's memory; returns their byte offset. */
  alloc(n: number): number {
    const at = this.top;
    this.top += Math.ceil((n * 4) / 16) * 16;
    const need = this.top - this.mem.buffer.byteLength;
    if (need > 0) this.mem.grow(Math.ceil(need / 65536));
    return at;
  }

  put(at: number, data: Float32Array): void {
    new Float32Array(this.mem.buffer, at, data.length).set(data);
  }

  run(t: Tensor, wAt: number, bAt: number, O: number, inAt: number, outAt: number): Tensor {
    this.put(inAt, t.data);
    this.fn(inAt, t.h, t.w, t.c, wAt, bAt, O, outAt);
    return { c: O, h: t.h, w: t.w, data: new Float32Array(this.mem.buffer, outAt, t.h * t.w * O).slice() };
  }
}

export type Backend = 'wasm-simd' | 'js';

export class Net {
  readonly header: NetHeader;
  private readonly weights: Float32Array[] = [];
  private readonly biases: Float32Array[] = [];
  private wasm: { k: WasmConv; w: number[]; b: number[]; inAt: number; outAt: number } | null = null;

  /** Which convolution code runs: SIMD WebAssembly where the page allows it, otherwise TypeScript. */
  get backend(): Backend {
    return this.wasm ? 'wasm-simd' : 'js';
  }

  constructor(buffer: ArrayBuffer, backend: Backend = 'wasm-simd') {
    const bytes = new Uint8Array(buffer);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'BSN1') throw new Error('Not a Boardshot model file');
    const view = new DataView(buffer);
    const len = view.getUint32(4, true);
    this.header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len))) as NetHeader;
    const format = (this.header as { format: unknown }).format;
    if (format !== 'boardshot-net-1') throw new Error(`Unknown model format ${String(format)}`);
    let offset = 8 + len;
    offset += (4 - (offset % 4)) % 4;
    const params = new Float32Array(buffer.slice(offset));
    if (params.length !== this.header.params) {
      throw new Error(`Model file has ${params.length} parameters, header says ${this.header.params}`);
    }
    let p = 0;
    const take = (n: number) => {
      const a = params.subarray(p, p + n);
      p += n;
      return a;
    };
    for (const l of this.header.layers) {
      if (l.type === 'conv3x3_relu') {
        this.weights.push(toKkio(take(l.out * l.in * 9), l.in, l.out));
        this.biases.push(take(l.out));
      } else if (l.type === 'dense') {
        this.weights.push(take(l.out * l.in));
        this.biases.push(take(l.out));
      }
    }
    if (p !== params.length) throw new Error('Model layers do not use every parameter');
    if (backend !== 'js') this.tryWasm();
  }

  private tryWasm(): void {
    try {
      const k = new WasmConv();
      const convs = this.header.layers.filter((l) => l.type === 'conv3x3_relu');
      if (convs.some((l) => l.out % 4)) return;
      const w: number[] = [];
      const b: number[] = [];
      convs.forEach((_, i) => {
        w.push(k.alloc(this.weights[i]!.length));
        k.put(w[i]!, this.weights[i]!);
        b.push(k.alloc(this.biases[i]!.length));
        k.put(b[i]!, this.biases[i]!);
      });
      // Two activation buffers, each big enough for any layer's input or output.
      const [c, h, wd] = this.header.input;
      let maxSize = c * h * wd;
      let H = h;
      let W = wd;
      for (const l of this.header.layers) {
        if (l.type === 'conv3x3_relu') maxSize = Math.max(maxSize, H * W * l.out);
        if (l.type === 'maxpool2') {
          H = Math.floor(H / 2);
          W = Math.floor(W / 2);
        }
      }
      const inAt = k.alloc(maxSize);
      const outAt = k.alloc(maxSize);
      this.wasm = { k, w, b, inAt, outAt };
    } catch {
      this.wasm = null; // e.g. a Content-Security-Policy without 'wasm-unsafe-eval'
    }
  }

  get classes(): string {
    return this.header.classes;
  }

  /** Raw class scores for one CHW float input of the header's shape. */
  logits(input: Float32Array): Float32Array {
    const [c, h, w] = this.header.input;
    if (input.length !== c * h * w) throw new Error(`Expected ${c * h * w} inputs, got ${input.length}`);
    const hwc = new Float32Array(c * h * w);
    const plane = h * w;
    for (let ch = 0; ch < c; ch++) {
      const m = this.header.mean[ch]!;
      const inv = 1 / this.header.std[ch]!;
      for (let j = 0; j < plane; j++) hwc[j * c + ch] = (input[ch * plane + j]! - m) * inv;
    }
    let t: Tensor = { c, h, w, data: hwc };
    let k = 0;
    for (const l of this.header.layers) {
      if (l.type === 'conv3x3_relu') {
        const wa = this.wasm;
        t = wa
          ? wa.k.run(t, wa.w[k]!, wa.b[k]!, l.out, wa.inAt, wa.outAt)
          : conv3x3Relu(t, this.weights[k]!, this.biases[k]!, l.out);
        k++;
      } else if (l.type === 'maxpool2') t = maxPool2(t);
      else if (l.type === 'global_avg_pool') t = globalAvgPool(t);
      else {
        t = dense(t, this.weights[k]!, this.biases[k]!, l.out);
        k++;
      }
    }
    return t.data;
  }

  probabilities(input: Float32Array): Float32Array {
    return softmax(this.logits(input));
  }
}

export function softmax(z: Float32Array): Float32Array {
  let m = -Infinity;
  for (const v of z) m = Math.max(m, v);
  const out = new Float32Array(z.length);
  let s = 0;
  for (let i = 0; i < z.length; i++) {
    out[i] = Math.exp(z[i]! - m);
    s += out[i]!;
  }
  for (let i = 0; i < z.length; i++) out[i]! /= s;
  return out;
}

/** Torch's [out][in][ky][kx] weights to [ky][kx][in][out]. */
function toKkio(w: Float32Array, inC: number, outC: number): Float32Array {
  const out = new Float32Array(w.length);
  for (let o = 0; o < outC; o++)
    for (let i = 0; i < inC; i++) for (let k = 0; k < 9; k++) out[(k * inC + i) * outC + o] = w[(o * inC + i) * 9 + k]!;
  return out;
}

/** 3x3 convolution, stride 1, zero padding 1, followed by ReLU; HWC in and out. */
function conv3x3Relu(t: Tensor, w: Float32Array, b: Float32Array, O: number): Tensor {
  const { c: C, h: H, w: W, data: inp } = t;
  const out = new Float32Array(H * W * O);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ob = (y * W + x) * O;
      for (let o = 0; o < O; o++) out[ob + o] = b[o]!;
      for (let ky = 0; ky < 3; ky++) {
        const yy = y + ky - 1;
        if (yy < 0 || yy >= H) continue;
        for (let kx = 0; kx < 3; kx++) {
          const xx = x + kx - 1;
          if (xx < 0 || xx >= W) continue;
          const ib = (yy * W + xx) * C;
          const wb = (ky * 3 + kx) * C * O;
          for (let i = 0; i < C; i++) {
            const v = inp[ib + i]!;
            if (v === 0) continue; // after a ReLU about half the inputs are exactly zero
            const wi = wb + i * O;
            for (let o = 0; o < O; o++) out[ob + o]! += v * w[wi + o]!;
          }
        }
      }
      for (let o = 0; o < O; o++) if (out[ob + o]! < 0) out[ob + o] = 0;
    }
  }
  return { c: O, h: H, w: W, data: out };
}

function maxPool2(t: Tensor): Tensor {
  const h = Math.floor(t.h / 2);
  const w = Math.floor(t.w / 2);
  const C = t.c;
  const out = new Float32Array(C * h * w);
  const d = t.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (2 * y * t.w + 2 * x) * C;
      const bq = a + C;
      const cq = a + t.w * C;
      const dq = cq + C;
      const o = (y * w + x) * C;
      for (let ch = 0; ch < C; ch++) out[o + ch] = Math.max(d[a + ch]!, d[bq + ch]!, d[cq + ch]!, d[dq + ch]!);
    }
  }
  return { c: C, h, w, data: out };
}

function globalAvgPool(t: Tensor): Tensor {
  const n = t.h * t.w;
  const C = t.c;
  const out = new Float32Array(C);
  for (let j = 0; j < n; j++) for (let ch = 0; ch < C; ch++) out[ch]! += t.data[j * C + ch]!;
  for (let ch = 0; ch < C; ch++) out[ch]! /= n;
  return { c: C, h: 1, w: 1, data: out };
}

function dense(t: Tensor, w: Float32Array, b: Float32Array, outN: number): Tensor {
  const n = t.data.length;
  const out = new Float32Array(outN);
  for (let o = 0; o < outN; o++) {
    let s = b[o]!;
    for (let i = 0; i < n; i++) s += w[o * n + i]! * t.data[i]!;
    out[o] = s;
  }
  return { c: outN, h: 1, w: 1, data: out };
}

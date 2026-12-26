// 3x3 convolution + ReLU on channel-last (HWC) float tensors, vectorised
// over output channels with WebAssembly SIMD (4 floats per instruction).
//
// Build: scripts/build-kernel.sh (clang 18, wasm32, -msimd128). The compiled
// conv.wasm (embedded in wasm.ts) is committed, so the app builds without
// clang. src/vision/net.ts falls back to the same loop in TypeScript where a
// page may not compile WebAssembly. Both add the products in the same order;
// they differ only in float rounding (TypeScript multiplies in double
// precision), which tests/net.test.ts bounds.
#include <wasm_simd128.h>

// out[y][x][o] = relu(b[o] + sum over ky, kx, i of in[y+ky-1][x+kx-1][i] * w[ky][kx][i][o])
// Zero padding at the borders. O must be a multiple of 4.
__attribute__((export_name("conv3x3_relu")))
void conv3x3_relu(const float *in, int H, int W, int C, const float *w, const float *b, int O, float *out) {
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      float *op = out + (y * W + x) * O;
      for (int o = 0; o < O; o += 4) wasm_v128_store(op + o, wasm_v128_load(b + o));
      for (int ky = 0; ky < 3; ky++) {
        int yy = y + ky - 1;
        if (yy < 0 || yy >= H) continue;
        for (int kx = 0; kx < 3; kx++) {
          int xx = x + kx - 1;
          if (xx < 0 || xx >= W) continue;
          const float *ip = in + (yy * W + xx) * C;
          const float *wp = w + (ky * 3 + kx) * C * O;
          for (int i = 0; i < C; i++) {
            float v = ip[i];
            if (v == 0.0f) continue;
            v128_t vv = wasm_f32x4_splat(v);
            const float *wi = wp + i * O;
            for (int o = 0; o < O; o += 4) {
              v128_t acc = wasm_v128_load(op + o);
              acc = wasm_f32x4_add(acc, wasm_f32x4_mul(vv, wasm_v128_load(wi + o)));
              wasm_v128_store(op + o, acc);
            }
          }
        }
      }
      v128_t zero = wasm_f32x4_splat(0.0f);
      for (int o = 0; o < O; o += 4) wasm_v128_store(op + o, wasm_f32x4_pmax(zero, wasm_v128_load(op + o)));
    }
  }
}

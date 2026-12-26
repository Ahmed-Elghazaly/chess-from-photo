import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __MODEL_FILE__: JSON.stringify('models/pieces.bin') },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Browser-only glue (DOM wiring, canvas drawing, camera, Web Workers) is
      // exercised by the Playwright tests in e2e/; the logic it calls is
      // covered by unit tests, including the whole reading pipeline on real
      // photos and the real Stockfish engine.
      exclude: [
        'src/main.ts',
        'src/env.d.ts',
        'src/app/App.ts',
        'src/app/camera.ts',
        'src/app/photo.ts',
        'src/app/reader.ts',
        'src/vision/worker.ts',
        'src/render/PhotoView.ts',
        'src/render/BoardView.ts',
      ],
      thresholds: { lines: 95, functions: 95, branches: 88, statements: 95 },
    },
  },
});

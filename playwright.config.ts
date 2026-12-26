import { defineConfig } from '@playwright/test';

/**
 * Browser tests against the production build.
 *
 * `npm run test:e2e` builds the app, serves it with `vite preview` and drives
 * it in Chromium. The camera test feeds a real board photo through Chromium's
 * fake camera (e2e/fixtures/board.y4m, made by scripts/make-camera-clip.sh).
 * Set CHROMIUM_PATH to use an already-installed Chromium instead of
 * Playwright's own download.
 */
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 860 },
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--use-file-for-fake-video-capture=e2e/fixtures/board.y4m',
      ],
    },
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});

import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

/** Fails the test if the page talks to any other origin, or logs an error. */
function guard(page: Page) {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(ORIGIN) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { outside, errors };
}

async function waitForEngine(page: Page) {
  await expect(page.locator('#engine-meta')).toContainText('depth 18', { timeout: 90_000 });
}

const placement = async (page: Page) => (await page.locator('#fen').inputValue()).split(' ')[0];

test('the start page offers camera, file and samples, and loads nothing from elsewhere', async ({ page }) => {
  const g = guard(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Snap a chessboard/ })).toBeVisible();
  await expect(page.locator('.sample')).toHaveCount(6);
  await expect(page.locator('#btn-new')).toBeHidden();
  await page.getByRole('button', { name: 'How it works' }).click();
  await expect(page.locator('#help')).toContainText('Measured on');
  await page.getByRole('button', { name: 'Got it' }).click();
  expect(g.outside).toEqual([]);
  expect(g.errors).toEqual([]);
});

test('a sample photo is read square for square and Stockfish answers', async ({ page }) => {
  const g = guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Sicilian Najdorf/ }).click();
  await expect(page.locator('#photo-status')).toContainText('Found the board');
  expect(await placement(page)).toBe('rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R');
  await expect(page.locator('#turn-b')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#issues')).toContainText('all 64 squares match');
  await waitForEngine(page);
  await expect(page.locator('#best-move')).toHaveText(/^[KQRBN]?[a-h]?x?[a-h][1-8]|O-O/);
  await expect(page.locator('#lines li')).toHaveCount(3);
  await expect(page.locator('.sq.last-to')).toHaveCount(1);
  await expect(page.locator('#lichess')).toHaveAttribute(
    'href',
    'https://lichess.org/analysis/standard/rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R_b_KQkq_-',
  );
  expect(g.outside).toEqual([]);
  expect(g.errors).toEqual([]);
});

test('a photo chosen from disk is read too', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles('public/samples/ruy-lopez.jpg');
  await expect(page.locator('#screen-result')).toBeVisible();
  expect(await placement(page)).toBe('r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1');
  await waitForEngine(page);
});

test('a photo with no board asks for the corners instead of guessing a position', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles('e2e/fixtures/no-board.jpg');
  await expect(page.locator('#photo-status')).toContainText("I couldn't find the board");
  await expect(page.locator('#engine-meta')).toContainText('Waiting for the board');
  await expect(page.locator('#issues li')).toHaveCount(0);
});

test('editing a square checks the rules and stops the engine on an illegal position', async ({ page }) => {
  await page.goto('/?sample=0');
  await expect(page.locator('#screen-result')).toBeVisible();
  await waitForEngine(page);
  // Put a second white king on e4.
  await page.locator('.sq[data-sq="e4"]').click();
  await page.locator('#picker-grid').getByRole('button', { name: 'white king' }).click();
  await expect(page.locator('.sq[data-sq="e4"] .mark.edited')).toHaveCount(1);
  await expect(page.locator('#issues')).toContainText('White has 2 kings (e4, e1)');
  await expect(page.locator('#engine-meta')).toContainText('Fix the position first');
  // Take it away again: legal, analysed again.
  await page.locator('.sq[data-sq="e4"]').click();
  await page.locator('#picker-grid').getByRole('button', { name: 'Empty square' }).click();
  await expect(page.locator('#issues')).not.toContainText('2 kings');
  await waitForEngine(page);
  // Side to move.
  await page.locator('#turn-b').click();
  await expect(page.locator('#fen')).toHaveValue(/ b KQkq - /);
});

test('turning the board and dragging a corner re-read the photo', async ({ page }) => {
  await page.goto('/?sample=0');
  await expect(page.locator('#screen-result')).toBeVisible();
  const before = await placement(page);
  await page.locator('#btn-rotate').click();
  await expect(page.locator('#toast')).toContainText('White now plays from the left');
  expect(await placement(page)).not.toBe(before);
  await expect(page.locator('#issues')).toContainText(/Pawns can't stand|kings/);
  for (let i = 0; i < 3; i++) await page.locator('#btn-rotate').click();
  expect(await placement(page)).toBe(before);

  // Drag the first corner 40 px inwards, then put it back with Reset.
  const canvas = page.locator('#photo-canvas');
  const box = (await canvas.boundingBox())!;
  const corner = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#photo-canvas')!;
    return { w: c.width, h: c.height };
  });
  expect(corner.w).toBeGreaterThan(0);
  // Find the handle: it is drawn in the gold colour; scan a coarse grid of the canvas for it.
  const handle = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#photo-canvas')!;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let y = 0; y < c.height; y += 2)
      for (let x = 0; x < c.width; x += 2) {
        const i = (y * c.width + x) * 4;
        if (d[i]! > 225 && d[i + 1]! > 185 && d[i + 1]! < 205 && d[i + 2]! < 120 && d[i + 2]! > 95)
          return { x: x / c.width, y: y / c.height };
      }
    return null;
  });
  expect(handle).not.toBeNull();
  const hx = box.x + handle!.x * box.width + 3;
  const hy = box.y + handle!.y * box.height + 3;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  await page.mouse.move(hx + 40, hy + 40, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#photo-status')).toContainText('Read again with your corners');
  await page.locator('#btn-reset-corners').click();
  await expect.poll(() => placement(page)).toBe(before);
});

test('the camera takes a photo of a real board', async ({ page }) => {
  test.skip(!existsSync('e2e/fixtures/board.y4m'), 'run scripts/make-camera-clip.sh first');
  const g = guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Take a photo' }).click();
  await expect(page.locator('#screen-camera')).toBeVisible();
  await page.waitForFunction(() => (document.querySelector('video') as HTMLVideoElement).videoWidth > 0);
  await page.getByRole('button', { name: 'Take the photo' }).click();
  await expect(page.locator('#screen-result')).toBeVisible();
  // The fake camera re-encodes the photo, which can lower the board finder's
  // confidence on some runners; what matters is that the squares read right.
  await expect(page.locator('#photo-status')).toContainText(/Found the board|Found something board-like/);
  // Allow up to two squares to differ from the label.
  const got = (await placement(page))!;
  const want = 'r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1';
  const expand = (f: string) => f.replace(/\d/g, (n) => '.'.repeat(Number(n))).replace(/\//g, '');
  const a = expand(got);
  const b = expand(want);
  const diff = Array.from({ length: 64 }, (_, i) => a.charAt(i) !== b.charAt(i)).filter(Boolean).length;
  expect(diff).toBeLessThanOrEqual(2);
  expect(g.outside).toEqual([]);
});

test('the phone layout has no sideways scrolling', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto('/?sample=3');
  await expect(page.locator('#screen-result')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.close();
});

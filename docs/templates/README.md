# Boardshot

**Photograph a real chessboard. Get the position and the best move.** Boardshot finds the board in the photo, reads all 64 squares with a small neural network, checks the position is legal, and asks Stockfish 19 for the strongest move, drawn as an arrow on your own photo. Everything runs in the browser; the photo never leaves your device.

![Boardshot reading a photo of a Sicilian Najdorf: the photo with the board outline and the best move as an arrow, the digital board, Stockfish's three lines and an evaluation bar](docs/images/hero.jpg)

**Measured, not guessed.** On {{PHOTOS}} real photos it never trained on, it found every board, read **{{RIGHT}} of {{SQUARES}} squares** correctly ({{SQ_ACC}} %) and got **{{EXACT}} of {{PHOTOS}} boards exactly right**. On {{ORIENT}} of them it also guessed White's side right by itself; the other {{ORIENT_MISS}} need one tap on "Turn board". [How that was measured](docs/ACCURACY.md), and what it doesn't show.

|                                                                                  |                                                                                           |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| ![Phone layout: the photo zoomed to the board, then the digital board](docs/images/phone.jpg) | ![Start screen with camera, file and six held-out sample photos](docs/images/start.jpg) |
| ![Correcting a square with the piece picker](docs/images/picker.jpg)              | ![An illegal reading: two white kings, flagged before the engine runs](docs/images/illegal.jpg) |

**Try it:** [preview page]({{ARTIFACT_URL}}) (sample photos and your own files; framed pages can't use the camera) · run it locally for the camera (below) · or deploy your own copy to GitHub Pages with the included workflow and use it on your phone.

---

## Contents

- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [How it works, in one minute](#how-it-works-in-one-minute)
- [How well it works](#how-well-it-works)
- [Engineering highlights](#engineering-highlights)
- [Tech stack and why](#tech-stack-and-why)
- [Project layout](#project-layout)
- [Scripts](#scripts)
- [Testing](#testing)
- [Browser support and graceful failure](#browser-support-and-graceful-failure)
- [Accessibility](#accessibility)
- [Performance](#performance)
- [Privacy](#privacy)
- [Limitations and ideas](#limitations-and-ideas)
- [Licence](#licence)

Deep dives: [Architecture](docs/ARCHITECTURE.md) · [Finding the board](docs/BOARD-DETECTION.md) · [Reading the pieces](docs/PIECES.md) · [Accuracy](docs/ACCURACY.md) · [Privacy](docs/PRIVACY.md) · [Training tools](ml/README.md)

---

## What it does

- **Three ways in.** Take a photo with the camera, choose one from your device, or drop or paste one onto the page. Six real sample photos are built in.
- **Finds the board by itself**, even with pieces hiding corners, and lets you drag any corner (with a magnifier) if it's off. The squares are read again when you let go.
- **Reads every square** and marks the ones it is less sure of in orange, so you know where to look. Tap a square to fix it.
- **Keeps the position legal.** If the best guess breaks a rule (two white kings, a pawn on the back rank, more queens than possible), it picks the most likely legal position instead and marks what it changed in blue.
- **Checks before it analyses**: the side not to move can't be in check, castling needs the king and rook at home, en passant needs a pawn that just moved two squares, and more. Each problem is explained and its squares outlined in red.
- **Best move from Stockfish 19**, as an arrow drawn in your photo's own perspective and on the digital board, with the top three lines in algebraic notation and an evaluation bar. Checkmate and stalemate are recognised without asking the engine.
- **You set what a photo can't show**: whose turn it is, castling rights and en passant. The board can be turned if White's side was guessed wrong.
- **Copy the FEN** or open the position in Lichess.

## Quick start

```sh
npm install
npm run dev        # http://localhost:5173
```

Node 20.19 or newer (see `.nvmrc`). The camera needs `localhost` or https; to use it on a phone, deploy to GitHub Pages (the workflow in `.github/workflows/pages.yml` does it on every push to `main`) or serve the build over https on your network.

## How it works, in one minute

1. **Find the board** (no learning): points where four squares meet are saddle points of image intensity. A lattice is grown through them with a homography, the 8 × 8 window placed where the squares alternate most consistently, and the corners refined at double resolution. [More](docs/BOARD-DETECTION.md)
2. **Straighten it**: a perspective warp, sampled trilinearly from an image pyramid, gives 48 px per square.
3. **Read 64 squares**: a 209 k-parameter CNN, trained on real photos and run by a 2 kB WebAssembly SIMD kernel, gives 13 probabilities per square. [More](docs/PIECES.md)
4. **Apply the rules**: the most probable position with one king a side and possible material; then validation of check, castling and en passant.
5. **Ask Stockfish**: the 1.8 MB WebAssembly build in its own worker, over UCI, to depth 18.

## How well it works

Measured with `npm run evaluate` on the **{{PHOTOS}} test photos**, held out by whole recording session (so no test photo has a near-copy one move away in training, though common positions such as the opening recur), through the app's own TypeScript code with the board found automatically:

| | |
| --- | --- |
| Boards found | {{FOUND}} of {{PHOTOS}} |
| Corner error, median / worst | {{CE_MED}} / {{CE_MAX}} of a square |
| Squares right, network alone | {{SQ_RAW}} % |
| Squares right, after the rules | **{{SQ_ACC}} %** ({{WRONG}} wrong of {{SQUARES}}) |
| Boards exactly right | **{{EXACT}} of {{PHOTOS}}** |
| Boards with at most one square wrong | {{ONEOFF}} of {{PHOTOS}} |
| White's side guessed right | {{ORIENT}} of {{PHOTOS}} (the {{ORIENT_MISS}} misses are one unusual endgame session; see below) |
| Boards exactly right before you touch anything | {{EXACT_GUESS}} of {{PHOTOS}} |
| Time per photo (Node, one core) | {{TIME}} s |

The orientation misses all come from one recording session of composed endgames in which White's king stands on Black's back rank and Black's on White's, the opposite of what the pawn-and-king clue expects; the app flips them with full confidence, which is the honest weak spot of that heuristic.

All 500 photos in the dataset show one vinyl board and one plastic Staunton set, shot from above indoors. These numbers say how well it reads that kind of photo; other sets, angles and light will need more corrections. The full breakdown, confusion matrix and method are in [docs/ACCURACY.md](docs/ACCURACY.md).

## Engineering highlights

- **The accuracy is measured honestly.** The test split is by EXIF recording session, so near-identical neighbouring photos can't leak between training and test. The test set was used once, at the end. Board corners for scoring come from an independent registration of the dataset's own crops.
- **Label errors found and fixed.** 11 of the dataset's 500 crops were a quarter-turn off their labels; a light/dark-square check found them and piece texture fixed them before training.
- **One geometry for training and app.** The NumPy training pipeline and the TypeScript app share the same pyramid, trilinear level blending and bilinear sampling, checked against each other in a test to 2 × 10⁻³ grey levels.
- **No ML framework shipped.** A 200-line TypeScript runtime plus a hand-written WebAssembly SIMD convolution reads all 64 squares in about 0.4 s, nine times faster than plain TypeScript, with an automatic TypeScript fallback, both verified against PyTorch.
- **Chess rules as error correction.** An exact search over king placements and greedy material repair fixes misreadings the network can't see from one square; on the test photos it fixed {{FIXED}} squares and broke {{BROKE}}.
- **A move generator verified by perft** on seven standard positions (1.2 million nodes) checks positions and writes the engine's moves in correct algebraic notation.
- **Stockfish crash-proofing.** Stockfish's WebAssembly build exits on an illegal position. Validation catches those first; if one slips through, the wrapper turns the crash into a message, and a plain-JavaScript engine takes over where WebAssembly isn't allowed.
- **The arrow lives in the photo.** The best move is drawn in board coordinates and mapped through the homography, so it lies flat on the real board.

## Tech stack and why

| | Why |
| --- | --- |
| TypeScript (strict), Vite 8, no framework | A handful of screens; plain DOM keeps the bundle at about 40 kB gzipped. |
| Canvas 2D | The photo overlay: grid, labels, perspective arrow, draggable corners and magnifier. |
| Web Workers | Board finding and the network run off the main thread; Stockfish runs in its own worker. |
| WebAssembly SIMD (C, clang) | The convolution kernel: 2 kB, ten times faster than JavaScript. |
| Stockfish 19 lite (npm `stockfish`, GPL-3.0) | Strongest open engine; the single-threaded build needs no cross-origin isolation. |
| PyTorch, NumPy, OpenCV (offline only) | Training and building the dataset; nothing of them ships. |
| Vitest, Playwright | Unit tests including real photos and the real engine; browser tests including a real photo through a fake camera. |

## Project layout

```
src/chess/     position & FEN, move generation, SAN, validation, legal decoding
src/vision/    image maths, homographies, board detection, warp, CNN runtime + SIMD kernel, pipeline, worker
src/engine/    Stockfish wrapper, UCI parsing
src/render/    photo overlay, digital board, piece SVGs
src/app/       page wiring, camera, photo loading, samples, measured accuracy
public/        piece model (0.84 MB), six sample photos
ml/            Python tools that built the dataset and trained the model; derived corners and split
scripts/       accuracy evaluation, kernel build, camera clip for tests
tests/ e2e/    Vitest unit tests; Playwright browser tests
docs/          architecture, detection, pieces, accuracy, privacy, screenshots
```

## Scripts

| Command | What |
| --- | --- |
| `npm run dev` | Dev server. |
| `npm run build` | Production build in `dist/`, with the page's Content-Security-Policy. |
| `npm run build:artifact` | Build for a sandboxed host frame in `dist-artifact/` (relative paths, unminified, the host's own CSP). |
| `npm run check` | Types, lint, formatting, unit tests with coverage thresholds. What CI runs. |
| `npm run test:e2e` | Playwright tests against the production build (run `./scripts/make-camera-clip.sh` first; needs ffmpeg). |
| `npm run evaluate -- …` | Accuracy on a split of the dataset; see [ml/README.md](ml/README.md). |
| `./scripts/build-kernel.sh` | Rebuild the WebAssembly kernel (needs clang). |

## Testing

- **{{UNIT}} unit tests** (Vitest), {{COVERAGE}} % line coverage of the logic. Highlights: perft on seven positions; SAN edge cases; every validation rule; the legal decoder; homography fitting; the TypeScript warp against the Python one; the CNN against PyTorch on both backends; board detection on rendered boards with perspective and hidden corner rows; orientation for all four turns; the real Stockfish in Node, including its crash on an illegal position; and **the whole pipeline on the six real sample photos**.
- **{{E2E}} browser tests** (Playwright, Chromium): samples read square for square, a file upload, editing and the rules, turning the board, dragging a corner, the phone layout, and **a real board photo fed through Chromium's fake camera**. Every test fails if the page contacts any other origin.

## Browser support and graceful failure

Recent Chrome, Edge, Firefox and Safari. Tested in Chromium only (headless, Linux).

- **No camera, or camera refused** (and in framed previews): a plain explanation; file, drop, paste and samples still work.
- **Board not found**: the four corners are placed in the middle and the app asks you to drag them onto the board.
- **WebAssembly not allowed**: the network falls back to TypeScript and the engine to Stockfish's JavaScript build (slower, depth 14).
- **Workers not allowed**: the reader runs on the main thread.
- **An image the browser can't decode** (such as HEIC outside Safari): says so and suggests JPEG.

## Accessibility

- Every square is a button with a label such as "e4: white knight, less sure (71 %). Change"; the piece picker is a native dialog.
- Engine results are announced politely; status messages use `role="status"`.
- Keyboard: everything is reachable with Tab; visible focus rings.
- Colour marks (orange, blue, violet) are always explained in text too.
- Animations are reduced under `prefers-reduced-motion`.

## Performance

- Board finding: about 0.5 s; reading 64 squares: about 0.4 s (Node, one core; phones are slower).
- First load: about 40 kB of gzipped code, the 0.84 MB model and, when analysis starts, the 1.2 MB (gzipped) engine.
- Analysis to depth 18 usually takes one to three seconds; lines update as the engine deepens.

## Privacy

There is no server. The photo, the model and the engine all stay in the tab, and a Content-Security-Policy blocks connections to any other origin. Details in [docs/PRIVACY.md](docs/PRIVACY.md).

## Limitations and ideas

- **One piece set.** The model has only seen one plastic Staunton set on one vinyl board. Photographing your own set and labelling a few dozen positions (the app's own correction screen could export them) would adapt it; that is the most valuable next step.
- **From above.** Angled photos are geometrically supported, but tall pieces then hide their neighbours, and the training photos are all top-down.
- **Whose turn, castling and en passant** can't be seen in a photo; the app asks.
- **Ideas:** live detection in the camera preview; reading a sequence of photos as a game (PGN); quantised weights for a smaller model.

## Licence

MIT for Boardshot's own code (see [LICENSE](LICENSE)). Stockfish is GPL-3.0 and is shipped as separate, unmodified files; the sample photos and training data are MIT, from samryan18/chess-dataset. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

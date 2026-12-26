# Architecture

```
photo (camera / file / drop / paste)
  │  createImageBitmap, EXIF rotation, scaled to 2048 px          src/app/photo.ts
  ▼
Web Worker                                                        src/vision/worker.ts
  │  1. find the board: X-corners → lattice → 8×8 window         src/vision/detect.ts
  │  2. warp it flat through a homography, from an image pyramid  src/vision/{homography,image,warp}.ts
  │  3. classify 64 crops with a small CNN                        src/vision/{net,recognize}.ts
  │  4. guess which side is White's                               src/vision/orientation.ts
  ▼
page                                                              src/app/App.ts
  │  5. most likely legal position from the 64 × 13 probabilities src/chess/decode.ts
  │  6. validate (kings, check, castling, en passant …)           src/chess/validate.ts
  │  7. user fixes squares, side to move, castling                src/render/BoardView.ts, PhotoView.ts
  ▼
Stockfish 19 lite (WebAssembly, its own Worker), UCI over text    src/engine/{Engine,uci}.ts
  │  3 lines to depth 18, SAN from our own move generator         src/chess/{movegen,notation}.ts
  ▼
best move as arrows on the photo (in its perspective) and on the board, evaluation bar
```

## Design choices

**No ML framework in the browser.** The classifier is ten layers of 3 × 3 convolutions, pooling and one dense layer. `src/vision/net.ts` runs exactly that in about 200 lines of TypeScript, channel-last so the inner loop is contiguous, and skips the zeros ReLU leaves behind. A test checks its outputs against PyTorch's to 10⁻³ (`tests/pipeline.test.ts`). The whole app, model included, is under 3 MB.

**Training and the app share one geometry.** A classifier only works on images made the way it was trained. `ml/dataset.py` and `src/vision/{image,warp}.ts` implement the same pyramid, level choice and bilinear sampling (pixel centres at half-integers, edge clamping); `tests/vision.test.ts` compares the TypeScript warp with a NumPy one to 2 × 10⁻³ grey levels at two pyramid levels.

**Detection is classical, recognition is learned.** Finding a checkerboard is geometry: a learned detector would need far more labelled photos than exist here and would be harder to trust. Telling a bishop from a pawn from above is pattern recognition, which is what a CNN is for.

**Rules repair the reading.** The classifier never sees the whole board, but chess has hard rules. `decode.ts` chooses the most probable labelling that has one king per side, no pawns on the back ranks, at most 8 pawns and 16 pieces per side, and no more promoted pieces than missing pawns. The king step is exact (all square pairs); the counting steps are greedy. On the 107 test photos it fixed 29 squares and broke none ([ACCURACY.md](ACCURACY.md)).

**Validate before Stockfish.** Stockfish assumes a legal position. Given one where the side not to move is in check, the WebAssembly build prints `CRITICAL ERROR … Unsupported position` and exits, which a test reproduces (`tests/engine-failure.test.ts`). `validate.ts` catches those first, and the engine wrapper turns the crash into a readable error as a backstop.

**Our own move generator.** It checks positions (attacks, check, checkmate and stalemate without asking the engine) and writes the engine's UCI moves as SAN with correct disambiguation. It is verified by perft on seven standard positions, 1.2 million leaf nodes in all (`tests/movegen.test.ts`).

**Single-threaded engine.** The multi-threaded Stockfish builds need `SharedArrayBuffer`, so cross-origin-isolation headers that static hosts and framed previews can't set. The lite single-threaded build is 1.8 MB, works everywhere and is far stronger than any human.

**Orientation from two clues.** Square colours decide between two of the four quarter-turns (a1 is dark); pawn and king ranks pick between the other two (`orientation.ts`). The user can always turn the board.

## Files

| Path | What |
| --- | --- |
| `src/chess/` | position/FEN, move generation, SAN, validation, legal decoding |
| `src/vision/` | image maths, homographies, board detection, warp, CNN runtime, pipeline, worker |
| `src/engine/` | Stockfish wrapper and UCI parsing |
| `src/render/` | photo overlay with draggable corners, digital board, piece SVGs |
| `src/app/` | page wiring, camera, photo loading, samples, measured accuracy |
| `ml/` | Python tools that built the dataset and trained the model |
| `scripts/evaluate.ts` | the accuracy measurement, through the app's own code |
| `tests/`, `e2e/` | Vitest unit tests; Playwright browser tests |

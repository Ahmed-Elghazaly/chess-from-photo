# Third-party notices

Boardshot's own code is MIT-licensed (see [LICENSE](LICENSE)). It ships with, or was built from, the following work by others.

## Stockfish 19, via Stockfish.js (`stockfish` 19.0.2 on npm)

- **What:** the chess engine that finds the best move. The app uses the "lite, single-threaded" WebAssembly build, `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` (1.8 MB), which needs no cross-origin isolation.
- **Licence:** GNU General Public License v3.0. Stockfish is copyright the Stockfish developers (see the AUTHORS file in the Stockfish repository); the WebAssembly port is by Nathan Rugg and contributors (Chess.com), with work from niklasf, hi-ogawa, linrock, sscg13 and Lichess.
- **Where:** installed from npm. `vite.config.ts` copies the two engine files unchanged from `node_modules/stockfish/bin/` into the build at `engine/`, together with the licence text as `engine/COPYING.txt`.
- **How it is used:** the engine runs as a separate program in its own Web Worker. The app sends it plain-text UCI commands (`position fen …`, `go depth 18`) and reads its text replies; no engine code is compiled into or linked with the app's own code.
- **Source code:** the corresponding source for exactly these binaries is the Stockfish.js repository at tag `v19.0.2`, <https://github.com/nmrugg/stockfish.js/tree/v19.0.2> (engine sources under `src/`, build script `build.js`), and upstream Stockfish at <https://github.com/official-stockfish/Stockfish>. If you redistribute Boardshot's build, you redistribute these GPL files, and the GPL's terms apply to them.

## Chess board photos: samryan18/chess-dataset

- **What:** 500 photos of a real chessboard, each labelled with its position, by Samuel Ryan, Mukund Venkateswaran, Kurt Convey and Michael Deng (2019). <https://github.com/samryan18/chess-dataset>
- **Licence:** MIT. Copyright (c) 2019 Samuel Ryan, Mukund Venkateswaran, Kurt Convey, Michael Deng.
- **Where:** six of the photos, resized to 2048 px, are bundled as the demo samples in `public/samples/`. The piece classifier (`public/models/pieces.bin`) was trained on 334 of the photos; `ml/data/corners.json` (board corners) and `ml/data/split.json` (train/val/test split) were derived from all 500.

The licence text, as it appears in that repository:

> Copyright 2019 Samuel Ryan, Mukund Venkateswaran, Kurt Convey, Michael Deng
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Published methods and numbers

- **Perft node counts** in `tests/movegen.test.ts` are the standard published values (Chess Programming Wiki, "Perft Results").
- **Normalised DLT** for homographies follows Hartley, "In defense of the eight-point algorithm" (1997); the implementation is original.
- **Evaluation bar curve:** the logistic constant 0.00368208 is the one Lichess publishes for turning centipawns into win chances.
- **Chess pieces** on the digital board are an original SVG set drawn for this project.

## Development tools

Vite, TypeScript, Vitest, Playwright, ESLint, typescript-eslint, Prettier, tsx and jpeg-js (used by the accuracy evaluation and tests to decode JPEGs in Node) are used to build and test the project and are not shipped. The Python training tools in `ml/` use PyTorch, NumPy, Pillow and OpenCV; none of them ship either. Their licences are in their packages.

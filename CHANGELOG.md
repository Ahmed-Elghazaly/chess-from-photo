# Changelog

## 1.0.0 (2026-12-20)

- Finds the board in a photo with an X-corner lattice detector, no learning involved, and lets you drag the corners with a magnifier.
- Reads all 64 squares with a small CNN trained on real photos, run by a dependency-free TypeScript runtime in a Web Worker.
- Repairs readings that break the rules of chess (kings, back-rank pawns, impossible promotions) by picking the most likely legal position, and shows what it changed.
- Validates the position before analysis (side not to move in check, castling rights, en passant, triple check) with legal-move generation verified by perft.
- Stockfish 19 (lite, WebAssembly) shows the best move as arrows on the photo and the board, three lines, and an evaluation bar.
- Camera, file picker, drag-and-drop and paste; six held-out sample photos that compare the reading with the dataset's label.
- Accuracy measured on 107 held-out photos through the app's own code (docs/ACCURACY.md).

/**
 * Sample photos bundled for the demo (public/samples/). All six come from the
 * held-out test split of the dataset (see docs/ACCURACY.md), so the model
 * never saw them, or any photo from the same recording session, in training.
 * They were picked for variety of position, before the final model was
 * evaluated, not for how well they read.
 */
export interface Sample {
  file: string;
  caption: string;
  /** The dataset's label: piece placement only. */
  fen: string;
  /** Whose turn it is, where the game makes it certain; otherwise White. */
  turn: 'w' | 'b';
}

export const SAMPLES: Sample[] = [
  {
    file: 'opening-start.jpg',
    caption: 'Starting position',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
    turn: 'w',
  },
  {
    file: 'najdorf.jpg',
    caption: 'Sicilian Najdorf, 6.Be3',
    fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R',
    turn: 'b',
  },
  {
    file: 'ruy-lopez.jpg',
    caption: 'Ruy Lopez, after castling',
    fen: 'r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1',
    turn: 'w',
  },
  {
    file: 'middlegame.jpg',
    caption: 'A crowded middlegame',
    fen: 'r2r2k1/ppq1b1pp/2n1bp2/2pnp3/P1N5/2PP2P1/1P1N1PBP/R1BQR1K1',
    turn: 'w',
  },
  {
    file: 'bishops-endgame.jpg',
    caption: 'Minor-piece endgame',
    fen: '6k1/1p2b2p/2n2p2/2p5/p4B1N/2P3P1/1P4BP/3b2K1',
    turn: 'w',
  },
  { file: 'few-pieces.jpg', caption: 'Few pieces, grey floor', fen: '1B2b3/Kp6/8/8/4k3/8/8/8', turn: 'w' },
];

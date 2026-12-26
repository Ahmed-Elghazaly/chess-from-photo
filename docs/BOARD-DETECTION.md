# Finding the board

`src/vision/detect.ts` takes a photo and returns the four outer corners of the 8 × 8 playing area. There is no learning in it, just geometry, so every step can be tested and explained.

## 1. X-corners

A chessboard's most distinctive feature is the point where four squares meet: light, dark, light, dark around a point. In intensity that's a saddle, so on a blurred grey copy of the photo (about 800 px on the long side, σ = 1.6 px) the detector computes

```
saddle(x, y) = Ixy² − Ixx · Iyy        (minus the Hessian determinant)
```

which is positive at saddles, zero along edges and negative at blobs, and is the same for a board at any rotation. Local maxima are kept if they pass a **ring test**: on a circle of radius 4.5 px around the point, intensity must cross its mean exactly four times, and opposite sides of the circle must match (light faces light) while quarter-turns differ. That rejects edges, wood grain, T-junctions at the board's border and most of the letters printed beside it. Each survivor is moved to sub-pixel accuracy with a least-squares quadric fit to its 5 × 5 neighbourhood.

## 2. Growing a lattice

The X-corners of a flat board lie on a projective grid: integer lattice points (u, v) mapped into the photo by a homography H. The detector tries seeds made of a point, two of its nearest neighbours at a plausible angle, and the point that completes the parallelogram. From each seed it repeatedly:

1. predicts every lattice point next to the ones it has, through the current H;
2. takes the nearest X-corner within 0.28 of a cell of the prediction;
3. refits H to all matched points by normalised DLT (Hartley's normalisation, smallest eigenvector of AᵀA by Jacobi rotations).

Refitting after every pass lets the grid follow strong perspective. Growth is capped at 10 × 10 points; the seed whose lattice has the most points (then the smallest residual) wins.

## 3. Placing the 8 × 8 window

A full board has 7 × 7 inner corners, but the lattice may have fewer (pieces stand on some corners) or more (points on the printed border line up with it). For every placement of a 7 × 7 window that fits the lattice, the detector samples each of the 64 squares near its corners, where pieces rarely stand, takes a trimmed mean, and scores how consistently the squares alternate light/dark. A one-square shift swaps a real rank for a plain border strip and scores lower. `tests/detect.test.ts` checks this on a rendered board whose second and seventh lines of corners are completely hidden.

## 4. Refining and extrapolating

The matched corners inside the chosen window are re-found on the next finer pyramid level (twice the resolution), with the same quadric fit, and a final homography is fitted to them alone. The four outer corners are that homography at lattice points (u₀ − 1, v₀ − 1) … (u₀ + 7, v₀ + 7).

## How well it works

On the 107 held-out test photos (see [ACCURACY.md](ACCURACY.md)) and the 334 training photos, every board was found. The table in ACCURACY.md gives the corner error against reference corners. The detector's thresholds were tuned on the training photos only.

The reference corners themselves come from registering the dataset authors' own top-down crops back onto each photo (`ml/register.py`), checked by eye on overlays and by a light/dark square test on all 500.

## When it fails

- **Steep angles**: the ring radius is fixed in pixels, so squares that are very small or squashed in the photo give fewer X-corners.
- **Boards with no contrast between squares**, or glare that washes a region out.
- **Boards with checkered borders or other grids around them** could line up with the lattice; the window placement usually rejects them, but not always.

The app then says it isn't sure, and you drag the corners (a magnifier follows your finger). Everything after that uses your corners.

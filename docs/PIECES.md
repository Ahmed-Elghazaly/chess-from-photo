# Reading the pieces

Once the board is found, every square becomes a small picture and a neural network decides what is on it: empty, or one of the twelve pieces.

## From photo to 64 crops

1. The photo is scaled so its long side is 2048 px (`src/app/photo.ts`) and an image pyramid is built by averaging 2 × 2 blocks (`src/vision/image.ts`).
2. The four corners give a homography from board coordinates (0 to 8 squares) to the photo. The board is warped to **48 px per square** plus a quarter-square margin (`src/vision/warp.ts`).
3. Sampling is **trilinear**: the warp reads from the two pyramid levels around the board's scale and blends them by how far between them it falls, so the crops change smoothly with the board's size in the photo instead of jumping where a hard choice of level would switch.
4. Each crop is **72 × 72 px, 1.5 squares wide**, centred on its square. Pieces photographed slightly off-centre lean outwards, and the extra quarter square on each side keeps their tops in the picture.

`ml/dataset.py` does exactly the same in NumPy for training, and `tests/vision.test.ts` checks the two agree.

## The network

| Layer | Output |
| --- | --- |
| input, normalised per channel | 72 × 72 × 3 |
| conv 3 × 3, 16 + BN + ReLU, max-pool 2 | 36 × 36 × 16 |
| conv 32, conv 32, max-pool 2 | 18 × 18 × 32 |
| conv 64, conv 64, max-pool 2 | 9 × 9 × 64 |
| conv 96, conv 96 | 9 × 9 × 96 |
| global average pool, dropout 0.3, dense 13 | 13 |

209,453 parameters, 0.84 MB as float32, about 49 million multiply-adds per square. BatchNorm is folded into the convolutions at export (`ml/train.py`).

### Running it in the browser

`src/vision/net.ts` reads the model file and runs it with no ML framework. The convolutions, almost all of the work, run in a **2 kB WebAssembly SIMD kernel** written in C (`src/vision/kernel/conv.c`, built with clang by `scripts/build-kernel.sh`): channel-last tensors, four output channels per instruction, and zero inputs (half of them, after a ReLU) skipped. All 64 squares take about 0.4 s in Node on one core, against 3.6 s for the same loop in plain TypeScript. Where a page may not compile WebAssembly, the TypeScript loop runs instead; `tests/net.test.ts` checks both backends agree to 10⁻⁴ and match PyTorch's outputs to 10⁻³.

## Training

**Data.** [samryan18/chess-dataset](https://github.com/samryan18/chess-dataset) (MIT): 500 real photos of one board and one plastic Staunton set, shot from above in 2019 across two days and two floors, each labelled with its position.

**Reference corners.** The dataset also has the authors' own top-down warp of each photo. `ml/register.py` registers that warp back onto the photo (SIFT features, RANSAC homography) to get the board's corners in the photo. Checks found **11 photos whose warp was a quarter-turn off its label**: their empty "dark" squares came out lighter than the "light" ones. `ml/fix_rotation.py` turned those corners using piece texture to pick the right quarter-turn, and `ml/check_180.py` confirmed no photo was half a turn off. Without this the model would have trained on 11 × 64 wrongly labelled squares.

**Split by session, not by photo.** The photos were taken move by move, so neighbouring photos differ by one piece. A random split would put near-copies in both training and test sets and inflate the score. `ml/split.py` sorts photos by EXIF capture time, starts a new segment after any pause over 90 seconds (18 segments: games and set-ups), and assigns whole segments: **334 training, 59 validation, 107 test photos**.

**Augmentation.** Each training crop is taken from a 2.5-square crop and randomly turned by quarter-turns and up to ±12°, mirrored, scaled ±12 %, shifted ±3 px, blurred, shrunk and re-enlarged (low resolution), and changed in brightness, contrast, saturation, white balance and gamma, with added noise. Every training photo is also used at a second, random working size between 1300 and 3000 px, so the model sees boards at many pixel scales. Every piece square is used each epoch, with an equal number of randomly chosen empty squares.

**Optimisation.** AdamW, one-cycle learning rate up to 3 × 10⁻³, label smoothing 0.05, batch 128. The epoch with the best validation accuracy is kept. The test photos are never used for any choice.

**What was tried**, all judged on the 59 validation photos with reference corners, before rules:

| Model | Validation squares right |
| --- | --- |
| 32 px per square, one size per photo | 98.89 % |
| 48 px per square | 99.36 % |
| 48 px, trilinear sampling, a second random size per photo | **99.95 %** (2 wrong of 3,776) |

The first model confused kings with queens most: from above, the cross and the crown are a few pixels each. More pixels per square helped; trilinear sampling and the second size together helped most, but were added at once, so their separate effects weren't measured. The numbers in [ACCURACY.md](ACCURACY.md) are for the final model, measured once on the test photos.

## From probabilities to a position

The network gives 13 probabilities per square. `src/chess/decode.ts` picks the most likely position that obeys the rules of material: one king per side (the pair of squares that costs least, found exactly over all 64 × 63 pairs), no pawns on the back ranks, at most 8 pawns and 16 pieces per side, and no more promoted pieces than missing pawns (greedy, cheapest change first). The app marks squares it changed in blue and squares under 90 % confidence in orange, so the user knows where to look.

## Limits

All 500 photos show **the same board and the same piece set**, from above, in indoor light. The test photos are new games and sessions but not new equipment. On other sets (wooden pieces, different shapes, other colours) expect more corrections. More varied training data is the obvious next step.

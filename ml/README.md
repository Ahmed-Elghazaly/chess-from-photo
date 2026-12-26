# Training the piece reader

Everything here is offline tooling. The app only ships its result,
`public/models/pieces.bin`, and runs it with its own TypeScript runtime
(`src/vision/net.ts`).

## Data

[samryan18/chess-dataset](https://github.com/samryan18/chess-dataset) (MIT):
500 real photos (6000 × 4000, Nikon, shot from above) of one roll-up vinyl
board and one plastic Staunton set, each labelled with its FEN placement in the
file name, plus the authors' own top-down warp of each photo. Clone it next to
this repository; it is not copied here.

## Pipeline

| Step | Script | Output |
| --- | --- | --- |
| 1. Reference corners | `register.py` registers the dataset's own warp back onto each photo (SIFT + RANSAC homography) and maps its corners into the photo. | `data/corners.json` |
| 2. Label checks | `fix_rotation.py` finds photos whose empty "dark" squares came out light (the dataset's warp was a quarter-turn off its label: 11 photos) and turns their corners; `check_180.py` confirms no photo is half a turn off, using piece texture. `overlay.py` draws grid + labels on photos for checking by eye. | corrected `data/corners.json` |
| 3. Split | `split.py` sorts photos by EXIF capture time and cuts at pauses over 90 s, then puts whole recording sessions into one split, so no test photo is a near-copy of a training photo one move earlier. | `data/split.json`: 334 train / 59 val / 107 test |
| 4. Crops | `dataset.py` warps every board exactly as the app does (same pyramid, level choice, bilinear sampling) and cuts a 2.5-square crop per square. | `crops.npz` |
| 5. Train | `train.py` trains the 13-class CNN on train crops with heavy augmentation, keeps the best epoch on val, and exports BatchNorm-folded weights plus golden outputs. | `model.bin`, `model_golden.json` |
| 6. Fixtures | `make_fixtures.py` writes `tests/fixtures/warp-parity.json`, so the TypeScript warp is tested against this NumPy one. | |
| 7. Measure | `resize.py` writes the photos at the app's working size; `npm run evaluate` then measures the test split through the app's own code. | `docs/accuracy.json` |

```sh
python -m venv .venv && .venv/bin/pip install -r ml/requirements.txt
D=../chess-dataset
.venv/bin/python -I ml/register.py $D ml/data/corners.json
.venv/bin/python -I ml/split.py $D/labeled_originals ml/data/split.json
.venv/bin/python -I ml/dataset.py $D/labeled_originals ml/data/corners.json ml/data/split.json /tmp/crops32.npz   # 32 px squares
.venv/bin/python -I ml/fix_rotation.py $D/labeled_originals ml/data/corners.json /tmp/crops32_check.json
SQUARE_PX=48 .venv/bin/python -I ml/dataset.py $D/labeled_originals ml/data/corners.json ml/data/split.json /tmp/crops48.npz
.venv/bin/python -I ml/train.py /tmp/crops48.npz /tmp/model48 40
cp /tmp/model48.bin public/models/pieces.bin
.venv/bin/python -I ml/resize.py $D/labeled_originals /tmp/work2048
npm run evaluate -- /tmp/work2048 ml/data/corners.json ml/data/split.json public/models/pieces.bin test docs/accuracy.json
```

Training takes about 20 minutes on 4 CPU cores. Results differ slightly run
to run (PyTorch on CPU is not bit-reproducible across machines).

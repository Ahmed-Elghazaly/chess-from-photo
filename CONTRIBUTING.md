# Contributing

- `npm install`, then `npm run dev`.
- Before a pull request: `npm run check` (types, lint, formatting, unit tests with coverage) and `npm run test:e2e` (run `./scripts/make-camera-clip.sh` once first; it needs ffmpeg).
- If you change the warp geometry in `src/vision/warp.ts` or `src/vision/image.ts`, change `ml/dataset.py` the same way, regenerate `tests/fixtures/warp-parity.json` with `ml/make_fixtures.py`, and retrain: the model only works on crops made exactly the way it was trained.
- Accuracy claims in the docs come from `npm run evaluate` on the test split. Please don't tune anything on the test split; use `val`.

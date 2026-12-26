#!/usr/bin/env bash
# Makes e2e/fixtures/board.y4m: one of the bundled sample photos as a
# still "video" for Chromium's fake camera (--use-file-for-fake-video-capture).
# The clip is ~3.7 MB, so it is generated rather than committed. Needs ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p e2e/fixtures
ffmpeg -loglevel error -y -loop 1 -i public/samples/ruy-lopez.jpg -t 0.2 -r 5 \
  -vf "scale=1920:1280:flags=lanczos,format=yuv420p" e2e/fixtures/board.y4m
echo "wrote e2e/fixtures/board.y4m"

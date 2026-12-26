# Privacy

## Nothing leaves your device

Boardshot has no server. The photo goes from your camera or file into the page's memory, is read by code running in your browser tab (a Web Worker), and is thrown away when you close the tab or open another photo. It is never uploaded, stored or logged.

Everything the app needs is served from its own origin: the page, the piece model (`models/pieces.bin`, 0.8 MB), the sample photos and the Stockfish engine (`engine/`, 1.8 MB of WebAssembly). Nothing is fetched from a CDN, there are no fonts from elsewhere, no analytics and no cookies.

## Enforced, not just promised

`index.html` sets a Content-Security-Policy that only allows connections to the page's own origin:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' data: blob:; img-src 'self' data: blob:; …
```

`wasm-unsafe-eval` is what browsers require to compile Stockfish's WebAssembly. Every Playwright test records every network request the page makes and fails if one goes to another origin (`e2e/app.spec.ts`, the `guard()` helper).

## The one link out

"Open in Lichess analysis" is an ordinary link that you choose to follow. It puts the position (the FEN, which is just the piece placement and whose turn it is) in the address of a lichess.org page. It never sends the photo.

## The camera

The camera is used only while the camera screen is open; the stream is stopped as soon as the photo is taken or you cancel. The browser asks your permission first, as always.

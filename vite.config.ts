import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);

/**
 * Stockfish is served from our own origin as two separate files (the
 * engine's JavaScript loader and its WebAssembly), straight from the
 * installed `stockfish` npm package, plus its GPL licence text. The app
 * starts it as a Web Worker and talks to it over UCI text messages; it is not
 * bundled into the app's own code.
 */
function selfHostedEngine(): Plugin {
  const bin = join(dirname(require.resolve('stockfish')), 'bin');
  const pkg = dirname(require.resolve('stockfish'));
  const files: Record<string, string> = {
    'engine/stockfish-19-lite-single.js': join(bin, 'stockfish-19-lite-single.js'),
    'engine/stockfish-19-lite-single.wasm': join(bin, 'stockfish-19-lite-single.wasm'),
    // Fallback for pages whose policy forbids compiling WebAssembly: plain JavaScript, slower.
    'engine/stockfish-19-asm.js': join(bin, 'stockfish-19-asm.js'),
    'engine/COPYING.txt': join(pkg, 'Copying.txt'),
  };
  const types: Record<string, string> = { js: 'text/javascript', wasm: 'application/wasm', txt: 'text/plain' };
  return {
    name: 'self-hosted-engine',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '';
        const name = Object.keys(files).find((f) => path.endsWith(`/${f}`));
        if (!name) return next();
        res.setHeader('Content-Type', types[name.split('.').pop() ?? ''] ?? 'application/octet-stream');
        res.end(readFileSync(files[name]!));
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
        next();
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(source) });
      }
    },
  };
}

/**
 * Some hosts (the Claude artifact server among them) only serve known file
 * types, and .bin isn't one. For the artifact build the model is shipped as
 * JSON holding the same bytes in base64, and the raw file is dropped.
 */
function modelAsJson(outDir: string): Plugin {
  const root = dirname(fileURLToPath(import.meta.url));
  return {
    name: 'model-as-json',
    generateBundle() {
      const bytes = readFileSync(join(root, 'public/models/pieces.bin'));
      this.emitFile({
        type: 'asset',
        fileName: 'models/pieces.json',
        source: JSON.stringify({ format: 'boardshot-net-1+base64', data: bytes.toString('base64') }),
      });
    },
    closeBundle() {
      rmSync(join(root, outDir, 'models/pieces.bin'), { force: true });
    },
  };
}

/** The preview runs inside a host frame with its own policy; ours would block the host's scripts. */
function dropOwnCsp(): Plugin {
  return {
    name: 'drop-own-csp',
    transformIndexHtml: (html) =>
      html.replace(
        /\s*<!--\s*Nothing this page loads[\s\S]*?-->\s*<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/,
        '',
      ),
  };
}

/**
 * `npm run build` makes the full app in dist/ (absolute paths, own CSP).
 * `npm run build:artifact` makes dist-artifact/ for hosting inside a
 * sandboxed frame such as a Claude artifact: relative paths, unminified, and
 * without the page's own CSP (the host frame applies its own).
 */
export default defineConfig(({ mode }) => {
  const preview = mode === 'artifact';
  return {
    base: preview ? './' : '/',
    plugins: preview ? [selfHostedEngine(), dropOwnCsp(), modelAsJson('dist-artifact')] : [selfHostedEngine()],
    define: { __MODEL_FILE__: JSON.stringify(preview ? 'models/pieces.json' : 'models/pieces.bin') },
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      sourcemap: !preview,
      minify: !preview,
      outDir: preview ? 'dist-artifact' : 'dist',
      assetsInlineLimit: 0,
    },
  };
});

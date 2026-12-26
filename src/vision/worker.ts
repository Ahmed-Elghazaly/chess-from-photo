/// <reference lib="webworker" />
/**
 * Runs the reader off the main thread so the page stays responsive while
 * the board is found and 64 squares are classified.
 */
import type { Point } from './homography';
import type { RGBImage } from './image';
import { fetchModel } from './loadModel';
import { Net } from './net';
import { prepare, readPhoto, type PhotoContext, type Reading } from './pipeline';

export type Request =
  | { id: number; type: 'load-model'; url: string }
  | { id: number; type: 'set-photo'; image: RGBImage }
  | { id: number; type: 'read'; corners?: Point[] };

export type Response =
  | { id: number; ok: true; reading?: Reading | null; modelInfo?: { params: number } }
  | { id: number; ok: false; error: string };

let net: Net | null = null;
let photo: PhotoContext | null = null;

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (e: MessageEvent<Request>) => {
  const req = e.data;
  try {
    if (req.type === 'load-model') {
      net = new Net(await fetchModel(req.url));
      scope.postMessage({ id: req.id, ok: true, modelInfo: { params: net.header.params } } satisfies Response);
    } else if (req.type === 'set-photo') {
      photo = prepare(req.image);
      scope.postMessage({ id: req.id, ok: true } satisfies Response);
    } else {
      if (!net || !photo) throw new Error('No model or photo yet');
      const reading = readPhoto(photo, net, req.corners);
      scope.postMessage({ id: req.id, ok: true, reading } satisfies Response);
    }
  } catch (err) {
    scope.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies Response);
  }
};

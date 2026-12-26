/**
 * The page's handle on the reader. Uses a Web Worker where it can, and falls
 * back to running on the main thread (slower to respond, same results) if
 * the page isn't allowed to start workers.
 */
import type { Point } from '../vision/homography';
import type { RGBImage } from '../vision/image';
import { fetchModel } from '../vision/loadModel';
import { Net } from '../vision/net';
import { prepare, readPhoto, type PhotoContext, type Reading } from '../vision/pipeline';
import type { Request, Response } from '../vision/worker';

type Pending = { resolve: (r: Response) => void };
type Body = { [K in Request['type']]: Omit<Extract<Request, { type: K }>, 'id'> }[Request['type']];

export class Reader {
  private worker: Worker | null = null;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private local: { net: Net | null; photo: PhotoContext | null } = { net: null, photo: null };
  /** Kept so a read can still run on the main thread if the worker dies after the photo was sent. */
  private lastImage: RGBImage | null = null;

  constructor(private readonly modelUrl: string) {
    try {
      this.worker = new Worker(new URL('../vision/worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<Response>) => {
        this.pending.get(e.data.id)?.resolve(e.data);
        this.pending.delete(e.data.id);
      };
      this.worker.onerror = () => {
        this.fallBack();
      };
    } catch {
      this.worker = null;
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const [id, p] of this.pending) p.resolve({ id, ok: false, error: 'worker-failed' });
    this.pending.clear();
  }

  private async call(req: Body, transfer: Transferable[] = []): Promise<Response> {
    if (this.worker) {
      const id = ++this.seq;
      const res = await new Promise<Response>((resolve) => {
        this.pending.set(id, { resolve });
        this.worker!.postMessage({ ...req, id }, transfer);
      });
      if (res.ok || res.error !== 'worker-failed') return res;
    }
    return this.callLocal({ ...req, id: 0 });
  }

  private async callLocal(req: Request): Promise<Response> {
    try {
      if (req.type === 'load-model') {
        this.local.net = new Net(await fetchModel(req.url));
        return { id: 0, ok: true, modelInfo: { params: this.local.net.header.params } };
      }
      if (req.type === 'set-photo') {
        this.local.photo = prepare(req.image);
        return { id: 0, ok: true };
      }
      if (!this.local.net) await this.callLocal({ id: 0, type: 'load-model', url: this.modelUrl });
      if (!this.local.photo && this.lastImage) this.local.photo = prepare(this.lastImage);
      if (!this.local.photo) throw new Error('No photo yet');
      return { id: 0, ok: true, reading: readPhoto(this.local.photo, this.local.net!, req.corners) };
    } catch (err) {
      return { id: 0, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private modelReady: Promise<void> | null = null;

  loadModel(): Promise<void> {
    this.modelReady ??= this.call({ type: 'load-model', url: new URL(this.modelUrl, location.href).href }).then((r) => {
      if (!r.ok) {
        this.modelReady = null;
        throw new Error(r.error);
      }
    });
    return this.modelReady;
  }

  async setPhoto(image: RGBImage): Promise<void> {
    await this.loadModel();
    // The worker gets its own copy; the page keeps the original for re-reads after a fallback.
    this.lastImage = image;
    const copy: RGBImage = { width: image.width, height: image.height, data: image.data.slice() };
    this.local.photo = null;
    const r = await this.call({ type: 'set-photo', image: copy }, this.worker ? [copy.data.buffer] : []);
    if (!r.ok) throw new Error(r.error);
  }

  async read(corners?: Point[]): Promise<Reading | null> {
    const r = await this.call(corners ? { type: 'read', corners } : { type: 'read' });
    if (!r.ok) throw new Error(r.error);
    return r.reading ?? null;
  }
}

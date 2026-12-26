/** Getting pixels out of files, sample images and the camera, at the size the reader works at. */
import { fromRGBA, type RGBImage } from '../vision/image';

/** Long side, in pixels, that photos are scaled down to before reading (the model was trained at this size). */
export const WORK_PX = 2048;

export interface LoadedPhoto {
  /** For display. */
  canvas: HTMLCanvasElement;
  /** For the reader. */
  image: RGBImage;
  name: string;
}

export function workSize(w: number, h: number): [number, number] {
  const s = Math.min(1, WORK_PX / Math.max(w, h));
  return [Math.round(w * s), Math.round(h * s)];
}

export async function loadPhoto(
  source: Blob | HTMLVideoElement | HTMLImageElement,
  name: string,
): Promise<LoadedPhoto> {
  let bmp: ImageBitmap | HTMLVideoElement | HTMLImageElement;
  let w: number;
  let h: number;
  if (source instanceof Blob) {
    // 'from-image' applies the EXIF rotation phones write into JPEGs.
    bmp = await createImageBitmap(source, { imageOrientation: 'from-image' });
    w = bmp.width;
    h = bmp.height;
  } else if (source instanceof HTMLVideoElement) {
    bmp = source;
    w = source.videoWidth;
    h = source.videoHeight;
  } else {
    if (!source.complete) await source.decode();
    bmp = source;
    w = source.naturalWidth;
    h = source.naturalHeight;
  }
  if (!w || !h) throw new Error('That image has no pixels.');
  const [tw, th] = workSize(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, tw, th);
  if ('close' in bmp) bmp.close();
  const data = ctx.getImageData(0, 0, tw, th).data;
  return { canvas, image: fromRGBA(data, tw, th), name };
}

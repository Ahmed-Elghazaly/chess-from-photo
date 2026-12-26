/** The rear camera, and a still photo from it. */

export interface Camera {
  video: HTMLVideoElement;
  stream: MediaStream;
  stop(): void;
}

export async function startCamera(video: HTMLVideoElement, facing: 'environment' | 'user'): Promise<Camera> {
  // Undefined on plain http pages and in some embedded browsers.
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (!devices) {
    throw new DOMException('This browser has no camera access here', 'NotSupportedError');
  }
  const stream = await devices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
  });
  video.srcObject = stream;
  await video.play();
  return {
    video,
    stream,
    stop: () => {
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
    },
  };
}

interface ImageCaptureLike {
  takePhoto(): Promise<Blob>;
}

/** A full-resolution still where the browser offers ImageCapture, otherwise the current video frame. */
export async function takePhoto(cam: Camera): Promise<Blob | HTMLVideoElement> {
  const track = cam.stream.getVideoTracks()[0];
  const Ctor = (globalThis as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }).ImageCapture;
  if (track && Ctor) {
    try {
      return await new Ctor(track).takePhoto();
    } catch {
      // Fall through to the video frame (some cameras refuse stills).
    }
  }
  return cam.video;
}

/** A plain-language explanation for a getUserMedia failure. */
export function cameraErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked, by you or by the page that shows this app. You can still choose a photo or try a sample.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. Choose a photo instead, or try a sample.';
    case 'NotReadableError':
      return 'The camera is busy in another app. Close it there and try again.';
    case 'NotSupportedError':
      return 'This browser has no camera access here (it needs https). Choose a photo instead.';
    default:
      return `The camera didn't start${e instanceof Error && e.message ? ` (${e.message})` : ''}. Choose a photo instead.`;
  }
}

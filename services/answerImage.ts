/**
 * answerImage.ts: one image answer on a GradeLoop assignment, from the file a
 * student picks to the JPEG the app keeps.
 *
 * Shrunk when it is ADDED, not only when the submission is built. Answers are
 * autosaved in the browser's small store, about five million characters for
 * everything, and one 3 MB photograph kept as it came takes 4.2 million of
 * them: a second one stopped the autosave, and a reload then lost the work.
 *
 * Every image is redrawn, so nothing hidden in the file (place, device, author)
 * is carried over; drawn on white, so a plot with a clear background does not
 * come out on black; and one that cannot be read is refused when it is added,
 * by a rejected promise, instead of leaving the download waiting forever.
 *
 * Image answers on Assignment Maker files do not come through here and are
 * unchanged.
 */

import {
  applyOrientation, blobToDataUri, convertHeicIfNeeded, dataUriToBlob, decodeBlob, pendingOrientation, readJpegInfo,
} from '../imageIngest';
import { isJpegDataUri } from './gradeloopPackage';

export { isJpegDataUri };

/** The size and quality the submission's image entries have always had. */
export const ANSWER_IMAGE_MAX_EDGE = 1920;
export const ANSWER_IMAGE_QUALITY = 0.82;

/** The size to draw at: the long edge at most `maxEdge`, never enlarged. */
export const fitWithin = (w: number, h: number, maxEdge = ANSWER_IMAGE_MAX_EDGE): { width: number; height: number } => {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
};

const whiteCanvas = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no drawing surface');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [canvas, ctx];
};

/** Frees the memory now rather than when it is next collected; it matters on a phone. */
const release = (canvas: HTMLCanvasElement): void => { canvas.width = 0; canvas.height = 0; };

/** Redraws an image upright, on white, at most 1920 pixels, as a JPEG. Rejects if it cannot be read. */
export const redrawAsJpeg = async (blob: Blob): Promise<string> => {
  const info = readJpegInfo(await blob.slice(0, 256 * 1024).arrayBuffer());
  const decoded = await decodeBlob(blob);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const orientation = await pendingOrientation(info, decoded);
    const turned = orientation >= 5;
    const w = turned ? decoded.height : decoded.width;
    const h = turned ? decoded.width : decoded.height;
    if (!w || !h) throw new Error('the image has no size');
    const target = fitWithin(w, h);

    // Down in halves: one jump from a large photograph breaks thin pen strokes.
    let width = w, height = h;
    const next = (): void => {
      const halve = width > target.width * 2 && height > target.height * 2;
      width = halve ? Math.round(width / 2) : target.width;
      height = halve ? Math.round(height / 2) : target.height;
    };
    next();
    const [first, ctx] = whiteCanvas(width, height);
    canvas = first;
    ctx.scale(width / w, height / h);
    applyOrientation(ctx, orientation, decoded.width, decoded.height);
    ctx.drawImage(decoded.source, 0, 0, decoded.width, decoded.height);
    while (width !== target.width || height !== target.height) {
      next();
      const [smaller, sctx] = whiteCanvas(width, height);
      sctx.drawImage(canvas, 0, 0, width, height);
      release(canvas);
      canvas = smaller;
    }

    const surface = canvas;
    const jpeg = await new Promise<Blob | null>(res => surface.toBlob(res, 'image/jpeg', ANSWER_IMAGE_QUALITY));
    if (!jpeg || jpeg.size === 0) throw new Error('the image could not be written');
    const uri = await blobToDataUri(jpeg);
    if (!isJpegDataUri(uri)) throw new Error('the browser did not write a JPEG');
    return uri;
  } finally {
    decoded.release();
    if (canvas) release(canvas);
  }
};

/** A file the student picked, HEIC included, as the JPEG the app keeps. */
export const prepareAnswerImage = async (file: File): Promise<string> =>
  redrawAsJpeg(await convertHeicIfNeeded(file, 0.92));

/**
 * The same step again when the submission is built, for a GradeLoop
 * assignment: a restored backup may hold an image this app never drew.
 */
export const redrawAnswerImage = async (dataUri: string): Promise<string> =>
  redrawAsJpeg(dataUriToBlob(dataUri));

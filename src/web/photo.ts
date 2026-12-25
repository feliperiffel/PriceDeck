import type { Rect } from '../shared/crop.ts';

/** Phones take photos too large to edit smoothly. Even a third of this size is enough for the saved one. */
const EDIT_MAX_SIDE = 1600;
/** Photos are only shown small, so this is sharp on any phone and quick to send. */
const SAVED_MAX_SIDE = 480;
const QUALITY = 0.7;

export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, EDIT_MAX_SIDE / Math.max(image.width, image.height));
  const { canvas, context } = newCanvas(image.width * scale, image.height * scale);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
}

/** Turns 90° clockwise. */
export function turnPhoto(photo: HTMLCanvasElement): HTMLCanvasElement {
  const { canvas, context } = newCanvas(photo.height, photo.width);
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(photo, 0, 0);
  return canvas;
}

/** The part inside the frame, as a small JPEG. */
export function cropPhoto(photo: HTMLCanvasElement, frame: Rect): Promise<Blob> {
  const width = frame.width * photo.width;
  const height = frame.height * photo.height;
  const scale = Math.min(1, SAVED_MAX_SIDE / Math.max(width, height));
  const { canvas, context } = newCanvas(width * scale, height * scale);
  context.drawImage(photo, frame.x * photo.width, frame.y * photo.height, width, height, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/jpeg', QUALITY),
  );
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  // Transparent images would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

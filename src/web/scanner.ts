import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { normalizeBarcode } from '../shared/barcode.ts';

const OPTIONS: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA'], tryHarder: true, maxNumberOfSymbols: 4 };
const FRAME_INTERVAL_MS = 120;

/** Loads the reader from this app, never from a public server. */
export async function loadReader(): Promise<void> {
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
}

export async function readImage(image: Blob | ImageData): Promise<string | null> {
  const results = await readBarcodes(image, OPTIONS);
  for (const result of results) {
    const barcode = result.isValid ? normalizeBarcode(result.text) : null;
    if (barcode) return barcode;
  }
  return null;
}

/** Reads camera frames until a barcode is confirmed twice in a row or the signal is aborted. */
export async function scanLive(video: HTMLVideoElement, signal: AbortSignal): Promise<string | null> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  try {
    if (signal.aborted) return null;
    video.srcObject = stream;
    await video.play();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    let previous: string | null = null;
    while (!signal.aborted) {
      if (video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0);
        const barcode = await readImage(context.getImageData(0, 0, canvas.width, canvas.height));
        if (barcode && barcode === previous) return barcode;
        previous = barcode ?? previous;
      }
      await new Promise((resolve) => setTimeout(resolve, FRAME_INTERVAL_MS));
    }
    return null;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }
}

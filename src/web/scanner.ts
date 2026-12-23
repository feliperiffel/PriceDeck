import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { normalizeBarcode } from '../shared/barcode.ts';

const OPTIONS: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA'], tryHarder: true, maxNumberOfSymbols: 4 };
const FRAME_INTERVAL_MS = 60;
/** Phones cannot focus on a barcode held very close. With zoom it fills the view from further away. */
const PREFERRED_ZOOM = 2;
const FIRST_STILL_MS = 2500;
const STILL_INTERVAL_MS = 3000;
const STILL_TIMEOUT_MS = 4000;

/** Loads the reader from this app, never from a public server. */
export async function loadReader(): Promise<void> {
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
}

export async function readImage(image: Blob | ImageData): Promise<string | null> {
  const results = await readBarcodes(image, OPTIONS);
  return firstValid(results.filter((result) => result.isValid).map((result) => result.text));
}

function firstValid(texts: string[]): string | null {
  for (const text of texts) {
    const barcode = normalizeBarcode(text);
    if (barcode) return barcode;
  }
  return null;
}

// Camera features that TypeScript does not describe yet.
interface CameraCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  zoom?: { min: number; max: number };
  torch?: boolean;
}
interface CameraSettings extends MediaTrackSettings {
  focusMode?: string;
  zoom?: number;
}
interface NativeDetector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: {
      new (options: { formats: string[] }): NativeDetector;
      getSupportedFormats(): Promise<string[]>;
    };
    ImageCapture?: new (track: MediaStreamTrack) => { takePhoto(): Promise<Blob> };
  }
}

export interface ScanStats {
  camera: string;
  size: string;
  zoom: number | null;
  focus: string;
  native: boolean;
  frames: number;
  stills: number;
  ms: number;
  readBy: 'frame' | 'native' | 'still' | null;
}

export interface LiveScan {
  /** Present only when the camera has a light. */
  setTorch?: (on: boolean) => Promise<void>;
  result: Promise<string | null>;
  stats: ScanStats;
}

export async function startLiveScan(
  video: HTMLVideoElement,
  signal: AbortSignal,
  onStats: (stats: ScanStats) => void,
): Promise<LiveScan | null> {
  let stream = await openCamera({ facingMode: { ideal: 'environment' } });
  const stop = () => {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  try {
    stream = await preferMainCamera(stream);
    const track = stream.getVideoTracks()[0]!;
    const capabilities = (track.getCapabilities?.() ?? {}) as CameraCapabilities;
    await improveFocus(track, capabilities);
    if (signal.aborted) {
      stop();
      return null;
    }
    video.srcObject = stream;
    await video.play();

    const settings = track.getSettings() as CameraSettings;
    const detector = await nativeDetector();
    const stats: ScanStats = {
      camera: track.label || '?',
      size: `${video.videoWidth}x${video.videoHeight}`,
      zoom: settings.zoom ?? null,
      focus: settings.focusMode ?? '?',
      native: detector !== null,
      frames: 0,
      stills: 0,
      ms: 0,
      readBy: null,
    };
    return {
      stats,
      setTorch: capabilities.torch ? (on) => constrain(track, { torch: on }) : undefined,
      result: readFrames(video, track, detector, signal, stats, onStats).finally(stop),
    };
  } catch (error) {
    stop();
    throw error;
  }
}

function openCamera(camera: MediaTrackConstraints): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...camera, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
}

/** Android may choose a wide lens without autofocus. "camera2 0, facing back" is the main one. */
async function preferMainCamera(stream: MediaStream): Promise<MediaStream> {
  const current = stream.getVideoTracks()[0]!;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const main = devices
    .map((device) => ({ device, index: /^camera2? (\d+), facing back$/i.exec(device.label)?.[1] }))
    .filter((entry) => entry.index !== undefined)
    .sort((a, b) => Number(a.index) - Number(b.index))[0]?.device;
  if (!main || main.label === current.label) return stream;
  // Many phones cannot keep two cameras open.
  stream.getTracks().forEach((track) => track.stop());
  try {
    return await openCamera({ deviceId: { exact: main.deviceId } });
  } catch {
    return openCamera({ facingMode: { ideal: 'environment' } });
  }
}

async function improveFocus(track: MediaStreamTrack, capabilities: CameraCapabilities): Promise<void> {
  if (capabilities.focusMode?.includes('continuous')) await constrain(track, { focusMode: 'continuous' });
  const zoom = capabilities.zoom;
  if (zoom && zoom.max > 1) await constrain(track, { zoom: Math.max(zoom.min, Math.min(PREFERRED_ZOOM, zoom.max)) });
}

/** These are improvements: a camera that refuses one still works. */
async function constrain(track: MediaStreamTrack, setting: object): Promise<void> {
  try {
    await track.applyConstraints({ advanced: [setting as MediaTrackConstraintSet] });
  } catch {
    // Keep the camera as it is.
  }
}

async function nativeDetector(): Promise<NativeDetector | null> {
  try {
    const supported = (await window.BarcodeDetector?.getSupportedFormats()) ?? [];
    const formats = ['ean_13', 'ean_8', 'upc_a'].filter((format) => supported.includes(format));
    return formats.length ? new window.BarcodeDetector!({ formats }) : null;
  } catch {
    return null;
  }
}

async function readFrames(
  video: HTMLVideoElement,
  track: MediaStreamTrack,
  detector: NativeDetector | null,
  signal: AbortSignal,
  stats: ScanStats,
  onStats: (stats: ScanStats) => void,
): Promise<string | null> {
  const started = performance.now();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const still = stillReader(track, stats);
  let previous: string | null = null;

  const finish = (barcode: string, readBy: ScanStats['readBy']) => {
    stats.readBy = readBy;
    stats.ms = Math.round(performance.now() - started);
    onStats({ ...stats });
    return barcode;
  };

  while (!signal.aborted) {
    if (video.videoWidth) {
      // The centre at full detail most of the time, and the whole image now and then.
      const whole = stats.frames % 4 === 3;
      const width = Math.round(video.videoWidth * (whole ? 1 : 0.8));
      const height = Math.round(video.videoHeight * (whole ? 1 : 0.5));
      canvas.width = width;
      canvas.height = height;
      context.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2, width, height, 0, 0, width, height);

      let readBy: ScanStats['readBy'] = 'frame';
      let barcode = await readImage(context.getImageData(0, 0, width, height));
      if (!barcode && detector) {
        readBy = 'native';
        try {
          barcode = firstValid((await detector.detect(canvas)).map((result) => result.rawValue));
        } catch {
          detector = null;
        }
      }
      // A blurred image can produce a wrong code, so two readings must agree.
      if (barcode && barcode === previous) return finish(barcode, readBy);
      previous = barcode ?? previous;

      stats.frames++;
      stats.size = `${video.videoWidth}x${video.videoHeight}`;
      stats.ms = Math.round(performance.now() - started);
      if (stats.frames % 5 === 0) onStats({ ...stats });
    }
    const fromStill = still(performance.now() - started);
    if (fromStill) return finish(fromStill, 'still');
    await new Promise((resolve) => setTimeout(resolve, FRAME_INTERVAL_MS));
  }
  onStats({ ...stats });
  return null;
}

/**
 * When frames are not sharp enough, takes full-resolution photos in the background, which make
 * the camera focus. Returns the code found by the last photo, if any.
 */
function stillReader(track: MediaStreamTrack, stats: ScanStats): (elapsed: number) => string | null {
  const capture = window.ImageCapture ? new window.ImageCapture(track) : null;
  let found: string | null = null;
  let busy = false;
  let failures = 0;
  let nextAt = FIRST_STILL_MS;
  return (elapsed) => {
    if (capture && !busy && failures < 2 && elapsed >= nextAt) {
      busy = true;
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), STILL_TIMEOUT_MS));
      Promise.race([capture.takePhoto(), timeout])
        .then(async (photo) => {
          stats.stills++;
          found = await readImage(photo);
        })
        .catch(() => failures++)
        .finally(() => {
          busy = false;
          nextAt = elapsed + STILL_INTERVAL_MS;
        });
    }
    return found;
  };
}

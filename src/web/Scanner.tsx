import { useEffect, useRef, useState } from 'react';
import type { CaptureMethod } from '../shared/types.ts';
import { t } from './i18n.ts';
import { loadReader, readImage, startLiveScan, type LiveScan, type ScanStats } from './scanner.ts';

export const hasLiveCamera = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

interface Props {
  /** The camera is released when the screen is not visible. */
  active: boolean;
  /** Opens the live camera each time it changes, except when it is zero. */
  startRequest?: number;
  onBarcode: (barcode: string, method: CaptureMethod) => void;
  onScan?: (stats: ScanStats) => void;
  onCameraError?: (message: string) => void;
  showDetails?: boolean;
}

/** Live camera where the connection allows it, and a photo everywhere else. */
export function Scanner({ active, startRequest = 0, onBarcode, onScan, onCameraError, showDetails }: Props) {
  const [scanning, setScanning] = useState(false);
  const [liveFailed, setLiveFailed] = useState(false);
  const [message, setMessage] = useState<{ text: string; warn: boolean } | null>(null);
  const [stats, setStats] = useState<ScanStats | null>(null);
  const [torch, setTorch] = useState<{ set: NonNullable<LiveScan['setTorch']>; on: boolean } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<AbortController | null>(null);
  const running = useRef<Promise<void>>(Promise.resolve());
  const live = hasLiveCamera && !liveFailed;

  useEffect(() => {
    loadReader().catch((cause) => setMessage({ text: `${t.scannerFailed}: ${describe(cause)}`, warn: true }));
    return () => camera.current?.abort();
  }, []);

  useEffect(() => {
    if (!active) camera.current?.abort();
  }, [active]);

  useEffect(() => {
    if (startRequest > 0 && live) startCamera();
  }, [startRequest]);

  /** One camera at a time: many phones cannot open the second before the first is released. */
  function startCamera() {
    camera.current?.abort();
    const controller = new AbortController();
    camera.current = controller;
    running.current = running.current.then(() => (controller.signal.aborted ? undefined : scan(controller)));
  }

  async function scan(controller: AbortController) {
    setScanning(true);
    setMessage(null);
    setStats(null);
    setTorch(null);
    let barcode: string | null = null;
    try {
      const scan = await startLiveScan(video.current!, controller.signal, setStats);
      if (scan) {
        if (scan.setTorch) setTorch({ set: scan.setTorch, on: false });
        barcode = await scan.result;
        onScan?.(scan.stats);
      }
    } catch (cause) {
      const text = `${t.cameraFailed}: ${describe(cause)}`;
      setLiveFailed(true);
      setMessage({ text: `${text}. ${t.usePhoto}`, warn: true });
      onCameraError?.(text);
    } finally {
      setScanning(false);
    }
    if (barcode && !controller.signal.aborted) onBarcode(barcode, 'live');
  }

  async function readPhoto(file: File) {
    setMessage({ text: t.reading, warn: false });
    try {
      const barcode = await readImage(file);
      setMessage(barcode ? null : { text: t.noCode, warn: true });
      if (barcode) onBarcode(barcode, 'photo');
    } catch (cause) {
      setMessage({ text: `${t.scannerFailed}: ${describe(cause)}`, warn: true });
    }
  }

  return (
    <div className="stack">
      <div className="viewfinder" hidden={!scanning}>
        <div className="frame">
          <video ref={video} muted playsInline />
        </div>
        <p>{t.aim}</p>
        {showDetails && stats && <p className="mono">{describeScan(stats)}</p>}
      </div>
      <div className="actions">
        {scanning ? (
          <>
            <button type="button" onClick={() => camera.current?.abort()}>{t.stop}</button>
            {torch && (
              <button
                type="button"
                aria-pressed={torch.on}
                onClick={() => {
                  void torch.set(!torch.on);
                  setTorch({ ...torch, on: !torch.on });
                }}
              >
                {t.light}
              </button>
            )}
          </>
        ) : (
          <>
            {live && (
              <button type="button" className="primary" onClick={startCamera}>{t.scanBarcode}</button>
            )}
            <label className={live ? 'button' : 'button primary'}>
              {live ? t.photo : t.scanBarcode}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void readPhoto(file);
                }}
              />
            </label>
          </>
        )}
      </div>
      <div role="status">{message && <p className={message.warn ? 'warn' : 'muted'}>{message.text}</p>}</div>
    </div>
  );
}

export function describeScan(scan: ScanStats): string {
  return [
    scan.size,
    `zoom ${scan.zoom ?? '-'}`,
    `focus ${scan.focus}`,
    `native ${scan.native ? 'yes' : 'no'}`,
    `${scan.frames} frames`,
    `${scan.stills} photos`,
    `${(scan.ms / 1000).toFixed(1)}s`,
    scan.readBy ? `read by ${scan.readBy}` : 'not read',
    scan.camera,
  ].join(' · ');
}

function describe(cause: unknown): string {
  return cause instanceof Error ? `${cause.name} ${cause.message}`.trim() : String(cause);
}

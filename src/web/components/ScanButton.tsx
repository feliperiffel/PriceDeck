import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CaptureMethod } from '../../shared/types.ts';
import { t } from '../i18n.ts';
import { loadReader, readImage, startLiveScan, type LiveScan, type ScanStats } from '../scanner.ts';
import { Icon } from './Icon.tsx';

export const hasLiveCamera = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

/** Room the popup needs above the bottom tabs. */
const POPUP_SPACE = 390;
const POPUP_GAP = 12;

interface Props {
  /** The popup closes and the camera is released when the screen is not visible. */
  active: boolean;
  /** Opens the live camera each time it changes, except when it is zero. */
  startRequest?: number;
  onBarcode: (barcode: string, method: CaptureMethod) => void;
  onScan?: (stats: ScanStats) => void;
  onCameraError?: (message: string) => void;
  showDetails?: boolean;
}

/**
 * The barcode button used everywhere, with its reading popup, which floats over the screen.
 * Without a live camera the button takes a photo directly.
 */
export function ScanButton({ active, startRequest = 0, onBarcode, onScan, onCameraError, showDetails }: Props) {
  /** Distance from the top of the window, or null when closed. */
  const [top, setTop] = useState<number | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);
  const [message, setMessage] = useState<{ text: string; warn: boolean } | null>(null);
  const [stats, setStats] = useState<ScanStats | null>(null);
  const [torch, setTorch] = useState<{ set: NonNullable<LiveScan['setTorch']>; on: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<AbortController | null>(null);
  const running = useRef<Promise<void>>(Promise.resolve());
  /** Changes when the popup closes, so a photo still being read is ignored. */
  const session = useRef(0);
  const live = hasLiveCamera && !liveFailed;
  const isOpen = top !== null;

  useEffect(() => {
    loadReader().catch((cause) => {
      setMessage({ text: `${t.scannerFailed}: ${describe(cause)}`, warn: true });
      open();
    });
  }, []);

  useEffect(() => {
    if (!active) close();
  }, [active]);

  useEffect(() => {
    if (startRequest > 0 && live) {
      setMessage(null);
      open();
    }
  }, [startRequest]);

  useEffect(() => {
    if (!isOpen) return;
    if (live && !message) startCamera();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!popup.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    // Leaving the camera app without a photo goes back to the live camera.
    const onCancel = () => {
      if (live) startCamera();
    };
    const input = photo.current;
    input?.addEventListener('cancel', onCancel);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      camera.current?.abort();
      input?.removeEventListener('cancel', onCancel);
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, live]);

  function open() {
    const below = (button.current?.getBoundingClientRect().bottom ?? 0) + POPUP_GAP;
    setTop(Math.max(POPUP_GAP, Math.min(below, window.innerHeight - POPUP_SPACE)));
  }

  function close() {
    session.current++;
    setTop(null);
  }

  function takePhoto() {
    // Many phones cannot open the camera app while the page still holds the camera.
    camera.current?.abort();
    photo.current?.click();
  }

  /** One camera at a time: many phones cannot open the second before the first is released. */
  function startCamera() {
    camera.current?.abort();
    const controller = new AbortController();
    camera.current = controller;
    running.current = running.current.then(() => (controller.signal.aborted ? undefined : scan(controller)));
  }

  async function scan(controller: AbortController) {
    setStats(null);
    setTorch(null);
    let barcode: string | null = null;
    try {
      const started = await startLiveScan(video.current!, controller.signal, setStats);
      if (started) {
        if (started.setTorch) setTorch({ set: started.setTorch, on: false });
        barcode = await started.result;
        onScan?.(started.stats);
      }
    } catch (cause) {
      // Closing the popup while the camera opens also lands here.
      if (controller.signal.aborted) return;
      const text = `${t.cameraFailed}: ${describe(cause)}`;
      setLiveFailed(true);
      setMessage({ text: `${text}. ${t.usePhoto}`, warn: true });
      onCameraError?.(text);
    } finally {
      setTorch(null);
    }
    if (barcode && !controller.signal.aborted) {
      close();
      onBarcode(barcode, 'live');
    }
  }

  async function readPhoto(file: File) {
    setMessage({ text: t.reading, warn: false });
    if (!isOpen) open();
    const current = session.current;
    let failure = t.noCode;
    try {
      const barcode = await readImage(file);
      if (current !== session.current) return;
      if (barcode) {
        close();
        onBarcode(barcode, 'photo');
        return;
      }
    } catch (cause) {
      failure = `${t.scannerFailed}: ${describe(cause)}`;
    }
    if (current !== session.current) return;
    setMessage({ text: failure, warn: true });
    if (live) startCamera();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="square scan-button"
        aria-label={t.scanBarcode}
        aria-expanded={isOpen}
        onClick={() => {
          if (isOpen) return close();
          setMessage(null);
          if (live) open();
          else takePhoto();
        }}
      >
        <Icon name="scan" size={36} />
      </button>
      <input
        ref={photo}
        className="hidden-input"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void readPhoto(file);
        }}
      />
      {isOpen && createPortal(
        <div ref={popup} className="scan-popup" role="dialog" aria-label={t.scanBarcode} style={{ top }}>
          {live && (
            <div className="viewfinder">
              <video ref={video} muted playsInline />
            </div>
          )}
          <p role="status" className={message?.warn ? 'warn' : 'muted'}>{message?.text ?? t.aim}</p>
          {showDetails && stats && <p className="mono muted one-line">{describeScan(stats)}</p>}
          <div className="scan-actions">
            <button type="button" onClick={close}>{t.cancel}</button>
            <button type="button" className="round" aria-label={t.photo} onClick={takePhoto}><Icon name="camera" /></button>
            {torch && (
              <button
                type="button"
                className="round"
                aria-label={t.light}
                aria-pressed={torch.on}
                onClick={() => {
                  void torch.set(!torch.on);
                  setTorch({ ...torch, on: !torch.on });
                }}
              >
                <Icon name={torch.on ? 'lightOn' : 'lightOff'} />
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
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

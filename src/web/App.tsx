import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { normalizeBarcode } from '../shared/barcode.ts';
import type { CaptureMethod, DiagnosticEntry, LookupResult, Me } from '../shared/types.ts';
import { api } from './api.ts';
import { t } from './i18n.ts';
import { loadReader, readImage, startLiveScan, type LiveScan, type ScanStats } from './scanner.ts';
import tag from './tag.png';

const hasCamera = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [stats, setStats] = useState<ScanStats | null>(null);
  const [scans, setScans] = useState<ScanStats[]>([]);
  const [torch, setTorch] = useState<{ set: NonNullable<LiveScan['setTorch']>; on: boolean } | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<AbortController | null>(null);

  useEffect(() => {
    api.me().then(setMe, () => setError(t.failed));
    api.diagnostics().then(setEntries, () => setError(t.failed));
    loadReader().catch((cause) => setError(`${t.scannerFailed}: ${describe(cause)}`));
    return () => camera.current?.abort();
  }, []);

  async function check(input: string, method: CaptureMethod) {
    const barcode = normalizeBarcode(input);
    setResult(null);
    setError(barcode ? null : t.invalid);
    if (!barcode) return;
    setStatus(t.searching);
    try {
      setResult(await api.check(barcode, method));
      setEntries(await api.diagnostics());
    } catch {
      setError(t.failed);
    } finally {
      setStatus(null);
    }
  }

  async function startCamera() {
    const controller = new AbortController();
    camera.current = controller;
    setScanning(true);
    setError(null);
    setResult(null);
    setCameraError(null);
    setStats(null);
    setTorch(null);
    let barcode: string | null = null;
    try {
      const scan = await startLiveScan(video.current!, controller.signal, setStats);
      if (scan) {
        if (scan.setTorch) setTorch({ set: scan.setTorch, on: false });
        barcode = await scan.result;
        setScans((all) => [...all, scan.stats].slice(-10));
      }
    } catch (cause) {
      const message = `${t.cameraFailed}: ${describe(cause)}`;
      setCameraError(message);
      setError(message);
    } finally {
      setScanning(false);
    }
    if (barcode) await check(barcode, 'live');
  }

  async function readPhoto(file: File) {
    setResult(null);
    setError(null);
    setStatus(t.reading);
    let barcode: string | null = null;
    try {
      barcode = await readImage(file);
      if (!barcode) setError(t.noCode);
    } catch (cause) {
      setError(`${t.scannerFailed}: ${describe(cause)}`);
    } finally {
      setStatus(null);
    }
    if (barcode) await check(barcode, 'photo');
  }

  function submitTyped(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void check(String(new FormData(event.currentTarget).get('barcode') ?? ''), 'typed');
  }

  async function copyReport() {
    const text = buildReport(entries, me, cameraError, scans);
    setReport(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function clear() {
    if (!window.confirm(t.clearConfirm)) return;
    try {
      await api.clearDiagnostics();
      setEntries([]);
      setResult(null);
      setReport(null);
    } catch {
      setError(t.failed);
    }
  }

  const complete = entries.filter((entry) => entry.complete).length;

  return (
    <>
      <header>
        <img src={tag} alt="" width="28" height="42" />
        <h1>PriceDeck</h1>
        {me && <span className="mono muted">v{me.version}</span>}
      </header>
      <main>
        <div>
          <h2>{t.title}</h2>
          <p className="muted">{t.intro}</p>
        </div>

        <Card title={t.device}>
          <dl>
            <dt>{t.user}</dt>
            <dd>{me ? `${me.displayName}${me.fromHomeAssistant ? '' : ` (${t.userLocal})`}` : '…'}</dd>
            <dt>{t.secure}</dt>
            <dd>{window.isSecureContext ? t.yes : t.no}</dd>
            <dt>{t.camera}</dt>
            <dd>{hasCamera ? t.yes : t.no}</dd>
          </dl>
          {!hasCamera && <p className="warn">{t.cameraNeedsHttps}</p>}
        </Card>

        <Card title={t.scan}>
          <div className="viewfinder" hidden={!scanning}>
            <div className="frame">
              <video ref={video} muted playsInline />
            </div>
            <p>{t.aim}</p>
            {stats && <p className="mono">{describeScan(stats)}</p>}
          </div>
          <div className="actions">
            {scanning ? (
              <button className="primary" onClick={() => camera.current?.abort()}>{t.stop}</button>
            ) : (
              <button className="primary" disabled={!hasCamera} onClick={startCamera}>{t.live}</button>
            )}
            {scanning && torch && (
              <button
                aria-pressed={torch.on}
                onClick={() => {
                  void torch.set(!torch.on);
                  setTorch({ ...torch, on: !torch.on });
                }}
              >
                {t.light}
              </button>
            )}
            <label className="button" hidden={scanning}>
              {t.photo}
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
          </div>
          <form className="actions" onSubmit={submitTyped}>
            <input className="mono" name="barcode" inputMode="numeric" autoComplete="off" aria-label={t.typeCode} placeholder={t.typeCode} />
            <button>{t.check}</button>
          </form>
          <div role="status">
            {status && <p className="muted">{status}</p>}
            {error && <p className="warn">{error}</p>}
            {result && <Result result={result} />}
          </div>
        </Card>

        <Card title={t.coverage}>
          {entries.length === 0 ? (
            <p className="muted">{t.empty}</p>
          ) : (
            <>
              <p>
                <strong className="mono big">{complete}/{entries.length}</strong> {t.coverageOf}
              </p>
              <ul className="entries">
                {entries.map((entry) => (
                  <li key={entry.barcode}>
                    <span className={entry.complete ? 'dot ok' : 'dot'} aria-label={entry.complete ? t.complete : t.incomplete} role="img" />
                    <span>
                      {entry.name ?? t.notFound}
                      <small className="mono muted">{entry.barcode} · {entry.quantityText ?? t.noQuantity}</small>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="actions">
                <button onClick={copyReport}>{t.copy}</button>
                <button onClick={clear}>{t.clear}</button>
              </div>
            </>
          )}
          {report && (
            <>
              <p className="muted" role="status">{copied ? t.copied : t.copyFailed}</p>
              <textarea className="mono" readOnly rows={8} value={report} aria-label={t.copy} />
            </>
          )}
        </Card>
      </main>
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Result({ result }: { result: LookupResult }) {
  const { product, needsConfirmation, complete, steps } = result;
  return (
    <div className="result">
      {product ? (
        <div className="product">
          {product.imageUrl && <img src={product.imageUrl} alt="" />}
          <div>
            <strong>{product.name ?? t.noName}</strong>
            <span className="muted">{[product.brand, product.quantityText ?? t.noQuantity].filter(Boolean).join(' · ')}</span>
            {product.quantity && (
              <span className="mono muted">
                {product.quantity.packageQty * product.quantity.packCount} {product.quantity.baseUnit}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="warn">{t.notFound}</p>
      )}
      {product && (
        <p className={complete && !needsConfirmation ? 'good' : 'warn'}>
          {needsConfirmation ? t.confirm : complete ? t.complete : t.incomplete}
        </p>
      )}
      <ul className="steps mono muted">
        {steps.map((step) => (
          <li key={step.source}>{step.source}: {step.status}{step.cached ? ' (cache)' : ` ${step.ms} ms`}</li>
        ))}
      </ul>
    </div>
  );
}

function describe(cause: unknown): string {
  return cause instanceof Error ? `${cause.name} ${cause.message}`.trim() : String(cause);
}

function describeScan(scan: ScanStats): string {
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

function buildReport(entries: DiagnosticEntry[], me: Me | null, cameraError: string | null, scans: ScanStats[]): string {
  const lines = entries.map((entry) =>
    [entry.barcode, entry.method, entry.complete ? 'OK' : 'INCOMPLETE', entry.sources.join('+') || '-', entry.name ?? '-', entry.quantityText ?? '-'].join(' | '),
  );
  return [
    `PriceDeck ${me?.version ?? '?'}`,
    `Browser: ${navigator.userAgent}`,
    `Secure: ${window.isSecureContext} | Camera API: ${hasCamera} | HA user: ${me?.fromHomeAssistant ?? '?'}`,
    `Camera error: ${cameraError ?? 'none'}`,
    ...scans.map((scan) => `Live scan: ${describeScan(scan)}`),
    `Coverage: ${entries.filter((entry) => entry.complete).length}/${entries.length}`,
    ...lines,
  ].join('\n');
}

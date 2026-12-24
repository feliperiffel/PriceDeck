import { useEffect, useState } from 'react';
import type { CaptureMethod, DiagnosticEntry, LookupProduct, LookupResult, Me } from '../../shared/types.ts';
import { api } from '../api.ts';
import { t } from '../i18n.ts';
import { describeScan, hasLiveCamera, ScanButton } from '../components/ScanButton.tsx';
import type { ScanStats } from '../scanner.ts';

/** Shows what works on this phone and how many products the sources know. */
export function SetupCheck({ active, me }: { active: boolean; me: Me | null }) {
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scans, setScans] = useState<ScanStats[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.diagnostics().then(setEntries, () => setError(t.failed));
  }, []);

  async function check(barcode: string, method: CaptureMethod) {
    setResult(null);
    setError(null);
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

  return (
    <>
      <section>
        <h3>{t.title}</h3>
        <p className="muted">{t.intro}</p>
        <dl>
          <dt>{t.user}</dt>
          <dd>{me ? `${me.displayName}${me.fromHomeAssistant ? '' : ` (${t.userLocal})`}` : '…'}</dd>
          <dt>{t.secure}</dt>
          <dd>{window.isSecureContext ? t.yes : t.no}</dd>
          <dt>{t.camera}</dt>
          <dd>{hasLiveCamera ? t.yes : t.no}</dd>
        </dl>
        {!hasLiveCamera && <p className="muted">{t.cameraNeedsHttps}</p>}
        <ScanButton
          active={active}
          showDetails
          onBarcode={check}
          onScan={(scan) => setScans((all) => [...all, scan].slice(-10))}
          onCameraError={setCameraError}
        />
        <div role="status">
          {status && <p className="muted">{status}</p>}
          {error && <p className="warn">{error}</p>}
        </div>
        {result && <Result result={result} />}
      </section>
      <section>
        <h3>{t.coverage}</h3>
        {entries.length === 0 ? (
          <p className="muted">{t.empty}</p>
        ) : (
          <>
            <p>
              <strong className="mono big">{entries.filter((entry) => entry.complete).length}/{entries.length}</strong> {t.coverageOf}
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
              <button type="button" onClick={copyReport}>{t.copy}</button>
              <button type="button" onClick={clear}>{t.clear}</button>
            </div>
          </>
        )}
        {report && (
          <>
            <p className="muted" role="status">{copied ? t.copied : t.copyFailed}</p>
            <textarea className="mono" readOnly rows={8} value={report} aria-label={t.copy} />
          </>
        )}
      </section>
    </>
  );
}

function Result({ result }: { result: LookupResult }) {
  const { product, suggestion, complete, steps } = result;
  return (
    <div className="stack">
      {product ? <Summary product={product} /> : <p className="warn">{t.notFound}</p>}
      {product && <p className={complete ? 'good' : 'warn'}>{complete ? t.complete : t.incomplete}</p>}
      {suggestion && <p className="muted">{t.doubtful} {[suggestion.name, suggestion.quantityText].filter(Boolean).join(' · ')}</p>}
      <ul className="mono muted">
        {steps.map((step) => (
          <li key={step.source}>{step.source}: {step.status}{step.cached ? ' (cache)' : ` ${step.ms} ms`}</li>
        ))}
      </ul>
    </div>
  );
}

function Summary({ product }: { product: LookupProduct }) {
  return (
    <div className="product">
      {product.imageUrl && <img className="thumb" src={product.imageUrl} alt="" />}
      <div>
        <strong>{product.name ?? t.noName}</strong>
        <span className="muted">{[product.brand, product.quantityText ?? t.noQuantity].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
  );
}

function buildReport(entries: DiagnosticEntry[], me: Me | null, cameraError: string | null, scans: ScanStats[]): string {
  const lines = entries.map((entry) =>
    [entry.barcode, entry.method, entry.complete ? 'OK' : 'INCOMPLETE', entry.sources.join('+') || '-', entry.name ?? '-', entry.quantityText ?? '-'].join(' | '),
  );
  return [
    `PriceDeck ${me?.version ?? '?'}`,
    `Browser: ${navigator.userAgent}`,
    `Secure: ${window.isSecureContext} | Camera API: ${hasLiveCamera} | HA user: ${me?.fromHomeAssistant ?? '?'}`,
    `Camera error: ${cameraError ?? 'none'}`,
    ...scans.map((scan) => `Live scan: ${describeScan(scan)}`),
    `Coverage: ${entries.filter((entry) => entry.complete).length}/${entries.length}`,
    ...lines,
  ].join('\n');
}

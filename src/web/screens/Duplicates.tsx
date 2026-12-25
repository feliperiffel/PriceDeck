import { useState } from 'react';
import type { BarcodeConflict, ProductSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ProductCard } from '../components/ProductCard.tsx';
import { formatDate } from '../format.ts';
import { t } from '../i18n.ts';
import type { BaseProps } from './Browser.tsx';
import { Status } from './parts.tsx';

/** Barcodes read for two products. A person decides which one keeps each barcode. */
export function Duplicates({ conflicts, failed, current, onOpen, onChange }: Pick<BaseProps, 'current' | 'onOpen'> & {
  /** Null until loaded. */
  conflicts: BarcodeConflict[] | null;
  failed: boolean;
  onChange: (conflicts: BarcodeConflict[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notSaved, setNotSaved] = useState(false);

  async function keep(conflict: BarcodeConflict, product: ProductSummary) {
    if (!window.confirm(`${t.keepConfirm}\n${conflict.barcode} → ${product.name}`)) return;
    setBusy(true);
    setNotSaved(false);
    try {
      onChange(await api.resolveConflict(conflict.id, product.id));
    } catch {
      setNotSaved(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="muted">{t.duplicatesHelp}</p>
      <Status message={failed || notSaved ? { text: t.failed, ok: false } : null} />
      {!conflicts && !failed && <p className="muted" role="status">{t.loading}</p>}
      {conflicts?.length === 0 && <section className="empty"><p className="good">✓ {t.noDuplicates}</p></section>}
      {conflicts?.map((conflict) => (
        <section key={conflict.id}>
          <div>
            <strong className="mono barcode">{conflict.barcode}</strong>
            <small className="muted"> · {formatDate(conflict.createdAt)}</small>
          </div>
          {[conflict.owner, conflict.other].map((product) => (
            <div className="stack" key={product.id}>
              <small className="muted">{product === conflict.owner ? t.hasBarcode : t.wantsBarcode}</small>
              <ProductCard product={{ ...product, hasDuplicate: false }} current={current?.id === product.id} onOpen={(id) => onOpen({ kind: 'product', id })} />
              <button type="button" disabled={busy} onClick={() => keep(conflict, product)}>{product === conflict.owner ? t.keepHere : t.moveHere}</button>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

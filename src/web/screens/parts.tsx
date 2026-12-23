import { useState, type ReactNode } from 'react';
import { formatMoney, formatPpsu } from '../../shared/price.ts';
import type { PriceView } from '../../shared/types.ts';
import { formatDate, isOldPrice } from '../format.ts';
import { locale, t } from '../i18n.ts';

export function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img className="thumb" src={url} alt="" onError={() => setFailed(true)} /> : <span className="thumb" aria-hidden="true" />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export interface Message {
  text: string;
  ok: boolean;
}

export function Status({ message }: { message: Message | null | undefined }) {
  return <div role="status">{message && <p className={message.ok ? 'good' : 'warn'}>{message.text}</p>}</div>;
}

/** Average from 0 to 5. The count is left out for the rating of one person. */
export function Score({ average, count }: { average: number | null; count?: number }) {
  if (average === null) return null;
  const value = average.toLocaleString(locale, { maximumFractionDigits: 2 });
  return (
    <span className="score">
      <span aria-hidden="true">★</span> <span aria-label={`${value}/5`} role="img">{value}</span>
      {count !== undefined && <small> ({count})</small>}
    </span>
  );
}

/** Prices older than a month are pointed out, because they may have changed. */
export function PriceDate({ date, onlyOld }: { date: string; onlyOld?: boolean }) {
  if (isOldPrice(date)) return <span className="warn">{t.oldPrice}: {formatDate(date)}</span>;
  return onlyOld ? null : <>{formatDate(date)}</>;
}

/** Prices of a group, best first. */
export function Comparison({ title, prices, productId, onProduct, children }: {
  title: string;
  prices: PriceView[];
  /** The product on the screen, shown in bold. */
  productId?: string;
  onProduct?: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <section>
      <h3>{title}</h3>
      {prices.length === 0 && <p className="muted">{t.noPrices}</p>}
      <ul className="entries">
        {prices.map((entry, index) => {
          const row = (
            <>
              <span>
                {entry.productId === productId ? <strong>{entry.productName}</strong> : entry.productName}
                <small className="muted">
                  {entry.storeName}{entry.needsLoyalty && ` · ${t.loyaltyShort}`} · <PriceDate date={entry.observedAt} />
                </small>
                <Score average={entry.avgRating} count={entry.ratingCount} />
              </span>
              <span className="amounts mono">
                <span className={index === 0 ? 'good' : undefined}>{formatPpsu(entry.ppsu, entry.baseUnit, entry.currency, locale)}</span>
                <small className="muted">{formatMoney(entry.price, entry.currency, locale)}</small>
              </span>
            </>
          );
          const opens = onProduct && entry.productId !== productId;
          return (
            <li key={`${entry.productId}-${entry.storeId}`}>
              {opens ? (
                <button type="button" className="row price-row" onClick={() => onProduct(entry.productId)}>{row}</button>
              ) : (
                <div className="row price-row">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
      {children}
    </section>
  );
}

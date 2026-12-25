import { useState, type ReactNode } from 'react';
import { formatMoney, formatPpsu } from '../../shared/price.ts';
import type { FriendPrice, PriceView } from '../../shared/types.ts';
import { photoUrl } from '../database.ts';
import { formatDate, isOldPrice } from '../format.ts';
import { locale, t } from '../i18n.ts';

export function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img className="thumb" src={photoUrl(url)} alt="" onError={() => setFailed(true)} /> : <span className="thumb" aria-hidden="true" />;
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

/** What friends paid, apart from the prices registered here. */
export function FriendPrices({ prices }: { prices: FriendPrice[] }) {
  if (prices.length === 0) return null;
  return (
    <details>
      <summary>{t.friendPrices} <span className="muted">{prices.length}</span></summary>
      <ul className="entries">
        {prices.map((entry, index) => (
          <li key={index}>
            <div className="row price-row">
              <span>
                {entry.productName}
                <small className="muted">
                  {entry.friendName} · {entry.storeName}{entry.needsLoyalty && ` · ${t.loyaltyShort}`} · <PriceDate date={entry.observedOn} />
                </small>
              </span>
              <span className="amounts mono">
                <span>{formatPpsu(entry.ppsu, entry.baseUnit, entry.currency, locale)}</span>
                <small className="muted">{formatMoney(entry.price, entry.currency, locale)}</small>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Prices of a group, best first. */
export function Prices({ prices, productId, onProduct }: {
  prices: PriceView[];
  /** The product on the screen, shown in bold. */
  productId?: string;
  onProduct: (id: string) => void;
}) {
  if (prices.length === 0) return <p className="muted">{t.noPrices}</p>;
  return (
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
        const opens = entry.productId !== productId;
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
  );
}

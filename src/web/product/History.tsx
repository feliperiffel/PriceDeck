import type { BaseUnit } from '../../shared/quantity.ts';
import { formatMoney, formatPpsu } from '../../shared/price.ts';
import type { PriceEntry, ProductHistory } from '../../shared/types.ts';
import { formatDate } from '../format.ts';
import { locale, t } from '../i18n.ts';
import { Score } from '../screens/parts.tsx';

/** What was sent before, closed until someone asks for it. */
export function History({ history, ratings, baseUnit, onRemove }: {
  history: PriceEntry[];
  ratings: ProductHistory['ratings'];
  baseUnit: BaseUnit;
  onRemove: (entry: PriceEntry) => void;
}) {
  return (
    <>
      {history.length > 0 && (
        <details>
          <summary>{t.priceHistory} <span className="muted">{history.length}</span></summary>
          <ul className="entries">
            {history.map((entry) => (
              <li key={entry.id} className="price-row">
                <span>
                  {entry.storeName}
                  <small className="muted">{[formatDate(entry.observedAt), entry.userName].filter(Boolean).join(' · ')}</small>
                  <PromoInfo entry={entry} />
                </span>
                <span className="amounts mono">
                  <span>{formatMoney(entry.promo ?? entry.regular, entry.currency, locale)}</span>
                  <small className="muted">{formatPpsu(entry.ppsu, baseUnit, entry.currency, locale)}</small>
                </span>
                <button type="button" className="icon" aria-label={`${t.deletePrice}: ${entry.storeName}, ${formatDate(entry.observedAt)}`} onClick={() => onRemove(entry)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {ratings.length > 0 && (
        <details>
          <summary>{t.ratings} <span className="muted">{ratings.length}</span></summary>
          <ul className="entries">
            {ratings.map((entry) => (
              <li key={entry.userName + entry.recordedAt} className="price-row">
                <span>
                  {entry.userName}
                  {entry.note && <small className="note">“{entry.note}”</small>}
                </span>
                <span className="amounts"><Score average={entry.rating} /></span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function PromoInfo({ entry }: { entry: PriceEntry }) {
  const parts = [
    entry.promo !== null && `${t.regularPrice} ${formatMoney(entry.regular, entry.currency, locale)}`,
    entry.promoLabel,
    entry.requiresLoyalty && t.loyaltyShort,
    entry.promoEndsAt && `${t.promoEndsAt.toLowerCase()} ${formatDate(entry.promoEndsAt)}`,
    entry.deposit > 0 && `${t.deposit.toLowerCase()} ${formatMoney(entry.deposit, entry.currency, locale)}`,
  ].filter(Boolean);
  return parts.length ? <small className="muted">{parts.join(' · ')}</small> : null;
}

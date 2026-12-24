import type { ReactNode } from 'react';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import type { ProductSummary } from '../../shared/types.ts';
import { locale, t } from '../i18n.ts';
import { PriceDate, Score, Thumb } from '../screens/parts.tsx';

/** The frame of every product card: photo, details on the left and price on the right. */
export function Card({ imageUrl, title, children, side, onOpen }: {
  imageUrl: string | null;
  title: string;
  children?: ReactNode;
  side?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="product-card" onClick={onOpen}>
      <Thumb key={imageUrl} url={imageUrl} />
      <span className="about">
        <strong>{title}</strong>
        {children}
      </span>
      {side && <span className="side">{side}</span>}
    </button>
  );
}

export function ProductCard({ product, onOpen }: { product: ProductSummary; onOpen: (id: string) => void }) {
  const { best } = product;
  return (
    <Card
      imageUrl={product.imageUrl}
      title={product.name}
      onOpen={() => onOpen(product.id)}
      side={best && (
        <>
          <span className="store">{best.storeName}</span>
          <strong className="price-box">{formatMoney(best.price, best.currency, locale)}</strong>
          <span className="good mono">{formatPpsu(best.ppsu, best.baseUnit, best.currency, locale)}</span>
          {best.needsLoyalty && <small className="muted">{t.loyaltyShort}</small>}
          <small><PriceDate date={best.observedAt} onlyOld /></small>
        </>
      )}
    >
      <span className="facts">
        <Score average={product.avgRating} />
        <small className="muted">{formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale)}</small>
      </span>
      {product.note && <small className="note">{t.noteShort}: {product.note}</small>}
    </Card>
  );
}

import type { ReactNode } from 'react';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import type { GroupSummary, PriceView, ProductSummary } from '../../shared/types.ts';
import { locale, t } from '../i18n.ts';
import { Icon } from './Icon.tsx';
import { PriceDate, Score, Thumb } from '../screens/parts.tsx';

/** The frame of every product card: photo, details on the left and price on the right. */
export function Card({ imageUrl, title, children, side, icon, current, onOpen }: {
  imageUrl?: string | null;
  title: string;
  children?: ReactNode;
  side?: ReactNode;
  /** Shown in place of the photo. */
  icon?: ReactNode;
  /** Open next to the list, on wide screens. */
  current?: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="product-card" aria-current={current || undefined} onClick={onOpen}>
      {icon ? <span className="thumb card-icon">{icon}</span> : <Thumb key={imageUrl} url={imageUrl ?? null} />}
      <span className="about">
        <strong>{title}</strong>
        {children}
      </span>
      {side && <span className="side">{side}</span>}
    </button>
  );
}

export function ProductCard({ product, current, onOpen }: { product: ProductSummary; current?: boolean; onOpen: (id: string) => void }) {
  return (
    <Card
      imageUrl={product.imageUrl}
      title={product.name}
      current={current}
      onOpen={() => onOpen(product.id)}
      side={product.best && <BestPrice best={product.best} />}
    >
      <span className="facts">
        <Score average={product.avgRating} />
        <small className="muted">{formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale)}</small>
      </span>
      {product.hasDuplicate && <small className="warn">⚠ {t.duplicateBarcode}</small>}
      {product.note && <small className="note">{t.noteShort}: {product.note}</small>}
    </Card>
  );
}

export function GroupCard({ group, current, onOpen }: { group: GroupSummary; current?: boolean; onOpen: (id: string) => void }) {
  return (
    <Card
      imageUrl={group.imageUrl}
      icon={group.imageUrl ? undefined : <Icon name="compare" size={36} />}
      title={group.name}
      current={current}
      onOpen={() => onOpen(group.id)}
      side={group.best && <BestPrice best={group.best} />}
    >
      <small className="group-name">{t.group} · {group.productCount} {t.products[group.productCount === 1 ? 0 : 1]}</small>
      <small className="muted">{group.best ? group.best.productName : t.noGroupPrices}</small>
    </Card>
  );
}

function BestPrice({ best }: { best: PriceView }) {
  return (
    <>
      <span className="store">{best.storeName}</span>
      <strong className="price-box">{formatMoney(best.price, best.currency, locale)}</strong>
      <span className="good mono">{formatPpsu(best.ppsu, best.baseUnit, best.currency, locale)}</span>
      {best.needsLoyalty && <small className="muted">{t.loyaltyShort}</small>}
      <small><PriceDate date={best.observedAt} onlyOld /></small>
    </>
  );
}

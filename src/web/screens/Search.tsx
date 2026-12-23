import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, GroupView, PriceEntry, ProductHistory, ProductSummary, ScanResult } from '../../shared/types.ts';
import { api } from '../api.ts';
import { formatDate } from '../format.ts';
import { locale, t } from '../i18n.ts';
import { Scanner } from '../Scanner.tsx';
import { fromScan, type Opened } from './Add.tsx';
import { Comparison, PriceDate, Score, Status, Thumb } from './parts.tsx';

type Page = { kind: 'product' | 'group'; id: string };

interface Props {
  active: boolean;
  /** Counts the taps on the tab: each one goes back to the results. */
  taps: number;
  onAdd: (product: Opened | null) => void;
}

export function Search({ active, taps, onAdd }: Props) {
  const [pages, setPages] = useState<Page[]>([]);
  const page = pages.at(-1);

  useEffect(() => setPages([]), [taps]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would take it as a cleanup.
    window.scrollTo(0, 0);
  }, [page]);

  const open = (kind: Page['kind']) => (id: string) => setPages((all) => [...all, { kind, id }]);
  const back = () => setPages((all) => all.slice(0, -1));
  return (
    <>
      {/* Stays mounted, so going back keeps the search. */}
      <div className="stack" hidden={!!page}>
        <Results active={active && !page} onProduct={open('product')} onGroup={open('group')} onAdd={onAdd} />
      </div>
      {page && <button type="button" className="link" onClick={back}>← {t.back}</button>}
      {page?.kind === 'product' && (
        <ProductDetails key={page.id} id={page.id} active={active} onProduct={open('product')} onGroup={open('group')} onAdd={onAdd} />
      )}
      {page?.kind === 'group' && <GroupDetails key={page.id} id={page.id} active={active} onProduct={open('product')} />}
    </>
  );
}

const TYPING_PAUSE_MS = 250;

function Results({ active, onProduct, onGroup, onAdd }: {
  active: boolean;
  onProduct: (id: string) => void;
  onGroup: (id: string) => void;
  onAdd: (product: Opened | null) => void;
}) {
  const [text, setText] = useState('');
  const [products, setProducts] = useState<ProductSummary[] | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanRequest, setScanRequest] = useState(0);
  const [unknown, setUnknown] = useState<ScanResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const query = text.trim();
  const isCode = /^[\d\s-]{6,}$/.test(query);

  const search = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [found, allGroups] = await Promise.all([api.search(query), api.groups()]);
      // An older answer may arrive after a newer one.
      if (request !== latest.current) return;
      setProducts(found);
      setGroups(allGroups);
      setError(null);
    } catch {
      if (request === latest.current) setError(t.failed);
    }
  }, [query]);

  useEffect(() => {
    if (!active || isCode) return;
    const timer = setTimeout(search, query ? TYPING_PAUSE_MS : 0);
    return () => clearTimeout(timer);
  }, [active, isCode, query, search]);

  useEffect(() => {
    if (!active) setScanning(false);
  }, [active]);

  async function findBarcode(barcode: string) {
    setScanning(false);
    setUnknown(null);
    setError(null);
    setStatus(t.searching);
    try {
      const result = await api.scan(barcode);
      if (result.existing) onProduct(result.existing.id);
      else setUnknown(result);
    } catch {
      setError(t.failed);
    } finally {
      setStatus(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const barcode = normalizeBarcode(query);
    if (barcode) return void findBarcode(barcode);
    if (isCode) return setError(t.invalid);
    void search();
  }

  const words = fold(query).split(/\s+/).filter(Boolean);
  const matchingGroups = words.length ? groups.filter((group) => words.every((word) => fold(group.name).includes(word))).slice(0, 8) : [];

  return (
    <>
      <form className="search-bar" onSubmit={submit} role="search">
        <input
          type="search"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
            setUnknown(null);
          }}
          autoComplete="off"
          enterKeyHint="search"
          aria-label={t.searchPlaceholder}
          placeholder={t.searchPlaceholder}
        />
        <button
          type="button"
          className="primary"
          aria-label={t.scanBarcode}
          aria-pressed={scanning}
          onClick={() => {
            setUnknown(null);
            setScanning(!scanning);
            if (!scanning) setScanRequest((count) => count + 1);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 8v8M10.300 8v8M13.700 8v8M17 8v8" />
          </svg>
        </button>
      </form>
      {scanning && (
        <section>
          <Scanner active={active} startRequest={scanRequest} onBarcode={findBarcode} />
        </section>
      )}
      {status && <p className="muted" role="status">{status}</p>}
      <Status message={error ? { text: error, ok: false } : null} />
      {unknown && (
        <section>
          <h3>{unknown.lookup?.product?.name ?? t.notFound}</h3>
          <p className="muted">{t.notRegistered} <span className="mono">{unknown.barcode}</span></p>
          <button type="button" className="primary" onClick={() => onAdd(fromScan(unknown))}>{t.addProduct}</button>
        </section>
      )}
      {matchingGroups.length > 0 && (
        <div className="chips" role="group" aria-label={t.groups}>
          {matchingGroups.map((group) => (
            <button type="button" key={group.id} onClick={() => onGroup(group.id)}>{group.name} <span className="muted">{group.productCount}</span></button>
          ))}
        </div>
      )}
      {products && !isCode && !unknown && (
        <>
          {!query && products.length > 0 && <h3>{t.recent}</h3>}
          <ul className="cards">
            {products.map((product) => (
              <li key={product.id}><ProductCard product={product} onOpen={onProduct} /></li>
            ))}
          </ul>
          {products.length === 0 && matchingGroups.length === 0 && (
            <section>
              <p className="muted">{query ? t.noMatches : t.noProducts}</p>
              <button type="button" className="primary" onClick={() => onAdd(null)}>{t.addProduct}</button>
            </section>
          )}
        </>
      )}
    </>
  );
}

function ProductCard({ product, onOpen }: { product: ProductSummary; onOpen: (id: string) => void }) {
  const { best } = product;
  return (
    <button type="button" className="product-card" onClick={() => onOpen(product.id)}>
      <Thumb url={product.imageUrl} />
      <span className="about">
        <strong>{product.name}</strong>
        <small className="muted">
          {[formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale), product.groupName].filter(Boolean).join(' · ')}
        </small>
        <Score average={product.avgRating} count={product.ratingCount} />
        {product.note && <small className="note">“{product.note}”</small>}
      </span>
      {best && (
        <span className="best">
          <span className="store">{best.storeName}</span>
          <strong>{formatMoney(best.price, best.currency, locale)}</strong>
          <span className="good mono">{formatPpsu(best.ppsu, best.baseUnit, best.currency, locale)}</span>
          <small className="muted">
            {best.needsLoyalty && <>{t.loyaltyShort}<br /></>}
            <PriceDate date={best.observedAt} onlyOld />
          </small>
        </span>
      )}
    </button>
  );
}

function ProductDetails({ id, active, onProduct, onGroup, onAdd }: {
  id: string;
  active: boolean;
  onProduct: (id: string) => void;
  onGroup: (id: string) => void;
  onAdd: (product: Opened) => void;
}) {
  const [details, setDetails] = useState<ProductHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDetails(await api.history(id));
      setError(null);
    } catch {
      setError(t.failed);
    }
  }, [id]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  async function remove(entry: PriceEntry) {
    const price = `${entry.storeName}, ${formatMoney(entry.promo ?? entry.regular, entry.currency, locale)}, ${formatDate(entry.observedAt)}`;
    if (!window.confirm(`${t.deletePriceConfirm}\n${price}`)) return;
    try {
      await api.deletePrice(entry.id);
      await load();
    } catch {
      setError(t.failed);
    }
  }

  const failure = error && (
    <p className="warn">{error} <button type="button" className="link" onClick={load}>{t.retry}</button></p>
  );
  if (!details) return failure || <p className="muted" role="status">{t.loading}</p>;

  const { product, groupPrices, history, ratings } = details;
  return (
    <>
      {failure}
      <section>
        <div className="product">
          <Thumb url={product.imageUrl} />
          <div>
            <strong>{product.name}</strong>
            <span className="muted">{[product.brand, formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale)].filter(Boolean).join(' · ')}</span>
            {product.barcodes.map((barcode) => <span className="mono muted" key={barcode}>{barcode}</span>)}
            <Score average={product.avgRating} count={product.ratingCount} />
          </div>
        </div>
        {ratings.length > 0 && (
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
        )}
        <button type="button" className="primary" onClick={() => onAdd({ existing: product })}>{t.addPriceOrRating}</button>
      </section>

      {product.group && (
        <Comparison title={product.group.name} prices={groupPrices} productId={product.id} onProduct={onProduct}>
          <button type="button" className="link" onClick={() => onGroup(product.group!.id)}>{t.seeGroup}</button>
        </Comparison>
      )}

      <section>
        <h3>{t.priceHistory}</h3>
        {history.length === 0 ? (
          <p className="muted">{t.noPrices}</p>
        ) : (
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
                  <small className="muted">{formatPpsu(entry.ppsu, product.baseUnit, entry.currency, locale)}</small>
                </span>
                <button type="button" className="icon" aria-label={`${t.deletePrice}: ${entry.storeName}, ${formatDate(entry.observedAt)}`} onClick={() => remove(entry)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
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

function GroupDetails({ id, active, onProduct }: { id: string; active: boolean; onProduct: (id: string) => void }) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api.group(id).then(setGroup, () => setFailed(true));
  }, [id]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  if (failed) return <p className="warn">{t.failed} <button type="button" className="link" onClick={load}>{t.retry}</button></p>;
  if (!group) return <p className="muted" role="status">{t.loading}</p>;
  return (
    <>
      <Comparison title={group.name} prices={group.prices} onProduct={onProduct} />
      {group.withoutPrice.length > 0 && (
        <section>
          <h3>{t.withoutPrice}</h3>
          <div className="chips">
            {group.withoutPrice.map((product) => (
              <button type="button" key={product.id} onClick={() => onProduct(product.id)}>{product.name}</button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

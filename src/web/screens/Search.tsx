import { useCallback, useEffect, useRef, useState } from 'react';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, GroupView, PriceEntry, ProductHistory, ProductSummary, RecentItem } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { Card, ProductCard } from '../components/ProductCard.tsx';
import { looksLikeBarcode, SearchBar } from '../components/SearchBar.tsx';
import { formatDate } from '../format.ts';
import { locale, t } from '../i18n.ts';
import { fromScan, type Opened } from './Add.tsx';
import { Comparison, Score, Status, Thumb } from './parts.tsx';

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

/** Looking something up never leaves this screen: it goes to the top of the recent list. */
function Results({ active, onProduct, onGroup, onAdd }: {
  active: boolean;
  onProduct: (id: string) => void;
  onGroup: (id: string) => void;
  onAdd: (product: Opened | null) => void;
}) {
  const [text, setText] = useState('');
  const [recent, setRecent] = useState<RecentItem[] | null>(null);
  const [found, setFound] = useState<{ query: string; products: ProductSummary[]; groups: Group[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const latestRecent = useRef(0);
  const query = text.trim();
  const isCode = looksLikeBarcode(query);

  const search = useCallback(async () => {
    if (!query) return;
    const request = ++latest.current;
    try {
      const [products, groups] = await Promise.all([api.search(query), api.groups()]);
      // An older answer may arrive after a newer one.
      if (request !== latest.current) return;
      setFound({ query, products, groups });
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    }
  }, [query]);

  /** Returns false when it failed. An older answer never replaces a newer one. */
  const updateRecent = useCallback(async (answer: Promise<RecentItem[]>) => {
    const request = ++latestRecent.current;
    try {
      const items = await answer;
      if (request === latestRecent.current) setRecent(items);
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, []);

  useEffect(() => {
    if (active) void updateRecent(api.recent());
  }, [active, updateRecent]);

  useEffect(() => {
    if (!active || isCode || !query) return;
    const timer = setTimeout(search, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [active, isCode, query, search]);

  async function findBarcode(barcode: string) {
    setSearching(true);
    if (await updateRecent(api.addRecent({ barcode }))) {
      setText('');
      window.scrollTo(0, 0);
    }
    setSearching(false);
  }

  function openFound(id: string) {
    void updateRecent(api.addRecent({ productId: id }));
    onProduct(id);
  }

  async function register(barcode: string) {
    try {
      onAdd(fromScan(await api.scan(barcode)));
    } catch {
      setFailed(true);
    }
  }

  const words = fold(query).split(/\s+/).filter(Boolean);
  const groups = found?.groups.filter((group) => words.every((word) => fold(group.name).includes(word))).slice(0, 8) ?? [];
  const showResults = !!query && !isCode;

  return (
    <>
      <SearchBar text={text} onText={setText} onSearch={search} onBarcode={findBarcode} active={active} />
      {searching && <p className="muted" role="status">{t.searching}</p>}
      <Status message={failed ? { text: t.failed, ok: false } : null} />
      {showResults ? found && (
        <>
          {groups.length > 0 && (
            <div className="chips" role="group" aria-label={t.groups}>
              {groups.map((group) => (
                <button type="button" key={group.id} onClick={() => onGroup(group.id)}>{group.name} <span className="muted">{group.productCount}</span></button>
              ))}
            </div>
          )}
          <ul className="cards">
            {found.products.map((product) => (
              <li key={product.id}><ProductCard product={product} onOpen={openFound} /></li>
            ))}
          </ul>
          {found.query === query && found.products.length === 0 && groups.length === 0 && (
            <section>
              <p className="muted">{t.noMatches}</p>
              <button type="button" className="primary" onClick={() => onAdd(null)}>{t.addProduct}</button>
            </section>
          )}
        </>
      ) : (
        <>
          <h3 className="with-icon"><Icon name="recent" size={22} />{t.recent}</h3>
          {recent?.length === 0 && <p className="muted">{t.noRecent}</p>}
          <ul className="cards">
            {recent?.map((item) => (
              <li key={item.product ? item.product.id : item.barcode}>
                {item.product ? (
                  <ProductCard product={item.product} onOpen={onProduct} />
                ) : (
                  <Card
                    imageUrl={item.imageUrl}
                    title={item.name ?? t.notFound}
                    side={<span className="store group-name">{t.tabs.add}</span>}
                    onOpen={() => register(item.barcode)}
                  >
                    <small className="mono muted">{item.barcode}</small>
                    <small className="muted">{t.notRegistered}</small>
                  </Card>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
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

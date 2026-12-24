import { useCallback, useEffect, useRef, useState } from 'react';
import { fold } from '../../shared/text.ts';
import type { Group, GroupView, ProductDetail, ProductSummary, RecentItem, RecentRequest } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { Card, GroupCard, ProductCard } from '../components/ProductCard.tsx';
import { looksLikeBarcode, SearchBar } from '../components/SearchBar.tsx';
import { useDesktop } from '../desktop.ts';
import { t } from '../i18n.ts';
import { useLists } from '../lists.ts';
import { ProductPage, type ProductPageProps } from '../product/ProductPage.tsx';
import { fromScan, type Opened } from './Add.tsx';
import { Prices, Status } from './parts.tsx';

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
  const lists = useLists(active);
  const unsaved = useRef(false);
  const desktop = useDesktop();

  useEffect(() => {
    // Something typed and not sent stays on the screen. On a wide screen the results are always there.
    if (!unsaved.current && !desktop) setPages([]);
  }, [taps]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would take it as a cleanup.
    window.scrollTo(0, 0);
  }, [page]);

  function go(change: (all: Page[]) => Page[]) {
    if (!unsaved.current || window.confirm(t.leaveConfirm)) setPages(change);
  }
  function openProduct(id: string) {
    go((all) => [...all, { kind: 'product', id }]);
  }
  function openFromList(next: Page) {
    if (next.kind !== page?.kind || next.id !== page.id) go(() => [next]);
  }

  return (
    <>
      {/* Stays mounted, so going back keeps the search. */}
      <div className="stack side-list" hidden={!!page && !desktop}>
        <Results active={active && (!page || desktop)} current={page} changes={lists.groups} onOpen={openFromList} onAdd={onAdd} />
      </div>
      <div className="detail" key={page?.id}>
        {pages.length > (desktop ? 1 : 0) && (
          <button type="button" className="link" onClick={() => go((all) => all.slice(0, -1))}>← {t.back}</button>
        )}
        {page?.kind === 'product' && <ProductDetails id={page.id} active={active} lists={lists} unsaved={unsaved} onProduct={openProduct} />}
        {page?.kind === 'group' && <GroupDetails id={page.id} active={active} onProduct={openProduct} />}
        {!page && desktop && <p className="muted">{t.chooseItem}</p>}
      </div>
    </>
  );
}

const TYPING_PAUSE_MS = 250;

/** Looking something up never leaves this screen: it goes to the top of the recent list. */
function Results({ active, current, changes, onOpen, onAdd }: {
  active: boolean;
  /** What is open next to the list, on wide screens. */
  current: Page | undefined;
  /** A new object each time something is saved, so the prices shown here are loaded again. */
  changes: unknown;
  onOpen: (page: Page) => void;
  onAdd: (product: Opened | null) => void;
}) {
  const desktop = useDesktop();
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

  /** Returns null when it failed. An older answer never replaces a newer one. */
  const updateRecent = useCallback(async (answer: Promise<RecentItem[]>) => {
    const request = ++latestRecent.current;
    try {
      const items = await answer;
      if (request === latestRecent.current) setRecent(items);
      setFailed(false);
      return items;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    if (active) void updateRecent(api.recent());
  }, [active, changes, updateRecent]);

  useEffect(() => {
    if (!active || isCode || !query) return;
    const timer = setTimeout(search, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [active, changes, isCode, query, search]);

  /** Ends the search: what was found goes to the top of the recent list, where a tap opens it. */
  async function bringToTop(item: RecentRequest) {
    setSearching(true);
    const items = await updateRecent(api.addRecent(item));
    if (items) {
      setText('');
      window.scrollTo(0, 0);
      // On a wide screen it opens next to the list, so nobody leaves the search.
      const found = items[0];
      if (desktop && found?.kind === 'product') onOpen({ kind: 'product', id: found.product.id });
      if (desktop && found?.kind === 'group') onOpen({ kind: 'group', id: found.group.id });
    }
    setSearching(false);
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
      <SearchBar text={text} onText={setText} onSearch={search} onBarcode={(barcode) => bringToTop({ barcode })} active={active} />
      {searching && <p className="muted" role="status">{t.searching}</p>}
      <Status message={failed ? { text: t.failed, ok: false } : null} />
      {showResults ? found && (
        <>
          {groups.length > 0 && (
            <div className="chips" role="group" aria-label={t.groups}>
              {groups.map((group) => (
                <button type="button" key={group.id} onClick={() => bringToTop({ groupId: group.id })}>{group.name} <span className="muted">{group.productCount}</span></button>
              ))}
            </div>
          )}
          <ul className="cards">
            {found.products.map((product) => (
              <li key={product.id}><ProductCard product={product} onOpen={(productId) => bringToTop({ productId })} /></li>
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
              <li key={item.kind === 'product' ? item.product.id : item.kind === 'group' ? item.group.id : item.barcode}>
                {item.kind === 'product' ? (
                  <ProductCard product={item.product} current={current?.id === item.product.id} onOpen={(id) => onOpen({ kind: 'product', id })} />
                ) : item.kind === 'group' ? (
                  <GroupCard group={item.group} current={current?.id === item.group.id} onOpen={(id) => onOpen({ kind: 'group', id })} />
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

/** Loads a saved product and opens it in the page shared with + Add. */
function ProductDetails({ id, ...page }: { id: string } & Omit<ProductPageProps, 'opened'>) {
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api.product(id).then((view) => setProduct(view.product), () => setFailed(true));
  }, [id]);

  useEffect(load, [load]);

  if (product) return <ProductPage opened={{ existing: product }} {...page} />;
  if (failed) return <p className="warn">{t.failed} <button type="button" className="link" onClick={load}>{t.retry}</button></p>;
  return <p className="muted" role="status">{t.loading}</p>;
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
      <section>
        <h3>{group.name}</h3>
        <Prices prices={group.prices} onProduct={onProduct} />
      </section>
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

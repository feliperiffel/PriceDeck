import { useCallback, useEffect, useRef, useState } from 'react';
import { fold } from '../../shared/text.ts';
import type { Group, ProductSummary, RecentItem, RecentRequest } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { Card, GroupCard, ProductCard } from '../components/ProductCard.tsx';
import { looksLikeBarcode, SearchBar } from '../components/SearchBar.tsx';
import { useDesktop } from '../desktop.ts';
import { t } from '../i18n.ts';
import { fromScan, type Opened } from './Add.tsx';
import type { BaseProps } from './Browser.tsx';
import { Status } from './parts.tsx';

const TYPING_PAUSE_MS = 250;

/** Looking something up never leaves this screen: it goes to the top of the recent list. */
export function Search({ active, current, lists, onOpen, onAdd }: BaseProps & { onAdd: (product: Opened | null) => void }) {
  /** A new object each time something is saved, so the prices shown here are loaded again. */
  const changes = lists.groups;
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

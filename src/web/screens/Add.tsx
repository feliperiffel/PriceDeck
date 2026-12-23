import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { formatQuantity } from '../../shared/price.ts';
import type { Group, LookupProduct, ProductDetail, Store } from '../../shared/types.ts';
import { api } from '../api.ts';
import { emptyProduct, withSourceData, type ProductDraft } from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { Scanner } from '../Scanner.tsx';
import { ProductPage } from './ProductPage.tsx';
import { Status, Thumb } from './parts.tsx';

export type Opened =
  | { existing: ProductDetail }
  | { existing: null; draft: ProductDraft; suggestion: LookupProduct | null; found: boolean };

/** taps counts how many times the tab was tapped: each one asks for the camera. */
export function Add({ active, taps }: { active: boolean; taps: number }) {
  const [opened, setOpened] = useState<{ key: number; product: Opened } | null>(null);
  const [scanRequest, setScanRequest] = useState(0);
  const [stores, setStores] = useState<Store[]>([]);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const unsaved = useRef(false);
  const nextKey = useRef(0);

  const loadLists = useCallback(async () => {
    try {
      const [allStores, allGroups] = await Promise.all([api.stores(), api.groups()]);
      setStores(allStores);
      setGroups(allGroups);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (active) void loadLists();
  }, [active, opened, loadLists]);

  function scanAgain() {
    unsaved.current = false;
    setOpened(null);
    setScanRequest((count) => count + 1);
  }

  useEffect(() => {
    // Something typed and not sent stays on the screen.
    if (taps > 0 && !unsaved.current) scanAgain();
  }, [taps]);

  return (
    <>
      {loadFailed && (
        <p className="warn">
          {t.failed} <button type="button" className="link" onClick={loadLists}>{t.retry}</button>
        </p>
      )}
      {opened ? (
        <ProductPage
          key={opened.key}
          opened={opened.product}
          stores={stores}
          groups={groups}
          unsaved={unsaved}
          onChanged={loadLists}
          onLeave={scanAgain}
        />
      ) : (
        <Find
          active={active}
          scanRequest={scanRequest}
          onOpen={(product) => {
            setOpened({ key: nextKey.current++, product });
            window.scrollTo(0, 0);
          }}
        />
      )}
    </>
  );
}

function Find({ active, scanRequest, onOpen }: { active: boolean; scanRequest: number; onOpen: (product: Opened) => void }) {
  const [text, setText] = useState('');
  const [matches, setMatches] = useState<ProductDetail[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function findBarcode(barcode: string) {
    setError(null);
    setStatus(t.searching);
    try {
      const { existing, lookup } = await api.scan(barcode);
      if (existing) return onOpen({ existing });
      const empty = emptyProduct(barcode);
      const product = lookup?.product ?? null;
      onOpen({
        existing: null,
        draft: product ? withSourceData(empty, product) : empty,
        suggestion: lookup?.suggestion ?? null,
        found: product !== null,
      });
    } catch {
      setError(t.failed);
    } finally {
      setStatus(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const query = text.trim();
    if (!query) return;
    setMatches(null);
    const barcode = normalizeBarcode(query);
    if (barcode) return findBarcode(barcode);
    if (/^[\d\s-]{6,}$/.test(query)) return setError(t.invalid);
    setError(null);
    setStatus(t.searching);
    try {
      setMatches(await api.search(query));
    } catch {
      setError(t.failed);
    } finally {
      setStatus(null);
    }
  }

  return (
    <>
      <section>
        <Scanner active={active} startRequest={scanRequest} onBarcode={findBarcode} />
        <form className="actions" onSubmit={submit}>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            aria-label={t.codeOrName}
            placeholder={t.codeOrName}
          />
          <button>{t.find}</button>
        </form>
        {status && <p className="muted" role="status">{status}</p>}
        <Status message={error ? { text: error, ok: false } : null} />
      </section>
      {matches && (
        <section>
          <h3>{matches.length ? t.alreadySaved : t.noMatches}</h3>
          <ul className="entries">
            {matches.map((product) => (
              <li key={product.id}>
                <button type="button" className="row" onClick={() => onOpen({ existing: product })}>
                  <Thumb url={product.imageUrl} />
                  <span>
                    <strong>{product.name}</strong>
                    <small className="muted">
                      {[product.brand, formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale), product.group?.name]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onOpen({ existing: null, draft: emptyProduct(null, text.trim()), suggestion: null, found: false })}
          >
            {t.createNew} “{text.trim()}”
          </button>
        </section>
      )}
    </>
  );
}

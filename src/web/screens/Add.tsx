import { useEffect, useRef, useState } from 'react';
import type { LookupProduct, ProductDetail, ProductSummary, ScanResult } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useDesktop } from '../desktop.ts';
import { ProductCard } from '../components/ProductCard.tsx';
import { SearchBar } from '../components/SearchBar.tsx';
import { emptyProduct, withSourceData, type ProductDraft } from '../draft.ts';
import { t } from '../i18n.ts';
import { useLists } from '../lists.ts';
import { ProductPage } from '../product/ProductPage.tsx';
import { Status } from './parts.tsx';

export type Opened = {
  /** The barcode that was read, when it already belonged to a product. */
  scanned?: string;
} & (
  | { existing: ProductDetail }
  | { existing: null; draft: ProductDraft; suggestion: LookupProduct | null; found: boolean }
);

export function fromScan({ barcode, existing, lookup }: ScanResult): Opened {
  if (existing) return { existing, scanned: barcode };
  const empty = emptyProduct(barcode);
  const product = lookup?.product ?? null;
  return {
    existing: null,
    draft: product ? withSourceData(empty, product) : empty,
    suggestion: lookup?.suggestion ?? null,
    found: product !== null,
  };
}

/** A product sent by another tab. The object changes with each request. */
export interface OpenRequest {
  product: Opened;
}

/** taps counts how many times the tab was tapped: each one asks for the camera. */
export function Add({ active, taps, request }: { active: boolean; taps: number; request: OpenRequest | null }) {
  const [opened, setOpened] = useState<{ key: number; product: Opened } | null>(null);
  const [scanRequest, setScanRequest] = useState(0);
  const lists = useLists(active);
  const [openFailed, setOpenFailed] = useState(false);
  const unsaved = useRef(false);
  const nextKey = useRef(0);
  const desktop = useDesktop();

  function scanAgain() {
    unsaved.current = false;
    setOpened(null);
    // A computer is not held in front of the product, so there the camera waits for its button.
    if (!desktop) setScanRequest((count) => count + 1);
  }

  useEffect(() => {
    // Something typed and not sent stays on the screen.
    if (taps > 0 && !unsaved.current) scanAgain();
  }, [taps]);

  function open(product: Opened) {
    setOpened({ key: nextKey.current++, product });
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    if (request && (!unsaved.current || window.confirm(t.leaveConfirm))) open(request.product);
  }, [request]);

  async function openSaved(id: string) {
    if (unsaved.current && !window.confirm(t.leaveConfirm)) return;
    try {
      open({ existing: (await api.product(id)).product });
      setOpenFailed(false);
    } catch {
      setOpenFailed(true);
    }
  }

  return (
    <>
      {lists.failed && (
        <p className="warn">
          {t.failed} <button type="button" className="link" onClick={lists.reload}>{t.retry}</button>
        </p>
      )}
      <Status message={openFailed ? { text: t.failed, ok: false } : null} />
      {opened ? (
        <ProductPage
          key={opened.key}
          opened={opened.product}
          active={active}
          lists={lists}
          unsaved={unsaved}
          onProduct={openSaved}
          onLeave={scanAgain}
          onDuplicate={(barcode) => open({ existing: null, draft: { ...emptyProduct(null), claimed: [barcode] }, suggestion: null, found: true })}
        />
      ) : (
        <Find
          active={active}
          scanRequest={scanRequest}
          onOpen={open}
          onSaved={openSaved}
        />
      )}
    </>
  );
}

function Find({ active, scanRequest, onOpen, onSaved }: {
  active: boolean;
  scanRequest: number;
  onOpen: (product: Opened) => void;
  onSaved: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [matches, setMatches] = useState<ProductSummary[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function findBarcode(barcode: string) {
    setError(null);
    setStatus(t.searching);
    try {
      onOpen(fromScan(await api.scan(barcode)));
    } catch {
      setError(t.failed);
    } finally {
      setStatus(null);
    }
  }

  async function search(query: string) {
    if (!query) return;
    setMatches(null);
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
      <SearchBar text={text} onText={setText} onSearch={search} onBarcode={findBarcode} active={active} startRequest={scanRequest} />
      {status ? <p className="muted" role="status">{status}</p> : !matches && !error && <p className="muted">{t.addHint}</p>}
      <Status message={error ? { text: error, ok: false } : null} />
      {matches && (
        <>
          <h3>{matches.length ? t.alreadySaved : t.noMatches}</h3>
          <ul className="cards">
            {matches.map((product) => (
              <li key={product.id}><ProductCard product={product} onOpen={onSaved} /></li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onOpen({ existing: null, draft: emptyProduct(null, text.trim()), suggestion: null, found: false })}
          >
            {t.createNew} “{text.trim()}”
          </button>
        </>
      )}
    </>
  );
}

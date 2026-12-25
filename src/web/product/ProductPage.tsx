import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { findGroup } from '../../shared/groups.ts';
import { formatMoney, formatQuantity } from '../../shared/price.ts';
import type { PriceEntry, ProductDetail, ProductHistory, SaveRequest } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import {
  draftOf, EMPTY_PRICE, findProductProblem, readQuantity, toPrice, toProduct, withSourceData, type ProductDraft, type ProductProblem,
} from '../draft.ts';
import { formatDate } from '../format.ts';
import { locale, t } from '../i18n.ts';
import type { Lists } from '../lists.ts';
import type { Opened } from '../screens/Add.tsx';
import { FriendPrices, type Message } from '../screens/parts.tsx';
import { uuid } from '../uuid.ts';
import { clashes, GroupEditor, GroupSummary, proposeGroup } from './GroupPanel.tsx';
import { PriceHistory } from './PriceHistory.tsx';
import { findStore, PricePanel } from './PricePanel.tsx';
import { ProductPanel } from './ProductPanel.tsx';
import { RatingPanel } from './RatingPanel.tsx';

/** Holds the id, or the name when the store was created with its first price. */
const LAST_STORE = 'pricedeck.lastStore';

export interface ProductPageProps {
  opened: Opened;
  active: boolean;
  lists: Lists;
  /** Kept up to date with whether something typed was not sent. */
  unsaved: RefObject<boolean>;
  /** Opens another saved product. */
  onProduct: (id: string) => void;
  /** Goes on to another product. Absent where the screen already has a way back. */
  onLeave?: () => void;
  /** Starts another product with the same barcode, which is reported. Absent where products are not added. */
  onDuplicate?: (barcode: string) => void;
  /** For a product opened from the shopping list, where its group already is. */
  hideAddToList?: boolean;
}

type Part = 'product' | 'group' | 'price' | 'rating';

/**
 * One page for looking at a product and for adding it. The product and its group have a reading
 * and an editing mode. Prices and ratings are history, so they are only added, each on its own.
 */
export function ProductPage({ opened, active, lists, unsaved, onProduct, onLeave, onDuplicate, hideAddToList }: ProductPageProps) {
  const { stores } = lists;
  const groups = lists.groups ?? [];
  const [productId] = useState(() => opened.existing?.id ?? uuid());
  const [saved, setSaved] = useState(opened.existing);
  const [initial, setInitial] = useState(() => (opened.existing ? draftOf(opened.existing) : opened.draft));
  const [draft, setDraft] = useState(initial);
  const [groupTouched, setGroupTouched] = useState(false);
  const [editing, setEditing] = useState({ product: !opened.existing, group: !opened.existing });
  const [problem, setProblem] = useState<ProductProblem | null>(null);
  const [details, setDetails] = useState<ProductHistory | null>(null);
  const [barcodeOwner, setBarcodeOwner] = useState<ProductDetail | null>(null);
  const [price, setPrice] = useState(EMPTY_PRICE);
  /** Null until a person changes it: the last store used is proposed. */
  const [store, setStore] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [messages, setMessages] = useState<Partial<Record<Part, Message>>>({});
  const [sending, setSending] = useState<Part | null>(null);
  const busy = sending !== null;
  /** Changes after each save, so a new form starts empty. */
  const [sent, setSent] = useState(0);
  const lastTry = useRef<Partial<Record<Part, { body: string; opId: string; observedAt: string }>>>({});

  // An existing group is proposed for a new product until a person chooses one.
  const current = !saved && !groupTouched && lists.groups ? { ...draft, groupName: proposeGroup(groups, draft) } : draft;
  const isEditing = editing.product || editing.group;
  const productTyped = isEditing && !same(draft, initial);
  const typed = productTyped || !same(price, EMPTY_PRICE) || rating !== null || !!note.trim();
  const storeName = store ?? (stores.find((entry) => [entry.id, entry.name].includes(lastStore()))?.name ?? '');

  useEffect(() => {
    // A new product that was not saved yet also counts: finding it again costs a scan.
    unsaved.current = typed || !saved;
  });
  useEffect(() => () => {
    unsaved.current = false;
  }, []);

  const isSaved = !!saved;
  const loadDetails = useCallback(async () => {
    if (!isSaved) return;
    try {
      setDetails(await api.history(productId));
    } catch {
      // The page works without the history. It loads again the next time the screen appears.
    }
  }, [isSaved, productId]);

  useEffect(() => {
    if (active) void loadDetails();
  }, [active, sent, loadDetails]);

  useEffect(() => {
    // Someone else may have changed the product, but never over what is being edited here.
    if (details && !isEditing) show(details.product);
  }, [details]);

  function show(product: ProductDetail) {
    const next = draftOf(product);
    setSaved(product);
    setInitial(next);
    setDraft(next);
  }

  function report(part: Part, message?: Message) {
    setMessages((all) => ({ ...all, [part]: message }));
  }

  async function send(part: Part, extra: Partial<SaveRequest>, success: string): Promise<boolean> {
    let content: Partial<SaveRequest> = extra;
    if (isEditing) {
      const found = findProductProblem(current);
      setProblem(found);
      const clash = !found && clashes(findGroup(groups, current.groupName), current, initial, isSaved);
      if (found || clash) {
        setEditing((all) => ({ product: all.product || (!!found && found !== 'group'), group: all.group || clash || found === 'group' }));
        report(part, { text: found ? t.problems[found] : t.unitClash, ok: false });
        return false;
      }
      content = { ...extra, ...toProduct(current, initial) };
    }
    const body = JSON.stringify(content);
    // The same content keeps its id, so retrying after a lost answer never saves twice.
    const previous = lastTry.current[part];
    const attempt = previous?.body === body ? previous : { body, opId: uuid(), observedAt: new Date().toISOString() };
    lastTry.current[part] = attempt;
    setSending(part);
    report(part);
    try {
      const view = await api.save({ ...content, productId, opId: attempt.opId, observedAt: attempt.observedAt });
      delete lastTry.current[part];
      show(view.product);
      setEditing({ product: false, group: false });
      setBarcodeOwner(null);
      setMessages({ [part]: { text: success, ok: true } });
      setSent((count) => count + 1);
      void lists.reload();
      return true;
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : null;
      const text =
        code === 'UNIT_MISMATCH' ? t.unitClash : code === 'BARCODE_IN_USE' ? t.barcodeInUse : code === 'INVALID' ? t.invalidData : t.notSaved;
      report(part, { text, ok: false });
      return false;
    } finally {
      setSending(null);
    }
  }

  function save(part: 'product' | 'group') {
    if (saved && !productTyped) return setEditing({ product: false, group: false });
    void send(part, {}, t.saved);
  }

  async function sendPrice() {
    const known = findStore(stores, storeName);
    if (!(await send('price', { price: toPrice(price, known ? { storeId: known.id } : { newStore: storeName }) }, t.priceSent))) return false;
    rememberStore(known?.id ?? storeName);
    setStore(storeName);
    setPrice(EMPTY_PRICE);
    return true;
  }

  async function sendRating() {
    if (rating === null) return report('rating', { text: t.chooseRating, ok: false });
    if (!(await send('rating', { feedback: { rating, ...(note.trim() && { note: note.trim() }) } }, t.ratingSent))) return;
    setRating(null);
    setNote('');
  }

  async function removePrice(entry: PriceEntry) {
    const text = `${entry.storeName}, ${formatMoney(entry.promo ?? entry.regular, entry.currency, locale)}, ${formatDate(entry.observedAt)}`;
    if (!window.confirm(`${t.deletePriceConfirm}\n${text}`)) return;
    try {
      await api.deletePrice(entry.id);
      report('price');
      await loadDetails();
      void lists.reload();
    } catch {
      report('price', { text: t.failed, ok: false });
    }
  }

  function change(values: Partial<ProductDraft>) {
    setProblem(null);
    report('product');
    setDraft((before) => ({ ...before, ...values }));
  }

  /** Adds a barcode, unless it belongs to another product. It may also bring data for a new one. */
  async function addBarcode(barcode: string) {
    setBarcodeOwner(null);
    setProblem(null);
    setDraft((before) => ({ ...before, barcodeText: '', barcodes: [...new Set([...before.barcodes, barcode])] }));
    try {
      const { existing, lookup } = await api.scan(barcode);
      if (existing && existing.id !== productId) {
        setBarcodeOwner(existing);
        setDraft((before) => ({
          ...before,
          barcodes: before.barcodes.filter((entry) => entry !== barcode),
          claimed: [...new Set([...before.claimed, barcode])],
        }));
      } else if (!saved && lookup?.product) {
        const found = lookup.product;
        setDraft((before) => withSourceData(before, found));
      }
    } catch {
      // Saving checks the barcode again.
    }
  }

  async function addPhoto(jpeg: Blob): Promise<boolean> {
    try {
      const imageUrl = await api.addPhoto(productId, jpeg);
      change({ imageUrl });
      return true;
    } catch {
      return false;
    }
  }

  function cancel(part: 'product' | 'group') {
    setDraft((before) => (part === 'group' ? { ...before, groupName: initial.groupName } : { ...initial, groupName: before.groupName }));
    setProblem(null);
    setBarcodeOwner(null);
    report(part);
    setEditing((all) => ({ ...all, [part]: false }));
  }

  function leave() {
    if (!typed || window.confirm(t.leaveConfirm)) onLeave?.();
  }

  const quantity = readQuantity(current);
  const { scanned } = opened;
  const suggestion = opened.existing || saved ? null : opened.suggestion;
  const offered = suggestion && ((!current.name && suggestion.name) || (!quantity && suggestion.quantity)) ? suggestion : null;

  return (
    <div className="product-page">
      <div>
        <ProductPanel
          draft={current}
          editing={editing.product}
          rating={{ average: saved?.avgRating ?? null, count: saved?.ratingCount ?? 0 }}
          active={active}
          busy={busy}
          saving={sending === 'product'}
          problem={problem}
          message={messages.product}
          onChange={change}
          onBarcode={addBarcode}
          onPhoto={addPhoto}
          hideAddToList={hideAddToList}
          onEdit={() => setEditing((all) => ({ ...all, product: true }))}
          onSave={() => save('product')}
          onCancel={saved ? () => cancel('product') : undefined}
        >
          {scanned && onDuplicate && (
            <div className="hint">
              <p>{t.alreadyRegistered}</p>
              <button type="button" onClick={() => (!typed || window.confirm(t.leaveConfirm)) && onDuplicate(scanned)}>{t.anotherWithCode}</button>
            </div>
          )}
          {saved?.duplicates.map(({ barcode, other }) => (
            <div className="hint" key={barcode + other.id}>
              <p>⚠ {t.duplicateBarcode} <span className="mono">{barcode}</span>: <strong>{other.name}</strong></p>
              <button type="button" onClick={() => onProduct(other.id)}>{t.open}</button>
            </div>
          ))}
          {isEditing && draft.claimed.length > 0 && <p className="warn">{t.claimedNote} <span className="mono">{draft.claimed.join(', ')}</span></p>}
          {!opened.existing && !saved && !opened.found && !current.name && <p className="muted">{t.fillIn}</p>}
          {barcodeOwner && (
            <div className="hint">
              <p>{t.belongsTo} <strong>{barcodeOwner.name}</strong></p>
              <button type="button" onClick={() => onProduct(barcodeOwner.id)}>{t.open}</button>
            </div>
          )}
          {offered && (
            <div className="hint">
              <p>
                {t.doubtful}{' '}
                <strong>
                  {[offered.name, offered.quantity && formatQuantity(offered.quantity.packageQty, offered.quantity.packCount, offered.quantity.baseUnit, locale)]
                    .filter(Boolean)
                    .join(' · ')}
                </strong>
              </p>
              <button type="button" onClick={() => change(withSourceData(draft, offered))}>{t.useThis}</button>
            </div>
          )}
        </ProductPanel>

        {editing.group || !saved ? (
          <GroupEditor
            draft={current}
            initial={initial}
            isSaved={isSaved}
            groups={groups}
            sourceGroup={opened.existing ? '' : opened.draft.groupName}
            invalid={problem === 'group'}
            busy={busy}
            saving={sending === 'group'}
            message={messages.group}
            onChoose={(groupName) => {
              setGroupTouched(true);
              report('group');
              change({ groupName });
            }}
            onSave={() => save('group')}
            onCancel={saved ? () => cancel('group') : undefined}
          />
        ) : (
          <GroupSummary
            name={current.groupName}
            prices={details?.groupPrices ?? []}
            productId={productId}
            onProduct={onProduct}
            onEdit={() => setEditing((all) => ({ ...all, group: true }))}
          />
        )}

      </div>
      <div>
        <PricePanel
          price={price}
          storeName={storeName}
          stores={stores}
          product={current}
          busy={busy}
          sending={sending === 'price'}
          message={messages.price}
          onChange={(values) => {
            report('price');
            setPrice((before) => ({ ...before, ...values }));
          }}
          onStore={(name) => {
            report('price');
            setStore(name);
          }}
          onProblem={(found) => report('price', { text: t.problems[found], ok: false })}
          onSend={sendPrice}
        />

        <RatingPanel
          key={sent}
          rating={rating}
          average={saved?.avgRating ?? null}
          history={details?.ratings ?? []}
          note={note}
          busy={busy}
          sending={sending === 'rating'}
          message={messages.rating}
          onRating={(value) => {
            report('rating');
            setRating(value);
          }}
          onNote={setNote}
          onSend={sendRating}
        />

        {details && <PriceHistory history={details.history} baseUnit={details.product.baseUnit} onRemove={removePrice} />}

        {details && <FriendPrices prices={details.friendPrices} />}

        {onLeave && <button type="button" onClick={leave} disabled={busy}>{t.anotherProduct}</button>}
      </div>
    </div>
  );
}

function same(a: object, b: object): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function lastStore(): string {
  try {
    return localStorage.getItem(LAST_STORE) ?? '';
  } catch {
    return '';
  }
}

function rememberStore(id: string) {
  try {
    localStorage.setItem(LAST_STORE, id);
  } catch {
    // Only a convenience.
  }
}

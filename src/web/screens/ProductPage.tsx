import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { findGroup, newGroupName, suggestGroups } from '../../shared/groups.ts';
import { formatMoney, formatPpsu, formatQuantity, parseMoney } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, PriceView, SaveRequest, Store } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import {
  draftOf, EMPTY_PRICE, findPriceProblem, findProductProblem, readQuantity, splitTags, toPrice, toProduct, UNITS, withSourceData,
  type PriceDraft, type PriceProblem, type ProductDraft, type ProductProblem, type UnitName,
} from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { uuid } from '../uuid.ts';
import type { Opened } from './Add.tsx';
import { Field, Status, Thumb, type Message } from './parts.tsx';

const LAST_STORE = 'pricedeck.lastStore';

interface Props {
  opened: Opened;
  stores: Store[];
  /** Null until loaded. */
  groups: Group[] | null;
  /** Kept up to date with whether something typed was not sent. */
  unsaved: RefObject<boolean>;
  onChanged: () => void;
  onLeave: () => void;
}

type Part = 'product' | 'price' | 'rating';

/** The product, its price and its rating are sent separately: the last two are history. */
export function ProductPage({ opened, stores, groups, unsaved, onChanged, onLeave }: Props) {
  const [productId] = useState(() => opened.existing?.id ?? uuid());
  const [saved, setSaved] = useState(opened.existing);
  const [initial, setInitial] = useState(() => (opened.existing ? draftOf(opened.existing) : opened.draft));
  const [draft, setDraft] = useState(initial);
  const [groupTouched, setGroupTouched] = useState(false);
  const [editing, setEditing] = useState(!opened.existing);
  const [showFields, setShowFields] = useState(!!opened.existing || !initial.name || !readQuantity(initial));
  const [problem, setProblem] = useState<ProductProblem | null>(null);
  const [groupPrices, setGroupPrices] = useState<PriceView[]>([]);
  const [price, setPrice] = useState(EMPTY_PRICE);
  const [storeId, setStoreId] = useState(lastStore);
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [ratingsSent, setRatingsSent] = useState(0);
  const [messages, setMessages] = useState<Partial<Record<Part, Message>>>({});
  const [sending, setSending] = useState<Part | null>(null);
  const lastTry = useRef<Partial<Record<Part, { body: string; opId: string; observedAt: string }>>>({});

  // A new product gets a proposed group until a person chooses one.
  const allGroups = groups ?? [];
  const current = !saved && !groupTouched && groups ? { ...draft, groupName: proposeGroup(groups, draft) } : draft;
  const quantity = readQuantity(current);
  const priceTyped = price !== EMPTY_PRICE;
  const ratingTyped = rating !== null;
  const productTyped = editing && draft !== initial;

  useEffect(() => {
    // A new product that was not saved yet also counts: finding it again costs a scan.
    unsaved.current = productTyped || priceTyped || ratingTyped || !saved;
  });

  useEffect(() => {
    if (opened.existing) api.product(opened.existing.id).then((view) => setGroupPrices(view.groupPrices), () => undefined);
  }, [opened]);

  function report(part: Part, message: Message | undefined) {
    setMessages((all) => ({ ...all, [part]: message }));
  }

  async function send(part: Part, extra: Partial<SaveRequest>): Promise<boolean> {
    let content: Partial<SaveRequest> = extra;
    if (editing) {
      const group = findGroup(allGroups, current.groupName);
      const found = findProductProblem(current);
      setProblem(found);
      if (found === 'name' || found === 'quantity') setShowFields(true);
      const text = found ? t.problems[found] : clashes(group, current, initial, !!saved) ? t.unitClash : null;
      if (text) {
        report(part, { text, ok: false });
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
    report(part, undefined);
    try {
      const view = await api.save({ ...content, productId, opId: attempt.opId, observedAt: attempt.observedAt });
      delete lastTry.current[part];
      const next = draftOf(view.product);
      setSaved(view.product);
      setInitial(next);
      setDraft(next);
      setEditing(false);
      setShowFields(true);
      setGroupPrices(view.groupPrices);
      if (part !== 'product') report('product', undefined);
      onChanged();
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

  async function sendProduct(event: FormEvent) {
    event.preventDefault();
    if (saved && draft === initial) return setEditing(false);
    if (await send('product', {})) report('product', { text: t.saved, ok: true });
  }

  async function sendPrice() {
    if (!(await send('price', { price: toPrice(price, storeId) }))) return false;
    rememberStore(storeId);
    setPrice(EMPTY_PRICE);
    report('price', { text: t.priceSent, ok: true });
    return true;
  }

  async function sendRating(event: FormEvent) {
    event.preventDefault();
    if (rating === null) return report('rating', { text: t.chooseRating, ok: false });
    if (!(await send('rating', { feedback: { rating, ...(note.trim() && { note: note.trim() }) } }))) return;
    setRating(null);
    setNote('');
    setRatingsSent((count) => count + 1);
    report('rating', { text: t.ratingSent, ok: true });
  }

  function change(values: Partial<ProductDraft>) {
    setProblem(null);
    report('product', undefined);
    setDraft((before) => ({ ...before, ...values }));
  }

  function chooseGroup(groupName: string) {
    setGroupTouched(true);
    change({ groupName });
  }

  function cancelEdit() {
    setDraft(initial);
    setGroupTouched(false);
    setProblem(null);
    report('product', undefined);
    setEditing(false);
  }

  function leave() {
    if ((productTyped || priceTyped || ratingTyped) && !window.confirm(t.leaveConfirm)) return;
    onLeave();
  }

  const suggestion = opened.existing || saved ? null : opened.suggestion;
  const offered = suggestion && ((!current.name && suggestion.name) || (!quantity && suggestion.quantity)) ? suggestion : null;

  return (
    <>
      <form className="card" onSubmit={sendProduct} noValidate>
        <div className="product">
          <Thumb url={current.imageUrl} />
          <div>
            <strong>{current.name || t.newProduct}</strong>
            <span className="muted">
              {[current.brand, quantity && !current.soldByWeight ? formatQuantity(quantity.packageQty, quantity.packCount, quantity.baseUnit, locale) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {current.barcode && <span className="mono muted">{current.barcode}</span>}
            {!editing && <span className="group-name">{current.groupName}</span>}
          </div>
          {(!editing || !showFields) && (
            <button type="button" onClick={() => (editing ? setShowFields(true) : setEditing(true))}>{t.edit}</button>
          )}
        </div>
        {!saved && !(opened.existing === null && opened.found) && <p className="muted">{t.fillIn}</p>}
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
        {editing && (
          <>
            {showFields && <ProductFieldsForm draft={current} problem={problem} onChange={change} />}
            <GroupField
              draft={current}
              initial={initial}
              isSaved={!!saved}
              groups={allGroups}
              typed={groupTouched}
              invalid={problem === 'group'}
              onChoose={chooseGroup}
            />
            <div className="actions">
              {saved && <button type="button" onClick={cancelEdit} disabled={!!sending}>{t.cancel}</button>}
              <button className={saved ? 'primary' : undefined} disabled={!!sending}>
                {sending === 'product' ? t.saving : saved ? t.save : t.saveProduct}
              </button>
            </div>
          </>
        )}
        <Status message={messages.product} />
      </form>

      <PriceForm
        price={price}
        storeId={storeId}
        stores={stores}
        product={current}
        busy={sending !== null}
        sending={sending === 'price'}
        message={messages.price}
        onChange={(values) => {
          report('price', undefined);
          setPrice((before) => ({ ...before, ...values }));
        }}
        onStore={(id) => {
          report('price', undefined);
          setStoreId(id);
        }}
        onProblem={(found) => report('price', { text: t.problems[found], ok: false })}
        onSend={sendPrice}
      />

      {groupPrices.length > 0 && <Comparison title={saved?.group?.name ?? ''} prices={groupPrices} productId={productId} />}

      <form className="card" onSubmit={sendRating} noValidate>
        <h3>{t.yourRating}</h3>
        <Rating
          key={ratingsSent}
          value={rating}
          onChange={(value) => {
            report('rating', undefined);
            setRating(value);
          }}
        />
        {rating !== null && (
          <Field label={t.note}>
            <textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
        )}
        <button className={rating !== null ? 'primary' : undefined} disabled={sending !== null}>
          {sending === 'rating' ? t.saving : t.sendRating}
        </button>
        <Status message={messages.rating} />
      </form>

      <button type="button" onClick={leave} disabled={sending !== null}>{t.anotherProduct}</button>
    </>
  );
}

function proposeGroup(groups: Group[], draft: ProductDraft): string {
  const product = { name: draft.name, tags: splitTags(draft.tags), baseUnit: readQuantity(draft)?.baseUnit ?? null };
  return suggestGroups(groups, product)[0]?.name ?? (product.name ? newGroupName(product) : '');
}

/** True when other products in the group are measured in another unit. */
function clashes(group: Group | undefined, draft: ProductDraft, initial: ProductDraft, isSaved: boolean): boolean {
  const unit = readQuantity(draft)?.baseUnit;
  if (!group || !unit || group.baseUnit === unit) return false;
  const isMember = isSaved && fold(initial.groupName) === fold(group.name);
  return group.productCount - (isMember ? 1 : 0) > 0;
}

function ProductFieldsForm({ draft, problem, onChange }: {
  draft: ProductDraft;
  problem: ProductProblem | null;
  onChange: (values: Partial<ProductDraft>) => void;
}) {
  const invalid = (field: ProductProblem) => problem === field || undefined;

  function changeSoldByWeight(soldByWeight: boolean) {
    if (!soldByWeight) return onChange({ soldByWeight, amount: '', packs: '1' });
    onChange({ soldByWeight, ...(UNITS[draft.unit][0] !== 'ml' && { unit: 'kg' as const }) });
  }

  return (
    <>
      <Field label={t.name}>
        <input value={draft.name} aria-invalid={invalid('name')} onChange={(event) => onChange({ name: event.target.value })} />
      </Field>
      <Field label={t.brand}>
        <input value={draft.brand} onChange={(event) => onChange({ brand: event.target.value })} />
      </Field>
      {!draft.soldByWeight && (
        <div className="actions">
          <Field label={t.packs}>
            <input inputMode="numeric" value={draft.packs} aria-invalid={invalid('quantity')} onChange={(event) => onChange({ packs: event.target.value })} />
          </Field>
          <Field label={t.amount}>
            <input inputMode="decimal" value={draft.amount} aria-invalid={invalid('quantity')} onChange={(event) => onChange({ amount: event.target.value })} />
          </Field>
          <Field label={t.unit}>
            <select value={draft.unit} onChange={(event) => onChange({ unit: event.target.value as UnitName })}>
              {Object.keys(UNITS).map((unit) => <option key={unit}>{unit}</option>)}
            </select>
          </Field>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={draft.soldByWeight} onChange={(event) => changeSoldByWeight(event.target.checked)} />
        {t.soldByWeight}
      </label>
      <Field label={t.tags}>
        <input value={draft.tags} autoCapitalize="none" onChange={(event) => onChange({ tags: event.target.value })} />
      </Field>
    </>
  );
}

function GroupField({ draft, initial, isSaved, groups, typed, invalid, onChoose }: {
  draft: ProductDraft;
  initial: ProductDraft;
  isSaved: boolean;
  groups: Group[];
  typed: boolean;
  invalid: boolean;
  onChoose: (name: string) => void;
}) {
  const unit = readQuantity(draft)?.baseUnit ?? null;
  const options = useMemo(() => {
    const suggested = suggestGroups(groups, { name: draft.name, tags: splitTags(draft.tags), baseUnit: unit });
    const text = typed ? fold(draft.groupName) : '';
    const matching = text ? groups.filter((group) => fold(group.name).includes(text)) : [];
    return [...new Set([...suggested, ...matching])].slice(0, 6);
  }, [groups, draft.name, draft.tags, draft.groupName, unit, typed]);
  const group = findGroup(groups, draft.groupName);
  const clash = clashes(group, draft, initial, isSaved);
  const hint = clash ? t.unitClash : group ? `${t.existingGroup}: ${group.productCount}` : draft.groupName.trim() ? t.newGroup : t.groupHelp;
  return (
    <>
      <Field label={t.group}>
        <input value={draft.groupName} aria-invalid={invalid || undefined} onChange={(event) => onChoose(event.target.value)} />
      </Field>
      <p className={clash ? 'warn' : 'muted'}>{hint}</p>
      {options.length > 0 && (
        <div className="chips">
          {options.map((option) => (
            <button type="button" key={option.id} aria-pressed={option === group} onClick={() => onChoose(option.name)}>{option.name}</button>
          ))}
        </div>
      )}
    </>
  );
}

function PriceForm({ price, storeId, stores, product, busy, sending, message, onChange, onStore, onProblem, onSend }: {
  price: PriceDraft;
  storeId: string;
  stores: Store[];
  product: ProductDraft;
  busy: boolean;
  sending: boolean;
  message: Message | undefined;
  onChange: (values: Partial<PriceDraft>) => void;
  onStore: (id: string) => void;
  onProblem: (problem: PriceProblem) => void;
  onSend: () => Promise<boolean>;
}) {
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<PriceProblem | null>(null);
  const currency = (stores.find((store) => store.id === storeId) ?? stores[0])?.currency ?? 'EUR';
  const quantity = readQuantity(product);
  const paid = parseMoney(price.promo) ?? parseMoney(price.regular);
  const invalid = (field: PriceProblem) => problem === field || undefined;

  function change(values: Partial<PriceDraft>) {
    setProblem(null);
    onChange(values);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = findPriceProblem(price, storeId);
    setProblem(found);
    if (found) return onProblem(found);
    if (await onSend()) setMore(false);
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h3>{t.price}</h3>
      <div className="chips" role="group" aria-label={t.store}>
        {stores.map((store) => (
          <button type="button" key={store.id} aria-pressed={store.id === storeId} onClick={() => onStore(store.id)}>{store.name}</button>
        ))}
      </div>
      <Field label={product.soldByWeight ? `${t.pricePer} ${UNITS[product.unit][0] === 'ml' ? 'L' : UNITS[product.unit][0] === 'un' ? 'un' : 'kg'}` : t.price}>
        <input
          className="price"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="send"
          placeholder={formatMoney(0, currency, locale)}
          value={price.regular}
          aria-invalid={invalid('regular')}
          onChange={(event) => change({ regular: event.target.value })}
        />
      </Field>
      {paid !== null && quantity && (
        <p className="good mono ppsu">{formatPpsu(paid / (quantity.packageQty * quantity.packCount), quantity.baseUnit, currency, locale)}</p>
      )}
      {more ? (
        <>
          <Field label={t.promo}>
            <input inputMode="decimal" value={price.promo} aria-invalid={invalid('promo')} onChange={(event) => change({ promo: event.target.value })} />
          </Field>
          <Field label={t.promoLabel}>
            <input value={price.promoLabel} placeholder={t.promoExample} onChange={(event) => change({ promoLabel: event.target.value })} />
          </Field>
          <Field label={t.promoEndsAt}>
            <input type="date" value={price.promoEndsAt} onChange={(event) => change({ promoEndsAt: event.target.value })} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={price.requiresLoyalty} onChange={(event) => change({ requiresLoyalty: event.target.checked })} />
            {t.loyalty}
          </label>
          <Field label={t.deposit}>
            <input inputMode="decimal" value={price.deposit} aria-invalid={invalid('deposit')} onChange={(event) => change({ deposit: event.target.value })} />
          </Field>
        </>
      ) : (
        <button type="button" className="link" onClick={() => setMore(true)}>{t.morePrice}</button>
      )}
      <button className="primary" disabled={busy}>{sending ? t.saving : t.sendPrice}</button>
      <Status message={message} />
    </form>
  );
}

function Comparison({ title, prices, productId }: { title: string; prices: PriceView[]; productId: string }) {
  return (
    <section>
      <h3>{title}</h3>
      <ul className="entries">
        {prices.map((entry, index) => (
          <li key={`${entry.productId}-${entry.storeId}`} className="price-row">
            <span>
              {entry.productId === productId ? <strong>{entry.productName}</strong> : entry.productName}
              <small className="muted">
                {[
                  entry.storeName,
                  entry.needsLoyalty ? t.loyaltyShort : null,
                  new Date(entry.observedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
                ].filter(Boolean).join(' · ')}
              </small>
            </span>
            <span className="amounts mono">
              <span className={index === 0 ? 'good' : undefined}>{formatPpsu(entry.ppsu, entry.baseUnit, entry.currency, locale)}</span>
              <small className="muted">{formatMoney(entry.price, entry.currency, locale)}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Stars for whole numbers and a field for up to two decimals. */
function Rating({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  function type(input: string) {
    setText(input);
    if (!input.trim()) return onChange(null);
    const number = Number(input.replace(',', '.'));
    if (/^\d([.,]\d{1,2})?$/.test(input) && number <= 5) onChange(number);
  }
  return (
    <div className="rating">
      <div role="group" aria-label={t.yourRating}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button type="button" key={star} aria-label={`${star}/5`} aria-pressed={value === star} onClick={() => type(String(star))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <defs>
                <linearGradient id={`star-${star}`}>
                  <stop offset={`${Math.max(0, Math.min(1, (value ?? 0) - star + 1)) * 100}%`} stopColor="var(--amber)" />
                  <stop offset="0" stopColor="transparent" />
                </linearGradient>
              </defs>
              <path fill={`url(#star-${star})`} stroke="var(--amber)" strokeWidth="1.5" strokeLinejoin="round" d="m12 3 2.8 5.7 6.2.9-4.500 4.400 1.100 6.200L12 17.300l-5.600 2.900 1.100-6.200L3 9.600l6.200-.9z" />
            </svg>
          </button>
        ))}
      </div>
      <input className="mono" inputMode="decimal" aria-label={t.exactRating} placeholder="0–5" value={text} onChange={(event) => type(event.target.value)} onBlur={() => setText(value === null ? '' : String(value))} />
    </div>
  );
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

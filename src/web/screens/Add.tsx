import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { findGroup, newGroupName, suggestGroups } from '../../shared/groups.ts';
import { formatMoney, formatPpsu, formatQuantity, parseMoney } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, LookupProduct, ProductDetail, SaveRequest, SaveResult, Store } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import {
  draftOf, emptyDraft, findProblem, readQuantity, splitTags, toRequest, UNITS, withSourceData,
  type Draft, type Problem, type UnitName,
} from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { Scanner } from '../Scanner.tsx';
import { uuid } from '../uuid.ts';

const LAST_STORE = 'pricedeck.lastStore';

type Step =
  | { name: 'find' }
  | { name: 'edit'; initial: Draft; suggestion: LookupProduct | null; found: boolean }
  | { name: 'saved'; result: SaveResult; withPrice: boolean };

export function Add({ active }: { active: boolean }) {
  const [step, setStep] = useState<Step>({ name: 'find' });
  const [stores, setStores] = useState<Store[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  async function loadLists() {
    try {
      const [allStores, allGroups] = await Promise.all([api.stores(), api.groups()]);
      setStores(allStores);
      setGroups(allGroups);
      setLoadFailed(false);
      return allGroups;
    } catch {
      setLoadFailed(true);
      return groups;
    }
  }

  useEffect(() => {
    if (active && step.name === 'find') void loadLists();
  }, [active, step.name]);

  function edit(draft: Draft, suggestion: LookupProduct | null, found: boolean) {
    const initial = draft.existing ? draft : { ...draft, groupName: proposeGroup(groups, draft) };
    setStep({ name: 'edit', initial, suggestion, found });
    window.scrollTo(0, 0);
  }

  if (step.name === 'edit') {
    return (
      <EditForm
        key={step.initial.productId}
        initial={step.initial}
        suggestion={step.suggestion}
        found={step.found}
        stores={stores}
        groups={groups}
        onCancel={() => setStep({ name: 'find' })}
        onSaved={(result, withPrice) => {
          setStep({ name: 'saved', result, withPrice });
          window.scrollTo(0, 0);
        }}
      />
    );
  }
  if (step.name === 'saved') return <Saved {...step} onAgain={() => setStep({ name: 'find' })} />;
  return (
    <>
      {loadFailed && (
        <p className="warn">
          {t.failed} <button type="button" className="link" onClick={loadLists}>{t.retry}</button>
        </p>
      )}
      <Find active={active} onPick={edit} />
    </>
  );
}

function proposeGroup(groups: Group[], draft: Draft): string {
  const quantity = readQuantity(draft);
  const product = { name: draft.name, tags: splitTags(draft.tags), baseUnit: quantity?.baseUnit ?? null };
  return suggestGroups(groups, product)[0]?.name ?? (product.name ? newGroupName(product) : '');
}

function lastStore(): string {
  try {
    return localStorage.getItem(LAST_STORE) ?? '';
  } catch {
    return '';
  }
}

function Find({ active, onPick }: { active: boolean; onPick: (draft: Draft, suggestion: LookupProduct | null, found: boolean) => void }) {
  const [text, setText] = useState('');
  const [matches, setMatches] = useState<ProductDetail[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function findBarcode(barcode: string) {
    setError(null);
    setStatus(t.searching);
    try {
      const { existing, lookup } = await api.scan(barcode);
      if (existing) return onPick(draftOf(existing, lastStore(), barcode), null, true);
      const empty = emptyDraft(uuid(), lastStore(), barcode);
      const product = lookup?.product ?? null;
      onPick(product ? withSourceData(empty, product) : empty, lookup?.suggestion ?? null, product !== null);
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
        <Scanner active={active} onBarcode={findBarcode} />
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
        <div role="status">
          {status && <p className="muted">{status}</p>}
          {error && <p className="warn">{error}</p>}
        </div>
      </section>
      {matches && (
        <section>
          <h3>{matches.length ? t.alreadySaved : t.noMatches}</h3>
          <ul className="entries">
            {matches.map((product) => (
              <li key={product.id}>
                <button type="button" className="row" onClick={() => onPick(draftOf(product, lastStore(), null), null, true)}>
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
          <button type="button" onClick={() => onPick(emptyDraft(uuid(), lastStore(), null, text.trim()), null, false)}>
            {t.createNew} “{text.trim()}”
          </button>
        </section>
      )}
    </>
  );
}

interface EditProps {
  initial: Draft;
  suggestion: LookupProduct | null;
  found: boolean;
  stores: Store[];
  groups: Group[];
  onCancel: () => void;
  onSaved: (result: SaveResult, withPrice: boolean) => void;
}

function EditForm({ initial, suggestion, found, stores, groups, onCancel, onSaved }: EditProps) {
  const [draft, setDraft] = useState(initial);
  const [groupTouched, setGroupTouched] = useState(false);
  const [open, setOpen] = useState(!initial.name || !readQuantity(initial));
  const [morePrice, setMorePrice] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lastTry = useRef<{ body: string; opId: string; observedAt: string } | null>(null);

  const quantity = readQuantity(draft);
  const store = stores.find((entry) => entry.id === draft.storeId);
  const currency = store?.currency ?? stores[0]?.currency ?? 'EUR';
  const regular = parseMoney(draft.regular);
  const price = parseMoney(draft.promo) ?? regular;
  const unitWord = UNITS[draft.unit][0] === 'ml' ? 'L' : 'kg';

  const product = { name: draft.name, tags: splitTags(draft.tags), baseUnit: quantity?.baseUnit ?? null };
  const options = useMemo(() => {
    const suggested = suggestGroups(groups, product);
    const typed = groupTouched ? fold(draft.groupName) : '';
    const matching = typed ? groups.filter((group) => fold(group.name).includes(typed)) : [];
    return [...new Set([...suggested, ...matching])].slice(0, 6);
  }, [groups, draft.name, draft.tags, draft.groupName, quantity?.baseUnit, groupTouched]);
  const group = findGroup(groups, draft.groupName);
  const otherMembers = group ? group.productCount - (draft.existing && fold(initial.groupName) === fold(group.name) ? 1 : 0) : 0;
  const unitClash = !!group && otherMembers > 0 && !!quantity && group.baseUnit !== quantity.baseUnit;

  function change(values: Partial<Draft>) {
    setProblem(null);
    setDraft((current) => {
      const next = { ...current, ...values };
      // The proposal follows what is typed until a person chooses a group.
      if (!current.existing && !groupTouched && !('groupName' in values)) next.groupName = proposeGroup(groups, next);
      return next;
    });
  }

  function chooseGroup(groupName: string) {
    setGroupTouched(true);
    change({ groupName });
  }

  function acceptSuggestion() {
    if (!suggestion) return;
    const { groupName: _keep, ...values } = withSourceData(draft, suggestion);
    change(values);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const found = findProblem(draft);
    setProblem(found);
    setError(found ? t.problems[found] : unitClash ? t.unitClash : null);
    if (found === 'name' || found === 'quantity') setOpen(true);
    if (found === 'promo' || found === 'deposit') setMorePrice(true);
    if (found || unitClash) return;

    const content = toRequest(draft, initial);
    const body = JSON.stringify(content);
    // The same content keeps its id, so retrying after a lost answer never saves twice.
    if (lastTry.current?.body !== body) lastTry.current = { body, opId: uuid(), observedAt: new Date().toISOString() };
    const request: SaveRequest = { ...content, opId: lastTry.current.opId, observedAt: lastTry.current.observedAt };
    setSaving(true);
    try {
      const result = await api.save(request);
      if (content.price) rememberStore(content.price.storeId);
      onSaved(result, !!content.price);
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : null;
      setError(code === 'UNIT_MISMATCH' ? t.unitClash : code === 'BARCODE_IN_USE' ? t.barcodeInUse : code === 'INVALID' ? t.invalidData : t.notSaved);
    } finally {
      setSaving(false);
    }
  }

  const missing = suggestion && ((!draft.name && suggestion.name) || (!quantity && suggestion.quantity)) ? suggestion : null;
  const invalid = (field: Problem) => (problem === field ? true : undefined);

  return (
    <form className="stack wide" onSubmit={save} noValidate>
      <section>
        <div className="product">
          <Thumb url={draft.imageUrl} />
          <div>
            <strong>{draft.name || t.newProduct}</strong>
            <span className="muted">
              {[draft.brand, quantity && !draft.soldByWeight ? formatQuantity(quantity.packageQty, quantity.packCount, quantity.baseUnit, locale) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {draft.barcode && <span className="mono muted">{draft.barcode}</span>}
          </div>
          {!open && <button type="button" onClick={() => setOpen(true)}>{t.edit}</button>}
        </div>
        {!found && <p className="muted">{t.fillIn}</p>}
        {missing && (
          <div className="hint">
            <p>
              {t.doubtful} <strong>{[missing.name, missing.quantity && formatQuantity(missing.quantity.packageQty, missing.quantity.packCount, missing.quantity.baseUnit, locale)].filter(Boolean).join(' · ')}</strong>
            </p>
            <button type="button" onClick={acceptSuggestion}>{t.useThis}</button>
          </div>
        )}
        {open && (
          <>
            <Field label={t.name}>
              <input value={draft.name} aria-invalid={invalid('name')} onChange={(event) => change({ name: event.target.value })} />
            </Field>
            <Field label={t.brand}>
              <input value={draft.brand} onChange={(event) => change({ brand: event.target.value })} />
            </Field>
            {!draft.soldByWeight && (
              <div className="actions">
                <Field label={t.packs}>
                  <input inputMode="numeric" value={draft.packs} aria-invalid={invalid('quantity')} onChange={(event) => change({ packs: event.target.value })} />
                </Field>
                <Field label={t.amount}>
                  <input inputMode="decimal" value={draft.amount} aria-invalid={invalid('quantity')} onChange={(event) => change({ amount: event.target.value })} />
                </Field>
                <Field label={t.unit}>
                  <select value={draft.unit} onChange={(event) => change({ unit: event.target.value as UnitName })}>
                    {Object.keys(UNITS).map((unit) => <option key={unit}>{unit}</option>)}
                  </select>
                </Field>
              </div>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={draft.soldByWeight}
                onChange={(event) => change({ soldByWeight: event.target.checked, ...(event.target.checked && UNITS[draft.unit][0] !== 'ml' ? { unit: 'kg' as const } : {}), ...(!event.target.checked ? { amount: '', packs: '1' } : {}) })}
              />
              {t.soldByWeight}
            </label>
            <Field label={t.tags}>
              <input value={draft.tags} autoCapitalize="none" onChange={(event) => change({ tags: event.target.value })} />
            </Field>
          </>
        )}
      </section>

      <section>
        <Field label={t.group}>
          <input value={draft.groupName} aria-invalid={invalid('group')} onChange={(event) => chooseGroup(event.target.value)} />
        </Field>
        <p className={unitClash ? 'warn' : 'muted'}>
          {unitClash ? t.unitClash : group ? `${t.existingGroup}: ${group.productCount}` : draft.groupName.trim() ? t.newGroup : t.groupHelp}
        </p>
        {options.length > 0 && (
          <div className="chips">
            {options.map((option) => (
              <button type="button" key={option.id} aria-pressed={option === group} onClick={() => chooseGroup(option.name)}>{option.name}</button>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3>{t.price} <span className="muted small">{t.optional}</span></h3>
        <div className="chips" role="group" aria-label={t.store}>
          {stores.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={entry.id === draft.storeId} onClick={() => change({ storeId: entry.id })}>{entry.name}</button>
          ))}
        </div>
        <Field label={draft.soldByWeight ? `${t.pricePer} ${unitWord}` : t.price}>
          <input
            className="price"
            inputMode="decimal"
            autoComplete="off"
            placeholder={formatMoney(0, currency, locale)}
            value={draft.regular}
            aria-invalid={invalid('regular')}
            onChange={(event) => change({ regular: event.target.value })}
          />
        </Field>
        {price !== null && quantity && (
          <p className="good mono ppsu">{formatPpsu(price / (quantity.packageQty * quantity.packCount), quantity.baseUnit, currency, locale)}</p>
        )}
        {morePrice ? (
          <>
            <Field label={t.promo}>
              <input inputMode="decimal" value={draft.promo} aria-invalid={invalid('promo')} onChange={(event) => change({ promo: event.target.value })} />
            </Field>
            <Field label={t.promoLabel}>
              <input value={draft.promoLabel} placeholder={t.promoExample} onChange={(event) => change({ promoLabel: event.target.value })} />
            </Field>
            <Field label={t.promoEndsAt}>
              <input type="date" value={draft.promoEndsAt} onChange={(event) => change({ promoEndsAt: event.target.value })} />
            </Field>
            <label className="check">
              <input type="checkbox" checked={draft.requiresLoyalty} onChange={(event) => change({ requiresLoyalty: event.target.checked })} />
              {t.loyalty}
            </label>
            <Field label={t.deposit}>
              <input inputMode="decimal" value={draft.deposit} aria-invalid={invalid('deposit')} onChange={(event) => change({ deposit: event.target.value })} />
            </Field>
          </>
        ) : (
          <button type="button" className="link" onClick={() => setMorePrice(true)}>{t.morePrice}</button>
        )}
      </section>

      <section>
        <h3>{t.yourRating} <span className="muted small">{t.optional}</span></h3>
        <Rating value={draft.rating} onChange={(rating) => change({ rating })} />
        {draft.rating !== null && (
          <Field label={t.note}>
            <textarea rows={2} maxLength={1000} value={draft.note} onChange={(event) => change({ note: event.target.value })} />
          </Field>
        )}
      </section>

      <div role="alert">{error && <p className="warn">{error}</p>}</div>
      <div className="actions">
        <button type="button" onClick={onCancel} disabled={saving}>{t.cancel}</button>
        <button className="primary" disabled={saving}>{saving ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

function rememberStore(id: string) {
  try {
    localStorage.setItem(LAST_STORE, id);
  } catch {
    // Only a convenience.
  }
}

/** Stars for whole numbers and a field for up to two decimals. */
function Rating({ value, onChange }: { value: number | null; onChange: (value: number) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  function type(input: string) {
    setText(input);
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

function Saved({ result, withPrice, onAgain }: { result: SaveResult; withPrice: boolean; onAgain: () => void }) {
  const { product, groupPrices } = result;
  return (
    <>
      <section>
        <div className="product">
          <Thumb url={product.imageUrl} />
          <div role="status">
            <span className="good">{t.saved}</span>
            <strong>{product.name}</strong>
            <span className="muted">{formatQuantity(product.packageQty, product.packCount, product.baseUnit, locale)}</span>
          </div>
        </div>
        <button type="button" className="primary" onClick={onAgain}>{t.addAnother}</button>
      </section>
      <section>
        <h3>{product.group?.name}</h3>
        {groupPrices.length === 0 ? (
          <p className="muted">{t.noPrices}</p>
        ) : (
          <ul className="entries">
            {groupPrices.map((entry, index) => (
              <li key={`${entry.productId}-${entry.storeId}`} className="price-row">
                <span>
                  {entry.productId === product.id && withPrice ? <strong>{entry.productName}</strong> : entry.productName}
                  <small className="muted">
                    {[entry.storeName, entry.needsLoyalty ? t.loyaltyShort : null, new Date(entry.observedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span className="amounts mono">
                  <span className={index === 0 ? 'good' : undefined}>{formatPpsu(entry.ppsu, entry.baseUnit, entry.currency, locale)}</span>
                  <small className="muted">{formatMoney(entry.price, entry.currency, locale)}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img className="thumb" src={url} alt="" onError={() => setFailed(true)} /> : <span className="thumb" aria-hidden="true" />;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

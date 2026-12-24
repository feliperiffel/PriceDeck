import { useState, type FormEvent } from 'react';
import { formatMoney, formatPpsu, parseMoney } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Store } from '../../shared/types.ts';
import { Panel } from '../components/Panel.tsx';
import { Picker } from '../components/Picker.tsx';
import { findPriceProblem, readQuantity, UNITS, type PriceDraft, type PriceProblem, type ProductDraft } from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { Field, Status, type Message } from '../screens/parts.tsx';

export function findStore(stores: Store[], name: string): Store | undefined {
  return stores.find((store) => fold(store.name) === fold(name));
}

export function PricePanel({ price, storeName, stores, product, busy, sending, message, onChange, onStore, onProblem, onSend }: {
  price: PriceDraft;
  storeName: string;
  stores: Store[];
  product: ProductDraft;
  busy: boolean;
  sending: boolean;
  message: Message | undefined;
  onChange: (values: Partial<PriceDraft>) => void;
  onStore: (name: string) => void;
  onProblem: (problem: PriceProblem) => void;
  onSend: () => Promise<boolean>;
}) {
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<PriceProblem | null>(null);
  const store = findStore(stores, storeName);
  const currency = store?.currency ?? 'EUR';
  const quantity = readQuantity(product);
  const paid = parseMoney(price.promo) ?? parseMoney(price.regular);
  const invalid = (field: PriceProblem) => problem === field || undefined;
  const [baseUnit] = UNITS[product.unit];

  function change(values: Partial<PriceDraft>) {
    setProblem(null);
    onChange(values);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = findPriceProblem(price, storeName);
    setProblem(found);
    if (found) return onProblem(found);
    if (await onSend()) setMore(false);
  }

  return (
    <Panel title={t.price}>
      <form className="stack" onSubmit={submit} noValidate>
        <Picker
          label={t.store}
          value={storeName}
          options={stores}
          invalid={invalid('store')}
          hint={storeName && !store ? t.newStore : undefined}
          onChange={(name) => {
            setProblem(null);
            onStore(name);
          }}
        />
        <div className="with-button">
          <Field label={product.soldByWeight ? `${t.pricePer} ${{ g: 'kg', ml: 'L', un: 'un' }[baseUnit]}` : t.price}>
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
          <button className="primary" disabled={busy}>{sending ? t.saving : t.add}</button>
        </div>
        {paid !== null && quantity && (
          <p className="good mono ppsu">{formatPpsu(paid / (quantity.packageQty * quantity.packCount), quantity.baseUnit, currency, locale)}</p>
        )}
        <Status message={message} />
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
      </form>
    </Panel>
  );
}

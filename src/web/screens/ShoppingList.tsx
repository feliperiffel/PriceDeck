import { useEffect, useId, useState } from 'react';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, GroupPrice, ListItem, ProductSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { locale, t } from '../i18n.ts';
import { changeList, isListed, useShoppingList } from '../listStore.ts';
import type { BaseProps } from './Browser.tsx';
import { PriceDate, Thumb } from './parts.tsx';

export function ShoppingList({ active, current, lists, onOpen }: BaseProps) {
  const { items, offline, waiting } = useShoppingList();
  /** Null shows the best price of any store. */
  const [storeId, setStoreId] = useState<string | null>(null);
  const open = items?.filter((item) => !item.checked) ?? [];
  const checked = items?.filter((item) => item.checked) ?? [];
  const stores = countStores(open, storeId, items ?? []);
  const inStore = (item: ListItem) => item.prices.find((price) => !storeId || price.storeId === storeId);
  // Array.sort keeps the order of what is equal, so rows only move when a store is chosen.
  const sorted = storeId ? [...open].sort((a, b) => Number(!inStore(a)) - Number(!inStore(b))) : open;

  function row(item: ListItem) {
    const { groupId } = item;
    return (
      <Row
        key={fold(item.name)}
        item={item}
        price={inStore(item)}
        storeName={stores.find((store) => store.id === storeId)?.name}
        current={!!groupId && current?.id === groupId}
        onOpen={groupId ? () => onOpen({ kind: 'group', id: groupId }) : undefined}
      />
    );
  }

  return (
    <>
      <AddToList active={active} groups={lists.groups ?? []} items={items} />
      {offline && (
        <p className="warn" role="status">
          {t.offline}{waiting > 0 && ` ${t.waitingToSend}: ${waiting}.`}
        </p>
      )}
      {stores.length > 0 && (
        <div className="chips store-filter" role="group" aria-label={t.store}>
          <button type="button" aria-pressed={storeId === null} onClick={() => setStoreId(null)}>{t.allStores}</button>
          {stores.map((store) => (
            <button type="button" key={store.id} aria-pressed={storeId === store.id} onClick={() => setStoreId(store.id)}>
              {store.name} <span className={storeId === store.id ? undefined : 'muted'}>{store.count}</span>
            </button>
          ))}
        </div>
      )}
      {items?.length === 0 && (
        <section className="empty">
          <Icon name="list" size={56} />
          <p className="muted">{t.emptyList}</p>
        </section>
      )}
      {!items && !offline && <p className="muted" role="status">{t.loading}</p>}
      {open.length > 0 && <ul className="list-rows">{sorted.map(row)}</ul>}
      {checked.length > 0 && (
        <>
          <div className="with-icon list-done">
            <h3>{t.gotIt} <span className="muted">{checked.length}</span></h3>
            <button type="button" className="link" onClick={() => changeList({ type: 'clear', names: checked.map((item) => item.name) })}>{t.clearList}</button>
          </div>
          <ul className="list-rows">{checked.map(row)}</ul>
        </>
      )}
    </>
  );
}

/** Stores with a price for something still to buy, the most useful first. The chosen one stays even when it has none left. */
function countStores(open: ListItem[], chosen: string | null, all: ListItem[]) {
  const stores = new Map<string, { id: string; name: string; count: number }>();
  for (const item of open) {
    for (const [id, name] of new Map(item.prices.map((price) => [price.storeId, price.storeName]))) {
      const store = stores.get(id) ?? { id, name, count: 0 };
      stores.set(id, { ...store, count: store.count + 1 });
    }
  }
  const kept = !!chosen && !stores.has(chosen) && all.flatMap((item) => item.prices).find((price) => price.storeId === chosen);
  if (kept) stores.set(kept.storeId, { id: kept.storeId, name: kept.storeName, count: 0 });
  return [...stores.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function Row({ item, price, storeName, current, onOpen }: {
  item: ListItem;
  /** The best one, in the chosen store when there is one. */
  price: GroupPrice | undefined;
  /** The chosen store. */
  storeName: string | undefined;
  current: boolean;
  /** Absent until the server knows the item. */
  onOpen: (() => void) | undefined;
}) {
  const elsewhere = price ? undefined : item.prices[0];
  const shown = price ?? elsewhere;
  const dim = !price && !item.checked;
  return (
    <li className={item.checked ? 'done' : dim ? 'dim' : undefined}>
      <button
        type="button"
        className="tick"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={item.name}
        onClick={() => changeList({ type: item.checked ? 'uncheck' : 'check', name: item.name })}
      >
        <span aria-hidden="true">{item.checked && '✓'}</span>
      </button>
      <button type="button" className="row" aria-current={current || undefined} disabled={!onOpen} onClick={onOpen}>
        {shown && <Thumb key={shown.imageUrl} url={shown.imageUrl} />}
        <span className="about">
          <strong>{item.name}</strong>
          {item.checked ? (
            item.checkedBy && <small className="muted">{item.checkedBy}</small>
          ) : (
            <small className="muted">{price ? describe(price) : missing(item, storeName, elsewhere)}</small>
          )}
          {!item.checked && price && <small><PriceDate date={price.observedAt} onlyOld /></small>}
        </span>
        {shown && (
          <span className="side">
            <strong>{formatMoney(shown.price, shown.currency, locale)}</strong>
            <span className={price && !item.checked ? 'good mono' : 'muted mono'}>{formatPpsu(shown.ppsu, shown.baseUnit, shown.currency, locale)}</span>
          </span>
        )}
      </button>
    </li>
  );
}

function describe(price: GroupPrice): string {
  const quantity = formatQuantity(price.packageQty, price.packCount, price.baseUnit, locale);
  return [price.storeName, `${price.productName} ${quantity}`, price.needsLoyalty && t.loyaltyShort].filter(Boolean).join(' · ');
}

function missing(item: ListItem, storeName: string | undefined, elsewhere: GroupPrice | undefined): string {
  if (elsewhere) return `${t.noPriceAt} ${storeName} · ${t.bestAt} ${elsewhere.storeName}`;
  return item.productCount ? t.noGroupPrices : t.nameOnly;
}

const TYPING_PAUSE_MS = 250;
const MAX_OPTIONS = 8;

/** Finds groups by their name or by their products. What does not exist is added with only a name. */
function AddToList({ active, groups, items }: { active: boolean; groups: Group[]; items: ListItem[] | null }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<ProductSummary[]>([]);
  const listId = useId();
  const name = text.trim();

  useEffect(() => {
    if (!active || !name) return setFound([]);
    let latest = true;
    const timer = setTimeout(() => {
      // Without a connection the names still work.
      api.search(name).then((products) => latest && setFound(products), () => latest && setFound([]));
    }, TYPING_PAUSE_MS);
    return () => {
      latest = false;
      clearTimeout(timer);
    };
  }, [active, name]);

  const words = fold(name).split(/\s+/).filter(Boolean);
  const options = new Map<string, string | null>();
  for (const group of groups) {
    if (words.length && words.every((word) => fold(group.name).includes(word))) options.set(group.name, null);
  }
  for (const product of found) {
    if (product.groupName && !options.has(product.groupName)) options.set(product.groupName, product.name);
  }
  const shown = [...options].slice(0, MAX_OPTIONS);
  const exact = [...options.keys()].find((option) => fold(option) === fold(name));

  function add(chosen: string) {
    if (!isListed(items, chosen)) changeList({ type: 'add', name: chosen });
    setText('');
  }

  return (
    <form
      className="field"
      onSubmit={(event) => {
        event.preventDefault();
        if (name) add(exact ?? name);
      }}
    >
      <div className="search-bar">
        <input
          role="combobox"
          aria-label={t.addToList}
          aria-expanded={!!name}
          aria-controls={listId}
          aria-autocomplete="list"
          placeholder={t.addToList}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setText('')}
        />
        <button className="primary" disabled={!name}>{t.add}</button>
      </div>
      {name && (
        <ul id={listId} className="options" role="listbox" aria-label={t.addToList} onMouseDown={(event) => event.preventDefault()}>
          {shown.map(([option, product]) => (
            <li key={option} role="presentation">
              <button type="button" role="option" aria-selected={false} onClick={() => add(option)}>
                <span>{option}{product && <small className="muted"> · {product}</small>}</span>
                {isListed(items, option) && <small className="muted">{t.onList}</small>}
              </button>
            </li>
          ))}
          {!exact && (
            <li role="presentation">
              <button type="button" role="option" aria-selected={false} className="create" onClick={() => add(name)}>
                <span>+ {t.createNew} “{name}”</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </form>
  );
}

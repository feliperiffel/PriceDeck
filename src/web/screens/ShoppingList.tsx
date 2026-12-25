import { useEffect, useId, useRef, useState } from 'react';
import { formatMoney, formatPpsu, formatQuantity } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, GroupPrice, ListItem, ProductSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { locale, t } from '../i18n.ts';
import { changeList, isListed, useShoppingList } from '../listStore.ts';
import type { BaseProps } from './Browser.tsx';
import { Thumb } from './parts.tsx';

export function ShoppingList({ active, current, lists, onOpen }: BaseProps) {
  const { items, offline, waiting } = useShoppingList();
  /** The store the person is in. It only highlights what to buy there and never changes a price. */
  const [store, setStore] = useState<ListStore | null>(null);
  const open = items?.filter((item) => !item.checked) ?? [];
  const checked = items?.filter((item) => item.checked) ?? [];
  const isElsewhere = (item: ListItem) => !!store && item.prices[0]?.storeId !== store.id;
  const rows = [...open.filter((item) => !isElsewhere(item)), ...open.filter(isElsewhere), ...checked];

  return (
    <>
      <AddToList active={active} groups={lists.groups ?? []} items={items} />
      {offline && (
        <p className="warn" role="status">
          {t.offline}{waiting > 0 && ` ${t.waitingToSend}: ${waiting}.`}
        </p>
      )}
      {items?.length === 0 && (
        <section className="empty">
          <Icon name="list" size={56} />
          <p className="muted">{t.emptyList}</p>
        </section>
      )}
      {!items && !offline && <p className="muted" role="status">{t.loading}</p>}
      {rows.length > 0 && (
        <div className="list-table">
          <div className="list-head">
            <span>{t.item}</span>
            <StoreFilter stores={bestStores(open, store)} chosen={store} onChoose={setStore} />
            <span>{t.bestPrice}</span>
          </div>
          <ul>
            {rows.map((item) => {
              const { groupId } = item;
              return (
                <Row
                  key={fold(item.name)}
                  item={item}
                  dim={isElsewhere(item)}
                  current={!!groupId && current?.id === groupId}
                  onOpen={groupId ? () => onOpen({ kind: 'group', id: groupId }) : undefined}
                />
              );
            })}
          </ul>
        </div>
      )}
      {checked.length > 0 && (
        <button type="button" className="link" onClick={() => changeList({ type: 'clear', names: checked.map((item) => item.name) })}>
          {t.clearChecked} ({checked.length})
        </button>
      )}
    </>
  );
}

interface ListStore {
  id: string;
  name: string;
  /** How many things still to buy are cheapest there. */
  count: number;
}

/** The stores where something still to buy is cheapest. The chosen one stays even when nothing is left there. */
function bestStores(open: ListItem[], chosen: ListStore | null): ListStore[] {
  const stores = new Map<string, ListStore>();
  if (chosen) stores.set(chosen.id, { ...chosen, count: 0 });
  for (const { prices: [best] } of open) {
    if (best) stores.set(best.storeId, { id: best.storeId, name: best.storeName, count: (stores.get(best.storeId)?.count ?? 0) + 1 });
  }
  return [...stores.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The title of the column. Tapping it opens the stores. */
function StoreFilter({ stores, chosen, onChoose }: { stores: ListStore[]; chosen: ListStore | null; onChoose: (store: ListStore | null) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Safari does not move the focus to a tapped button, so losing the focus is not enough to close it.
    const closeOutside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeWithKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeWithKey);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeWithKey);
    };
  }, [open]);

  function choose(store: ListStore | null) {
    onChoose(store);
    setOpen(false);
  }

  return (
    <div className="store-filter" ref={box}>
      <button
        type="button"
        className={chosen ? 'chosen' : undefined}
        aria-expanded={open}
        aria-label={chosen ? `${t.source}: ${chosen.name}` : t.source}
        disabled={stores.length === 0}
        onClick={() => setOpen(!open)}
      >
        {t.source} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul>
          <li><button type="button" aria-pressed={!chosen} onClick={() => choose(null)}>{t.allStores}</button></li>
          {stores.map((store) => (
            <li key={store.id}>
              <button type="button" aria-pressed={store.id === chosen?.id} onClick={() => choose(store)}>
                <span className="store-badge">{store.name}</span>
                <span className="muted">{store.count}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ item, dim, current, onOpen }: {
  item: ListItem;
  /** Cheapest in another store. */
  dim: boolean;
  current: boolean;
  /** Absent until the server knows the item. */
  onOpen: (() => void) | undefined;
}) {
  const best = item.prices[0];
  const imageUrl = item.imageUrl ?? best?.imageUrl;
  return (
    <li className={item.checked ? 'done' : dim ? 'dim' : undefined}>
      <button
        type="button"
        className="mark"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={item.name}
        onClick={() => changeList({ type: item.checked ? 'uncheck' : 'check', name: item.name })}
      >
        {imageUrl ? <Thumb key={imageUrl} url={imageUrl} /> : <span className="thumb" aria-hidden="true">{item.name.charAt(0).toUpperCase()}</span>}
        {item.checked && <span className="mark-done" aria-hidden="true">✓</span>}
      </button>
      <button type="button" className="row" aria-current={current || undefined} disabled={!onOpen} onClick={onOpen}>
        <span className="about">
          <strong>{item.name}</strong>
          <small>{best ? describe(best) : item.productCount ? t.noGroupPrices : t.nameOnly}</small>
        </span>
        <span>{best && <span className="store-badge">{best.storeName}</span>}</span>
        <span className="side">
          {best ? (
            <>
              <strong>{formatMoney(best.price, best.currency, locale)}</strong>
              <span className="mono">{formatPpsu(best.ppsu, best.baseUnit, best.currency, locale)}</span>
            </>
          ) : '–'}
        </span>
      </button>
    </li>
  );
}

function describe(price: GroupPrice): string {
  const quantity = formatQuantity(price.packageQty, price.packCount, price.baseUnit, locale);
  return `${price.productName} ${quantity}${price.needsLoyalty ? ` · ${t.loyaltyShort}` : ''}`;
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

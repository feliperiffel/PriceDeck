import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { GroupView, ProductDetail } from '../../shared/types.ts';
import { api } from '../api.ts';
import { GroupForm } from '../components/GroupForm.tsx';
import { AddToListButton, RemoveFromListButton } from '../components/ListButton.tsx';
import { Panel } from '../components/Panel.tsx';
import { useDesktop } from '../desktop.ts';
import { t } from '../i18n.ts';
import { useLists, type Lists } from '../lists.ts';
import { ProductPage, type ProductPageProps } from '../product/ProductPage.tsx';
import { FriendPrices, Prices, Thumb } from './parts.tsx';

export type Page = { kind: 'product' | 'group'; id: string };

export interface BaseProps {
  /** False while a page covers it. */
  active: boolean;
  /** What is open next to it, on wide screens. */
  current: Page | undefined;
  lists: Lists;
  onOpen: (page: Page) => void;
}

/**
 * A list from which products and groups open. On phones they cover it, with a way back. On wide
 * screens they open next to it.
 */
export function Browser({ active, taps, isShoppingList, children }: {
  active: boolean;
  /** Counts the taps on the tab: each one goes back to the list. */
  taps: number;
  /** Its groups can be removed from the shopping list, which closes them. */
  isShoppingList?: boolean;
  children: (props: BaseProps) => ReactNode;
}) {
  const [pages, setPages] = useState<Page[]>([]);
  const page = pages.at(-1);
  const lists = useLists(active);
  const unsaved = useRef(false);
  const desktop = useDesktop();

  useEffect(() => {
    // Something typed and not sent stays on the screen. On a wide screen the list is always there.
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
      {/* Stays mounted, so going back keeps what was there. */}
      <div className="stack side-list" hidden={!!page && !desktop}>
        {children({ active: active && (!page || desktop), current: page, lists, onOpen: openFromList })}
      </div>
      <div className="detail" key={page?.id}>
        {pages.length > (desktop ? 1 : 0) && (
          <button type="button" className="link" onClick={() => go((all) => all.slice(0, -1))}>← {t.back}</button>
        )}
        {page?.kind === 'product' && <ProductDetails id={page.id} active={active} lists={lists} unsaved={unsaved} onProduct={openProduct} hideAddToList={isShoppingList} />}
        {page?.kind === 'group' && <GroupDetails id={page.id} active={active} unsaved={unsaved} onChanged={() => void lists.reload()} onDeleted={() => setPages((all) => all.slice(0, -1))} onProduct={openProduct} onRemoved={isShoppingList ? () => setPages([]) : undefined} />}
        {!page && desktop && <p className="muted">{t.chooseItem}</p>}
      </div>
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

function GroupDetails({ id, active, unsaved, onChanged, onDeleted, onProduct, onRemoved }: {
  id: string;
  active: boolean;
  unsaved: RefObject<boolean>;
  onChanged: () => void;
  onDeleted: () => void;
  onProduct: (id: string) => void;
  onRemoved: (() => void) | undefined;
}) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [editing, setEditing] = useState(false);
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
  if (editing) {
    return (
      <GroupForm
        group={group}
        unsaved={unsaved}
        onCancel={() => setEditing(false)}
        onSaved={(saved) => {
          setGroup(saved);
          setEditing(false);
          onChanged();
        }}
        onDeleted={() => {
          onDeleted();
          onChanged();
        }}
      />
    );
  }
  return (
    <>
      <Panel title={group.name} action={onRemoved ? <RemoveFromListButton group={group.name} onRemoved={onRemoved} /> : <AddToListButton group={group.name} />}>
        {(group.imageUrl || group.description) && (
          <div className="product">
            {group.imageUrl && <Thumb key={group.imageUrl} url={group.imageUrl} />}
            {group.description && <p className="description">{group.description}</p>}
          </div>
        )}
        <Prices prices={group.prices} onProduct={onProduct} />
        <button type="button" className="link" onClick={() => setEditing(true)}>{t.editGroup}</button>
      </Panel>
      <FriendPrices prices={group.friendPrices} />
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

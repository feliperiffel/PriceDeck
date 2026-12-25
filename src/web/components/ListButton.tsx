import { fold } from '../../shared/text.ts';
import { t } from '../i18n.ts';
import { changeList, isListed, useShoppingList } from '../listStore.ts';

/** Puts a group on the shopping list. Once there, it only says so: removing is done from the list. */
export function AddToListButton({ group }: { group: string }) {
  const { items } = useShoppingList();
  if (isListed(items, group)) return <small className="good">✓ {t.onList}</small>;
  return <button type="button" className="list-button" onClick={() => changeList({ type: 'add', name: group })}>+ {t.tabs.list}</button>;
}

/** Only for a group opened from the shopping list. */
export function RemoveFromListButton({ group, onRemoved }: { group: string; onRemoved: () => void }) {
  const { items } = useShoppingList();
  // Someone else may have removed it already.
  if (!items?.some((item) => fold(item.name) === fold(group))) return null;
  return (
    <button
      type="button"
      className="list-button danger-text"
      onClick={() => {
        changeList({ type: 'remove', name: group });
        onRemoved();
      }}
    >
      ✕ {t.removeFromList}
    </button>
  );
}

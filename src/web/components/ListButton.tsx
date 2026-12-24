import { t } from '../i18n.ts';
import { changeList, isListed, useShoppingList } from '../listStore.ts';

/** Puts a group on the shopping list, or takes it off. */
export function ListButton({ group }: { group: string }) {
  const { items } = useShoppingList();
  const listed = isListed(items, group);
  return (
    <button type="button" className="list-button" aria-pressed={listed} onClick={() => changeList({ type: listed ? 'remove' : 'add', name: group })}>
      {listed ? `✓ ${t.onList}` : `+ ${t.tabs.list}`}
    </button>
  );
}

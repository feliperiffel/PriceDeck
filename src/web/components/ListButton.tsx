import { fold } from '../../shared/text.ts';
import { t } from '../i18n.ts';
import { changeList, isListed, useShoppingList } from '../listStore.ts';

/** Puts a group on the shopping list, or takes it off. */
export function ListButton({ group, onRemoved }: {
  group: string;
  /** Given when it was opened from the list, where an item already checked can be removed too. */
  onRemoved?: () => void;
}) {
  const { items } = useShoppingList();
  const listed = onRemoved ? !!items?.some((item) => fold(item.name) === fold(group)) : isListed(items, group);

  function change() {
    changeList({ type: listed ? 'remove' : 'add', name: group });
    if (listed) onRemoved?.();
  }

  return (
    <button type="button" className={listed ? 'list-button danger-text' : 'list-button'} onClick={change}>
      {listed ? `✕ ${t.removeFromList}` : `+ ${t.tabs.list}`}
    </button>
  );
}

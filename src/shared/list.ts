import { fold } from './text.ts';
import type { ListItem } from './types.ts';

/**
 * A change to the shopping list. Groups are named instead of numbered, so something added without
 * a connection can also be checked before the server knows it.
 */
export type ListOp =
  | { type: 'add' | 'check' | 'uncheck' | 'remove'; name: string }
  | { type: 'clear'; names: string[] };

/** The list as it will be once the server receives the change. */
export function applyListOp(items: ListItem[], op: ListOp): ListItem[] {
  if (op.type === 'clear') {
    const names = new Set(op.names.map(fold));
    return items.filter((item) => !item.checked || !names.has(fold(item.name)));
  }
  const key = fold(op.name);
  const index = items.findIndex((item) => fold(item.name) === key);
  const found = items[index];
  if (op.type === 'remove') return items.filter((item) => item !== found);
  if (!found) {
    const added: ListItem = { groupId: null, name: op.name.trim(), imageUrl: null, productCount: 0, checked: false, checkedBy: null, prices: [] };
    return op.type === 'add' ? [...items, added] : items;
  }
  const checked = op.type === 'check';
  return found.checked === checked ? items : items.with(index, { ...found, checked, checkedBy: null });
}

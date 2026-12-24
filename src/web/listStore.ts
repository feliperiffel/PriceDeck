import { useSyncExternalStore } from 'react';
import { applyListOp, type ListOp } from '../shared/list.ts';
import { fold } from '../shared/text.ts';
import type { ListItem } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { databaseName } from './database.ts';
import { uuid } from './uuid.ts';

/**
 * The shopping list on this device. A change shows at once and waits in a queue until the server
 * has it, so the list works in a store without a signal. The queue survives closing the page.
 */
const QUEUE = `pricedeck.queue.${databaseName}`;
const LIST = `pricedeck.list.${databaseName}`;
const RETRY_MS = 5000;

interface Waiting {
  opId: string;
  op: ListOp;
  at: number;
}

export interface ShoppingListState {
  /** Null until loaded for the first time. */
  items: ListItem[] | null;
  offline: boolean;
  /** Changes the server does not have yet. */
  waiting: number;
}

let known: ListItem[] | null = read<ListItem[]>(LIST);
let queue: Waiting[] = read<Waiting[]>(QUEUE) ?? [];
let offline = false;
let state = nextState();
let running = false;
let again = false;
const listeners = new Set<() => void>();

function nextState(): ShoppingListState {
  const items = known || queue.length ? queue.reduce((list, { op }) => applyListOp(list, op), known ?? []) : null;
  return { items, offline, waiting: queue.length };
}

function update() {
  state = nextState();
  listeners.forEach((listener) => listener());
}

function setQueue(change: (before: Waiting[]) => Waiting[]) {
  // Another tab may have added to it.
  queue = change(read<Waiting[]>(QUEUE) ?? queue);
  write(QUEUE, queue);
}

export function changeList(op: ListOp): void {
  setQueue((before) => [...before, { opId: uuid(), op, at: Date.now() }]);
  update();
  void syncList();
}

/** Sends what is waiting, in order, and then loads the list. Never runs twice at the same time. */
export async function syncList(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      known = await (queue.length ? sendQueue() : api.list());
      write(LIST, known);
      offline = false;
      update();
    } while (again || queue.length > 0);
  } catch {
    offline = true;
    update();
  } finally {
    running = false;
  }
}

async function sendQueue(): Promise<ListItem[]> {
  let latest: ListItem[] | null = null;
  for (let next = queue[0]; next; next = queue[0]) {
    const { opId, op, at } = next;
    try {
      latest = await api.changeList({ opId, op, ageMs: Math.max(0, Date.now() - at) });
    } catch (cause) {
      // Only a change the server says is invalid is given up. Anything else may work later.
      if (!(cause instanceof ApiError) || cause.status !== 400) throw cause;
    }
    if (latest) known = latest;
    setQueue((before) => before.filter((entry) => entry.opId !== opId));
    update();
  }
  return latest ?? api.list();
}

/** Keeps trying while something waits, and follows what others do while the list is on the screen. */
export function followList(isVisible: () => boolean): () => void {
  const tick = () => {
    if (!document.hidden && (queue.length > 0 || isVisible())) void syncList();
  };
  const start = () => {
    if (!document.hidden) void syncList();
  };
  start();
  const timer = setInterval(tick, RETRY_MS);
  window.addEventListener('online', start);
  document.addEventListener('visibilitychange', start);
  return () => {
    clearInterval(timer);
    window.removeEventListener('online', start);
    document.removeEventListener('visibilitychange', start);
  };
}

/** After the database changes as a whole, nothing kept here is valid. */
export function forgetList(): void {
  for (const key of [QUEUE, LIST]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing was kept.
    }
  }
}

export function useShoppingList(): ShoppingListState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function isListed(items: ListItem[] | null, name: string): boolean {
  return !!items?.some((item) => !item.checked && fold(item.name) === fold(name));
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // It still works while the page is open.
  }
}

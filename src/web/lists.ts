import { useCallback, useEffect, useState } from 'react';
import type { Group, Store } from '../shared/types.ts';
import { api } from './api.ts';

export interface Lists {
  stores: Store[];
  /** Null until loaded. */
  groups: Group[] | null;
  failed: boolean;
  reload: () => Promise<void>;
}

/** Stores and groups to choose from, refreshed each time the screen appears. */
export function useLists(active: boolean): Lists {
  const [lists, setLists] = useState<Pick<Lists, 'stores' | 'groups'>>({ stores: [], groups: null });
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [stores, groups] = await Promise.all([api.stores(), api.groups()]);
      setLists({ stores, groups });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  return { ...lists, failed, reload };
}

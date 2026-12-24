import { useEffect, useState } from 'react';
import type { Me } from '../shared/types.ts';
import { VERSION } from '../shared/version.ts';
import { api } from './api.ts';
import { Icon } from './components/Icon.tsx';
import { t } from './i18n.ts';
import { Add, type OpenRequest } from './screens/Add.tsx';
import { Menu } from './screens/Menu.tsx';
import { Search } from './screens/Search.tsx';

const TABS = ['search', 'list', 'add', 'menu'] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [tab, setTab] = useState<Tab>('search');
  const [taps, setTaps] = useState<Record<Tab, number>>({ search: 0, list: 0, add: 0, menu: 0 });
  const [addRequest, setAddRequest] = useState<OpenRequest | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    const load = () => {
      if (!document.hidden) api.me().then(setMe, () => undefined);
    };
    load();
    // Phones keep the page open in the background, even while the app is updated.
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, []);

  function open(name: Tab) {
    setTab(name);
    setTaps((all) => ({ ...all, [name]: all[name] + 1 }));
  }

  return (
    <>
      <header>
        <Icon name="logo" size={42} />
        <h1>{t.tabs[tab]}</h1>
        {me && <span className="avatar" role="img" aria-label={me.displayName}>{initials(me.displayName)}</span>}
      </header>
      {me && me.version !== VERSION && (
        <div className="update" role="status">
          <span>{t.newVersion} {me.version}</span>
          <button type="button" className="primary" onClick={() => window.location.reload()}>{t.update}</button>
        </div>
      )}
      {/* Screens stay mounted, so changing tabs does not lose what was typed. */}
      <main hidden={tab !== 'search'}>
        <Search
          active={tab === 'search'}
          taps={taps.search}
          onAdd={(product) => {
            if (!product) return open('add');
            setTab('add');
            setAddRequest({ product });
          }}
        />
      </main>
      <main hidden={tab !== 'list'}><p className="muted">{t.listSoon}</p></main>
      <main hidden={tab !== 'add'}><Add active={tab === 'add'} taps={taps.add} request={addRequest} /></main>
      <main hidden={tab !== 'menu'}><Menu active={tab === 'menu'} me={me} /></main>
      <nav>
        {TABS.map((name) => (
          <button type="button" key={name} aria-current={name === tab ? 'page' : undefined} onClick={() => open(name)}>
            <Icon name={name} />
            {t.tabs[name]}
          </button>
        ))}
      </nav>
    </>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words.at(-1) : ''].map((word) => word?.charAt(0) ?? '').join('').toUpperCase();
}

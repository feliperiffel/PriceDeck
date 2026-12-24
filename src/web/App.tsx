import { useEffect, useState, type ReactNode } from 'react';
import type { Me } from '../shared/types.ts';
import { VERSION } from '../shared/version.ts';
import { api } from './api.ts';
import { t } from './i18n.ts';
import { Add, type OpenRequest } from './screens/Add.tsx';
import { Menu } from './screens/Menu.tsx';
import { Search } from './screens/Search.tsx';
import tag from './tag.png';

const TABS = ['search', 'list', 'add', 'menu'] as const;
type Tab = (typeof TABS)[number];

const ICONS: Record<Tab, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" /></>,
  list: <path d="m3 6 1.500 1.500L7 5M3 12l1.500 1.500L7 11M3 18l1.500 1.500L7 17M11 6h10M11 12h10M11 18h10" />,
  add: <><path d="M12 3h7a2 2 0 0 1 2 2v7l-9 9-9-9z" /><path d="M12 9v6M9 12h6" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
};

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
        <img src={tag} alt="" width="28" height="42" />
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
            <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>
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

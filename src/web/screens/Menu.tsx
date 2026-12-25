import { useCallback, useEffect, useRef, useState } from 'react';
import type { BarcodeConflict, Me } from '../../shared/types.ts';
import { api } from '../api.ts';
import { t } from '../i18n.ts';
import type { BaseProps } from './Browser.tsx';
import { DatabasePanel } from './DatabasePanel.tsx';
import { Duplicates } from './Duplicates.tsx';
import { Groups } from './Groups.tsx';
import { SetupCheck } from './SetupCheck.tsx';

type Screen = 'groups' | 'duplicates' | 'check';

/** taps counts how many times the tab was tapped: each one goes back to the menu. */
export function Menu({ me, taps, ...props }: BaseProps & { me: Me | null; taps: number }) {
  const { active } = props;
  const [screen, setScreen] = useState<Screen | null>(null);
  const [conflicts, setConflicts] = useState<BarcodeConflict[] | null>(null);
  const [failed, setFailed] = useState(false);
  const unsaved = useRef(false);

  const loadConflicts = useCallback(() => {
    setFailed(false);
    api.conflicts().then(setConflicts, () => setFailed(true));
  }, []);

  useEffect(() => {
    if (active) loadConflicts();
  }, [active, props.lists.groups, loadConflicts]);
  useEffect(() => {
    // Something typed and not saved stays on the screen.
    if (!unsaved.current) setScreen(null);
  }, [taps]);

  if (screen) {
    return (
      <>
        <button type="button" className="link" onClick={() => (!unsaved.current || window.confirm(t.leaveConfirm)) && setScreen(null)}>← {t.tabs.menu}</button>
        {screen !== 'check' && <h2>{screen === 'groups' ? t.groups : t.duplicates}</h2>}
        {screen === 'groups' && <Groups {...props} unsaved={unsaved} />}
        {screen === 'duplicates' && <Duplicates {...props} conflicts={conflicts} failed={failed} onChange={setConflicts} />}
        {screen === 'check' && <SetupCheck active={active} me={me} />}
      </>
    );
  }
  return (
    <>
      <section>
        <button type="button" className="menu-item" onClick={() => setScreen('groups')}>
          {t.groups}
          {props.lists.groups && <span className="muted">{props.lists.groups.length}</span>}
        </button>
        <button type="button" className="menu-item" onClick={() => setScreen('duplicates')}>
          {t.duplicates}
          {conflicts && <span className={conflicts.length ? 'warn' : 'muted'}>{conflicts.length}</span>}
        </button>
      </section>
      <section>
        <dl>
          <dt>{t.user}</dt>
          <dd>{me?.displayName ?? '…'}</dd>
          <dt>{t.version}</dt>
          <dd className="mono">{me?.version ?? '…'}</dd>
        </dl>
        <button type="button" onClick={() => setScreen('check')}>{t.title}</button>
        <a className="button" href="https://github.com/feliperiffel/PriceDeck" target="_blank" rel="noreferrer">{t.sourceCode}</a>
      </section>
      <DatabasePanel />
    </>
  );
}

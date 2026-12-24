import { useState } from 'react';
import type { Me } from '../../shared/types.ts';
import { t } from '../i18n.ts';
import { DatabasePanel } from './DatabasePanel.tsx';
import { SetupCheck } from './SetupCheck.tsx';

export function Menu({ active, me }: { active: boolean; me: Me | null }) {
  const [checking, setChecking] = useState(false);
  if (checking) {
    return (
      <>
        <button type="button" onClick={() => setChecking(false)}>{t.back}</button>
        <SetupCheck active={active} me={me} />
      </>
    );
  }
  return (
    <>
      <section>
        <dl>
          <dt>{t.user}</dt>
          <dd>{me?.displayName ?? '…'}</dd>
          <dt>{t.version}</dt>
          <dd className="mono">{me?.version ?? '…'}</dd>
        </dl>
        <button type="button" onClick={() => setChecking(true)}>{t.title}</button>
        <a className="button" href="https://github.com/feliperiffel/PriceDeck" target="_blank" rel="noreferrer">{t.sourceCode}</a>
      </section>
      <DatabasePanel />
    </>
  );
}

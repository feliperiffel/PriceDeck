import { useState } from 'react';
import { api } from '../api.ts';
import { Panel } from '../components/Panel.tsx';
import { databaseName, isTest, switchDatabase } from '../database.ts';
import { t } from '../i18n.ts';
import { forgetList } from '../listStore.ts';
import { Field, Status } from './parts.tsx';

/** Chooses between the real and the test database, and erases the one in use. */
export function DatabasePanel() {
  const [erasing, setErasing] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      forgetList();
      window.location.reload();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <Panel title={t.database}>
      <div className="actions" role="group" aria-label={t.database}>
        <button type="button" aria-pressed={!isTest} disabled={busy} onClick={() => isTest && switchDatabase(false)}>{t.realData}</button>
        <button type="button" aria-pressed={isTest} disabled={busy} onClick={() => !isTest && switchDatabase(true)}>{t.testData}</button>
      </div>
      <small className="muted">{t.databaseHelp}</small>
      {isTest && (
        <button type="button" disabled={busy} onClick={() => window.confirm(t.copyConfirm) && run(api.copyRealData)}>{t.copyReal}</button>
      )}
      {erasing ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (isConfirmed(word)) void run(() => api.resetData(databaseName));
          }}
        >
          <p className="warn">{isTest ? t.eraseTestWarning : t.eraseRealWarning}</p>
          <Field label={`${t.typeToErase} ${t.eraseWord}`}>
            <input value={word} autoComplete="off" autoCapitalize="characters" onChange={(event) => setWord(event.target.value)} />
          </Field>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setErasing(false);
                setWord('');
              }}
            >
              {t.cancel}
            </button>
            <button className="danger" disabled={busy || !isConfirmed(word)}>{t.erase}</button>
          </div>
        </form>
      ) : (
        <button type="button" className="danger-text" disabled={busy} onClick={() => setErasing(true)}>{isTest ? t.eraseTest : t.eraseReal}</button>
      )}
      <Status message={failed ? { text: t.failed, ok: false } : null} />
    </Panel>
  );
}

function isConfirmed(word: string): boolean {
  return word.trim().toUpperCase() === t.eraseWord;
}

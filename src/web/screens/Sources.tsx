import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { formatQuantity } from '../../shared/price.ts';
import { parseQuantity } from '../../shared/quantity.ts';
import { SOURCE_FIELDS, type SourceConfig } from '../../shared/sources.ts';
import type { LookupSource, SourceList, SourceTest } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { Panel } from '../components/Panel.tsx';
import { locale, t } from '../i18n.ts';
import { uuid } from '../uuid.ts';
import { Field, Status, Thumb } from './parts.tsx';

const EMPTY: SourceConfig = { url: 'https://', headerName: '', headerValue: '', fields: {}, secondsBetween: 1 };

/** Where products are looked up, and the stores. Exists only in the desktop layout. */
export function Sources({ active }: { active: boolean }) {
  const [list, setList] = useState<SourceList | null>(null);
  /** The source being edited. A new one has an id that is not in the list yet. */
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unsaved = useRef(false);

  const load = useCallback(() => {
    api.sources().then(
      (answer) => {
        setList(answer);
        setProblem(null);
      },
      () => setProblem(t.failed),
    );
  }, []);
  useEffect(() => {
    if (active) load();
  }, [active, load]);

  /** Returns false when it failed. */
  async function change(action: Promise<SourceList>): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    try {
      setList(await action);
      return true;
    } catch (cause) {
      setProblem(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function edit(id: string | null) {
    if (id !== editing && (!unsaved.current || window.confirm(t.leaveConfirm))) setEditing(id);
  }

  function move(index: number, by: number) {
    const ids = list!.lookups.map((source) => source.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    void change(api.orderSources(ids));
  }

  const source = list?.lookups.find((entry) => entry.id === editing);
  return (
    <>
      <div className="stack side-list">
        <Status message={problem ? { text: problem, ok: false } : null} />
        <Panel title={t.lookupOrder} action={<button type="button" onClick={() => edit(uuid())}>+ {t.newSource}</button>}>
          <small className="muted">{t.lookupOrderHelp}</small>
          <ol className="source-list">
            {list?.lookups.map((entry, index) => (
              <li key={entry.id} className={entry.isActive ? undefined : 'past'}>
                <div className="with-icon">
                  <strong>{index + 1}. {entry.name}</strong>
                  <button type="button" className="icon" aria-label={`${t.moveUp}: ${entry.name}`} disabled={busy || index === 0} onClick={() => move(index, -1)}>↑</button>
                  <button type="button" className="icon" aria-label={`${t.moveDown}: ${entry.name}`} disabled={busy || index === list.lookups.length - 1} onClick={() => move(index, 1)}>↓</button>
                </div>
                <label className="check">
                  <input type="checkbox" checked={entry.isActive} disabled={busy} onChange={(event) => void change(api.changeSource(entry.id, { isActive: event.target.checked }))} />
                  {t.sourceActive}
                </label>
                <label className="check">
                  <input type="checkbox" checked={entry.needsConfirmation} disabled={busy} onChange={(event) => void change(api.changeSource(entry.id, { needsConfirmation: event.target.checked }))} />
                  {t.needsConfirmation}
                </label>
                {entry.config
                  ? <button type="button" className="link" onClick={() => edit(entry.id)}>{t.edit}</button>
                  : <small className="muted">{entry.isFriend ? t.fromFriendSource : t.builtIn}</small>}
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title={t.stores}>
          <small className="muted">{t.storesHelp}</small>
          <ul className="source-list">
            {list?.stores.map((store) => <StoreRow key={store.id} store={store} busy={busy} onChange={(values) => change(api.changeSource(store.id, values))} />)}
          </ul>
        </Panel>
      </div>
      <div className="detail">
        {editing && list ? (
          <SourceEditor
            key={editing}
            id={editing}
            source={source ?? null}
            unsaved={unsaved}
            onSaved={setList}
            onClose={() => setEditing(null)}
          />
        ) : <p className="muted">{t.sourcesIntro}</p>}
      </div>
    </>
  );
}

function StoreRow({ store, busy, onChange }: {
  store: SourceList['stores'][number];
  busy: boolean;
  onChange: (values: { name?: string; isActive?: boolean }) => Promise<boolean>;
}) {
  const [name, setName] = useState<string | null>(null);
  return (
    <li className={store.isActive ? undefined : 'past'}>
      {name === null ? (
        <div className="with-icon">
          <strong>{store.name}</strong>
          <small className="muted">{store.prices} {t.pricesCount[store.prices === 1 ? 0 : 1]}</small>
          <button type="button" className="link" onClick={() => setName(store.name)}>{t.rename}</button>
        </div>
      ) : (
        <form
          className="with-button"
          onSubmit={async (event) => {
            event.preventDefault();
            if (name.trim() && (name.trim() === store.name || (await onChange({ name: name.trim() })))) setName(null);
          }}
        >
          <input value={name} maxLength={60} aria-label={t.name} autoFocus onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setName(null)} />
          <button className="primary" disabled={busy || !name.trim()}>{t.save}</button>
        </form>
      )}
      <label className="check">
        <input type="checkbox" checked={store.isActive} disabled={busy} onChange={(event) => void onChange({ isActive: event.target.checked })} />
        {t.storeActive}
      </label>
    </li>
  );
}

function SourceEditor({ id, source, unsaved, onSaved, onClose }: {
  id: string;
  /** Null for a new one. */
  source: LookupSource | null;
  unsaved: { current: boolean };
  onSaved: (list: SourceList) => void;
  onClose: () => void;
}) {
  const initial = source?.config ?? EMPTY;
  const [name, setName] = useState(source?.name ?? '');
  const [config, setConfig] = useState(initial);
  /** Null keeps the saved key, which the server never shows. */
  const [key, setKey] = useState<string | null>(null);
  const [barcode, setBarcode] = useState('5449000000996');
  const [test, setTest] = useState<SourceTest | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = name !== (source?.name ?? '') || key !== null || JSON.stringify(config) !== JSON.stringify(initial);

  useEffect(() => {
    unsaved.current = typed;
  });
  useEffect(() => () => {
    unsaved.current = false;
  }, []);

  function change(values: Partial<SourceConfig>) {
    setConfig((before) => ({ ...before, ...values }));
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const secret = key === null ? {} : { key: key.trim() };

  function runTest(event: FormEvent) {
    event.preventDefault();
    if (!normalizeBarcode(barcode)) return setProblem(t.invalid);
    void run(async () => {
      setTest(null);
      const ask = (tried: SourceConfig) => api.testSource({ id, barcode, config: tried, ...secret });
      let answer = await ask(config);
      if (Object.values(config.fields).every((path) => !path) && Object.keys(answer.guess).length) {
        // Nothing was chosen yet, so start from a guess.
        change({ fields: answer.guess });
        answer = await ask({ ...config, fields: answer.guess });
      }
      setTest(answer);
    });
  }

  function save() {
    if (!name.trim()) return setProblem(t.problems.name);
    if (!config.fields.name) return setProblem(t.sourceNeedsName);
    void run(async () => {
      onSaved(await api.saveSource(id, { name: name.trim(), needsConfirmation: source?.needsConfirmation ?? true, config, ...secret }));
      unsaved.current = false;
      onClose();
    });
  }

  const value = (path: string | undefined) => test?.values.find((entry) => entry.path === path)?.value;
  const quantityText = [value(config.fields.quantity), value(config.fields.unit)].filter(Boolean).join(' ');
  const quantity = parseQuantity(quantityText) ?? parseQuantity(value(config.fields.name));
  const image = value(config.fields.image);

  return (
    <Panel
      title={source ? source.name : t.newSource}
      action={
        <>
          <button type="button" disabled={busy} onClick={() => (!typed || window.confirm(t.leaveConfirm)) && onClose()}>{t.cancel}</button>
          <button type="button" className="primary" disabled={busy} onClick={save}>{t.save}</button>
        </>
      }
    >
      <Status message={problem ? { text: problem, ok: false } : null} />
      <Field label={t.name}>
        <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label={t.sourceUrl}>
        <input className="mono" type="url" spellCheck={false} value={config.url} onChange={(event) => change({ url: event.target.value.trim() })} />
      </Field>
      <small className="muted">{t.sourceUrlHelp} <span className="mono">https://api.example.com/product/{'{barcode}'}?key={'{key}'}</span></small>
      <Field label={t.sourceKey}>
        <input
          type="password"
          autoComplete="off"
          value={key ?? ''}
          placeholder={source?.hasKey && key === null ? t.keySaved : t.optional}
          onChange={(event) => setKey(event.target.value)}
        />
      </Field>
      <details>
        <summary>{t.advanced}</summary>
        <div className="stack">
          <small className="muted">{t.headerHelp}</small>
          <div className="actions">
            <Field label={t.headerName}>
              <input className="mono" value={config.headerName} placeholder="Authorization" onChange={(event) => change({ headerName: event.target.value.trim() })} />
            </Field>
            <Field label={t.headerValue}>
              <input className="mono" value={config.headerValue} placeholder="Bearer {key}" onChange={(event) => change({ headerValue: event.target.value })} />
            </Field>
          </div>
          <Field label={t.secondsBetween}>
            <input type="number" min={0} max={3600} value={config.secondsBetween} onChange={(event) => change({ secondsBetween: Math.min(3600, Math.max(0, Number(event.target.value) || 0)) })} />
          </Field>
        </div>
      </details>
      <form className="with-button" onSubmit={runTest}>
        <Field label={t.testBarcode}>
          <input className="mono" inputMode="numeric" value={barcode} onChange={(event) => setBarcode(event.target.value)} />
        </Field>
        <button disabled={busy}>{busy ? t.searching : t.testSource}</button>
      </form>
      {test && test.status !== 'FOUND' && <p className="warn" role="status">{t.lookupStatus[test.status]}</p>}
      {test?.status === 'FOUND' && test.values.length === 0 && <p className="warn" role="status">{t.emptyAnswer}</p>}
      <h3>{t.sourceFields}</h3>
      <small className="muted">{test?.values.length ? t.sourceFieldsHelp : t.testFirst}</small>
      <div className="source-fields">
        {SOURCE_FIELDS.map((field) => {
          const path = config.fields[field] ?? '';
          return (
            <Field key={field} label={t.sourceField[field]}>
              <select
                value={path}
                onChange={(event) => {
                  const { [field]: _, ...others } = config.fields;
                  change({ fields: event.target.value ? { ...others, [field]: event.target.value } : others });
                }}
              >
                <option value="">–</option>
                {path && value(path) === undefined && <option value={path}>{path}</option>}
                {test?.values.map((entry) => <option key={entry.path} value={entry.path}>{entry.value.slice(0, 60)} ({entry.path})</option>)}
              </select>
            </Field>
          );
        })}
      </div>
      {test && value(config.fields.name) && (
        <div className="hint good-hint">
          <Thumb key={image} url={image?.startsWith('https://') ? image : null} />
          <p>
            <strong>{value(config.fields.name)}</strong><br />
            <small className="muted">
              {[value(config.fields.brand), quantity ? formatQuantity(quantity.packageQty, quantity.packCount, quantity.baseUnit, locale) : t.noQuantity].filter(Boolean).join(' · ')}
            </small>
          </p>
        </div>
      )}
      {source && (
        <button
          type="button"
          className="danger-text"
          disabled={busy}
          onClick={() => {
            if (!window.confirm(`${t.deleteSourceConfirm}\n${source.name}`)) return;
            void run(async () => {
              onSaved(await api.deleteSource(id));
              unsaved.current = false;
              onClose();
            });
          }}
        >
          {t.deleteSource}
        </button>
      )}
    </Panel>
  );
}

function errorText(cause: unknown): string {
  const code = cause instanceof ApiError ? cause.code : null;
  if (code === 'BAD_ADDRESS') return t.badAddress;
  if (code === 'NAME_IN_USE') return t.nameInUse;
  if (code === 'INVALID_BARCODE') return t.invalid;
  return cause instanceof ApiError && cause.status === 400 ? t.invalidData : t.failed;
}

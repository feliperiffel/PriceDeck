import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataPage, DataTable } from '../../shared/types.ts';
import { api, dataCsvUrl, type DataQuery } from '../api.ts';
import { locale, t } from '../i18n.ts';
import { Status } from './parts.tsx';

const TYPING_PAUSE_MS = 250;

/** The tables of the database, only to look at. Exists only in the desktop layout. */
export function Data({ active }: { active: boolean }) {
  const [tables, setTables] = useState<DataTable[]>([]);
  const [name, setName] = useState('products');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active) return;
    api.dataTables().then(
      (all) => {
        setTables(all);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [active]);

  const list = (isView: boolean) => (
    <ul>
      {tables.filter((table) => table.isView === isView).map((table) => (
        <li key={table.name}>
          <button type="button" aria-current={table.name === name || undefined} onClick={() => setName(table.name)}>
            <span className="mono">{table.name}</span>
            <small className="muted">{table.rows.toLocaleString(locale)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="side-list tables">
        <Status message={failed ? { text: t.failed, ok: false } : null} />
        <h3>{t.tables}</h3>
        {list(false)}
        <h3>{t.calculated}</h3>
        {list(true)}
      </div>
      <Table key={name} name={name} active={active} />
    </>
  );
}

function Table({ name, active }: { name: string; active: boolean }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState<DataQuery>({ search: '' });
  const [page, setPage] = useState(0);
  const [data, setData] = useState<DataPage | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const answer = await api.dataPage(name, query, page);
      if (request !== latest.current) return;
      setData(answer);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    }
  }, [name, query, page]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  useEffect(() => {
    if (text === query.search) return;
    const timer = setTimeout(() => change({ search: text }), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, query.search]);

  function change(values: Partial<DataQuery>) {
    setQuery((before) => ({ ...before, ...values }));
    setPage(0);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="table-view">
      <div className="search-bar">
        <input type="search" value={text} aria-label={t.searchTable} placeholder={t.searchTable} onChange={(event) => setText(event.target.value)} />
        <a className="button" href={dataCsvUrl(name, query)} download>{t.downloadCsv}</a>
      </div>
      <Status message={failed ? { text: t.failed, ok: false } : null} />
      {data && (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={name}>
          <table>
            <thead>
              <tr>
                {data.columns.map((column) => {
                  const sorted = query.sort === column;
                  return (
                    <th key={column} aria-sort={sorted ? (query.descending ? 'descending' : 'ascending') : undefined}>
                      <button type="button" onClick={() => change({ sort: column, descending: sorted && !query.descending })}>
                        {column}{sorted && (query.descending ? ' ↓' : ' ↑')}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((value, column) => (
                    <td key={data.columns[column]} className={typeof value === 'number' ? 'number' : undefined} title={value === null ? undefined : String(value)}>
                      {value === null ? <span className="muted">–</span> : value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pager">
        <small className="muted">{t.dataNote}</small>
        <span role="status">{data && `${data.total.toLocaleString(locale)} ${t.rows} · ${page + 1}/${pages}`}</span>
        <button type="button" aria-label={t.previousPage} disabled={page === 0} onClick={() => setPage(page - 1)}>←</button>
        <button type="button" aria-label={t.nextPage} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>→</button>
      </div>
    </div>
  );
}

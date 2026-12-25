import { fold } from '../shared/text.ts';
import type { DataPage, DataTable } from '../shared/types.ts';
import type { Db } from './db.ts';

const PAGE_SIZE = 50;

/** Columns that hold an id show the name it stands for. */
const NAMES: Record<string, string> = {
  product_id: 'SELECT name FROM products',
  group_id: 'SELECT name FROM product_groups',
  owner_id: 'SELECT name FROM (SELECT id, name FROM products UNION ALL SELECT id, name FROM product_groups)',
  source_id: 'SELECT name FROM sources',
  contact_id: 'SELECT name FROM contacts',
  tag_id: 'SELECT name FROM tags',
  user_id: 'SELECT display_name FROM users',
  created_by: 'SELECT display_name FROM users',
  added_by: 'SELECT display_name FROM users',
  checked_by: 'SELECT display_name FROM users',
};

export interface DataQuery {
  search?: string;
  sort?: string;
  descending?: boolean;
}

type Row = Record<string, string | number | null>;

/** Shows what is in the database. It only reads. */
export class DataService {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  tables(): DataTable[] {
    const found = this.db
      .prepare(`SELECT name, type = 'view' AS isView FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite~_%' ESCAPE '~' ORDER BY type, name`)
      .all() as { name: string; isView: number }[];
    return found.map(({ name, isView }) => ({
      name,
      isView: isView === 1,
      rows: (this.db.prepare(`SELECT count(*) AS n FROM ${quote(name)}`).get() as { n: number }).n,
    }));
  }

  /** Null when the table does not exist. Pages start at zero. */
  page(table: string, query: DataQuery, page: number): DataPage | null {
    const select = this.select(table, query);
    if (!select) return null;
    const { total } = this.db.prepare(`SELECT count(*) AS total FROM (${select.sql})`).get(...select.params) as { total: number };
    const rows = this.db
      .prepare(`${select.sql} ${select.order} LIMIT ? OFFSET ?`)
      .all(...select.params, PAGE_SIZE, page * PAGE_SIZE) as Row[];
    return { columns: select.columns, rows: rows.map((row) => select.columns.map((column) => row[column] ?? null)), total, pageSize: PAGE_SIZE };
  }

  csv(table: string, query: DataQuery): string | null {
    const select = this.select(table, query);
    if (!select) return null;
    const rows = this.db.prepare(`${select.sql} ${select.order}`).all(...select.params) as Row[];
    const lines = [select.columns, ...rows.map((row) => select.columns.map((column) => row[column] ?? null))];
    // The mark at the start makes Excel read accents correctly.
    return `\uFEFF${lines.map((line) => line.map(csvField).join(',')).join('\r\n')}\r\n`;
  }

  /** Erases everything but the people, the stores that come with the app and where products are looked up. */
  reset(): void {
    this.replaceAll((table) => {
      if (table === 'users') return;
      this.db.exec(`DELETE FROM ${quote(table)}${table === 'sources' ? " WHERE slug LIKE 'store-%' OR connector = 'friend'" : ''}`);
    });
  }

  /** Replaces everything here with what is in another database. */
  copyFrom(other: Db): void {
    this.replaceAll(
      (table) => this.db.exec(`DELETE FROM ${quote(table)}`),
      (table) => {
        const columns = (this.db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string }[]).map((column) => column.name);
        const names = columns.map(quote).join(', ');
        const insert = this.db.prepare(`INSERT INTO ${quote(table)} (${names}) VALUES (${columns.map(() => '?').join(', ')})`);
        // One row at a time, because photos may not fit in memory together.
        for (const row of other.prepare(`SELECT ${names} FROM ${quote(table)} ORDER BY rowid`).iterate()) {
          insert.run(...(Object.values(row as object) as (string | number | null | Uint8Array)[]));
        }
        // Each database has its own keys, so the numbers compared with a friend are no longer the same.
        if (table === 'contacts') this.db.exec('UPDATE contacts SET is_verified = 0');
      },
    );
  }

  private replaceAll(erase: (table: string) => void, fill?: (table: string) => void): void {
    // In the order they were created: a price is only accepted after its store.
    const tables = (this.db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite~_%' ESCAPE '~' ORDER BY rowid")
      .all() as { name: string }[]).map((table) => table.name);
    this.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        tables.forEach(erase);
        if (fill) tables.forEach(fill);
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON');
    }
    this.db.exec('VACUUM');
  }

  private select(name: string, { search = '', sort, descending = false }: DataQuery) {
    // Names cannot be parameters in SQL, so only the ones that exist are accepted.
    const table = this.tables().find((entry) => entry.name === name);
    if (!table) return null;
    const info = this.db.prepare(`PRAGMA table_info(${quote(name)})`).all() as { name: string; type: string }[];
    // The id says the least, so it goes last.
    info.sort((a, b) => Number(a.name === 'id') - Number(b.name === 'id'));
    const columns = info.map((column) => column.name);
    const fields = info.map(({ name: column, type }) => {
      const source = `x.${quote(column)}`;
      // The keys of the sources stay out of the screen and of the files.
      if (name === 'sources' && column === 'config') return `json_remove(${source}, '$.key') AS ${quote(column)}`;
      if (type === 'BLOB') return `length(${source}) || ' bytes' AS ${quote(column)}`;
      return NAMES[column] ? `coalesce((${NAMES[column]} WHERE id = ${source}), ${source}) AS ${quote(column)}` : source;
    });
    const words = fold(search).split(/\s+/).filter(Boolean).slice(0, 8);
    const text = `fold(concat_ws(' ', ${columns.map(quote).join(', ')}))`;
    const newest = table.isView ? '1' : '"#row" DESC';
    return {
      columns,
      params: words,
      sql: `SELECT * FROM (SELECT ${fields.join(', ')}${table.isView ? '' : ', x.rowid AS "#row"'} FROM ${quote(name)} x)
            WHERE ${words.map(() => `instr(${text}, ?) > 0`).join(' AND ') || '1'}`,
      order: `ORDER BY ${sort && columns.includes(sort) ? `${quote(sort)} COLLATE NOCASE ${descending ? 'DESC' : 'ASC'}, ` : ''}${newest}`,
    };
  }
}

function quote(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function csvField(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  // Spreadsheets would run text that starts like a formula, and names come from outside sources.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

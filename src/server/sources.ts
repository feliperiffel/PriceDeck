import { randomUUID } from 'node:crypto';
import { guessFields, listValues, type SourceConfig } from '../shared/sources.ts';
import { fold } from '../shared/text.ts';
import type { LookupSource, SourceList, SourceTest, SourceTestRequest, SourceSave } from '../shared/types.ts';
import { CatalogError } from './catalog.ts';
import { askJsonApi, isAllowedAddress, JSON_API, toSourceProduct, type Resolve, type StoredConfig } from './connectors/json-api.ts';
import { ConnectorError, type Fetch } from './connectors/types.ts';
import type { Db } from './db.ts';
import { FRIEND, LOOKUP_CACHE } from './lookup.ts';

interface Row {
  id: string;
  slug: string;
  name: string;
  connector: string;
  config: string | null;
  isActive: number;
  needsConfirmation: number;
}

/** Where products are looked up and in which order, and the stores that have prices. */
export class SourceService {
  private readonly db: Db;
  private readonly fetcher: Fetch | undefined;
  private readonly resolve: Resolve | undefined;

  constructor(db: Db, fetcher?: Fetch, resolve?: Resolve) {
    this.db = db;
    this.fetcher = fetcher;
    this.resolve = resolve;
  }

  list(): SourceList {
    const stores = this.db
      .prepare(
        `SELECT s.id, s.name, s.is_active AS isActive,
                (SELECT count(*) FROM price_observations o WHERE o.source_id = s.id AND o.voided_at IS NULL) AS prices
         FROM sources s WHERE s.is_store = 1 ORDER BY s.is_active DESC, s.name`,
      )
      .all() as { id: string; name: string; isActive: number; prices: number }[];
    return { lookups: this.rows().map(view), stores: stores.map((store) => ({ ...store, isActive: store.isActive === 1 })) };
  }

  /** Creates or changes a source added by a person. */
  save(id: string, { name, needsConfirmation, config, key }: SourceSave): void {
    if (!isAllowedAddress(config.url)) throw new CatalogError('BAD_ADDRESS');
    if (!config.fields.name) throw new CatalogError('INVALID', 'The name is required');
    const known = this.db.prepare('SELECT connector FROM sources WHERE id = ?').get(id) as { connector: string | null } | undefined;
    if (known && known.connector !== JSON_API) throw new CatalogError('INVALID', 'This source comes with the app');
    this.refuseRepeatedName(id, name);
    const stored = JSON.stringify(this.withKey(id, config, key));
    if (known) {
      this.db.prepare('UPDATE sources SET name = ?, needs_confirmation = ?, config = ? WHERE id = ?').run(name.trim(), needsConfirmation ? 1 : 0, stored, id);
      this.forgetAnswers(id);
      return;
    }
    const slug = `${fold(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'source'}-${randomUUID().slice(0, 4)}`;
    this.db
      .prepare(
        `INSERT INTO sources (id, slug, name, is_store, connector, config, lookup_order, needs_confirmation)
         VALUES (?, ?, ?, 0, ?, ?, (SELECT coalesce(max(lookup_order), 0) + 10 FROM sources), ?)`,
      )
      .run(id, slug, name.trim(), JSON_API, stored, needsConfirmation ? 1 : 0);
  }

  change(id: string, { isActive, needsConfirmation, name }: { isActive?: boolean; needsConfirmation?: boolean; name?: string }): void {
    const source = this.db.prepare('SELECT is_store AS isStore FROM sources WHERE id = ?').get(id) as { isStore: number } | undefined;
    if (!source) throw new CatalogError('NOT_FOUND');
    if (name !== undefined) {
      if (!source.isStore) throw new CatalogError('INVALID');
      this.refuseRepeatedName(id, name);
      this.db.prepare('UPDATE sources SET name = ? WHERE id = ?').run(name.trim(), id);
    }
    if (isActive !== undefined) this.db.prepare('UPDATE sources SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
    if (needsConfirmation !== undefined) this.db.prepare('UPDATE sources SET needs_confirmation = ? WHERE id = ?').run(needsConfirmation ? 1 : 0, id);
  }

  /** Sources missing from the list keep their place after the others. */
  order(ids: string[]): void {
    const all = this.rows().map((row) => row.id);
    const next = [...new Set([...ids.filter((id) => all.includes(id)), ...all])];
    const update = this.db.prepare('UPDATE sources SET lookup_order = ? WHERE id = ?');
    next.forEach((id, index) => update.run((index + 1) * 10, id));
  }

  /** Only the ones added by a person. What they already filled in stays in the products. */
  remove(id: string): void {
    this.forgetAnswers(id);
    if (!this.db.prepare('DELETE FROM sources WHERE id = ? AND connector = ?').run(id, JSON_API).changes) throw new CatalogError('NOT_FOUND');
  }

  /** Asks the source without saving anything, to show what it answers. */
  async test({ id, config, key, barcode }: SourceTestRequest): Promise<SourceTest> {
    if (!isAllowedAddress(config.url)) throw new CatalogError('BAD_ADDRESS');
    if (!this.fetcher) return { status: 'UNAVAILABLE', values: [], guess: {}, product: null };
    try {
      const answer = await askJsonApi(this.fetcher, this.withKey(id, config, key), barcode, this.resolve);
      const values = listValues(answer);
      return { status: answer === null ? 'NOT_FOUND' : 'FOUND', values, guess: guessFields(values), product: toSourceProduct(answer, config, barcode) };
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      return { status: error.kind, values: [], guess: {}, product: null };
    }
  }

  private rows(): Row[] {
    return this.db
      .prepare(
        `SELECT id, slug, name, connector, config, is_active AS isActive, needs_confirmation AS needsConfirmation
         FROM sources WHERE lookup_order IS NOT NULL ORDER BY lookup_order, slug`,
      )
      .all() as unknown as Row[];
  }

  /** Without a new key the saved one stays, but only for the same site: another one must not receive it. */
  private withKey(id: string, config: SourceConfig, key: string | undefined): StoredConfig {
    if (key !== undefined) return key ? { ...config, key } : config;
    const row = this.db.prepare('SELECT config FROM sources WHERE id = ? AND connector = ?').get(id, JSON_API) as { config: string } | undefined;
    const saved = row && (JSON.parse(row.config) as StoredConfig);
    return saved?.key && new URL(saved.url).host === new URL(config.url).host ? { ...config, key: saved.key } : config;
  }

  private refuseRepeatedName(id: string, name: string): void {
    if (this.db.prepare('SELECT 1 FROM sources WHERE fold(name) = ? AND id <> ?').get(fold(name), id)) throw new CatalogError('NAME_IN_USE');
  }

  private forgetAnswers(id: string): void {
    const row = this.db.prepare('SELECT slug FROM sources WHERE id = ?').get(id) as { slug: string } | undefined;
    if (row) this.db.prepare("DELETE FROM documents WHERE collection = ? AND substr(key, 1, length(?2)) = ?2").run(LOOKUP_CACHE, `${row.slug}:`);
  }
}

function view(row: Row): LookupSource {
  const base = { id: row.id, name: row.name, isActive: row.isActive === 1, needsConfirmation: row.needsConfirmation === 1, isFriend: row.connector === FRIEND };
  if (row.connector !== JSON_API || !row.config) return { ...base, config: null, hasKey: false };
  const { key, ...config } = JSON.parse(row.config) as StoredConfig;
  return { ...base, config, hasKey: !!key };
}

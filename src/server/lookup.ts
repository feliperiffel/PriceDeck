import type { LookupProduct, LookupResult, LookupStatus, LookupStep, SourceProduct } from '../shared/types.ts';
import { parseQuantity } from '../shared/quantity.ts';
import type { Db } from './db.ts';
import { JSON_API, jsonApi, type Resolve, type StoredConfig } from './connectors/json-api.ts';
import { findInFriend } from './connectors/friend.ts';
import { ConnectorError, type Fetch, type SourceConnector } from './connectors/types.ts';

const DAY = 24 * 60 * 60 * 1000;
const FOUND_TTL = 7 * DAY;
const NOT_FOUND_TTL = DAY;
const MAX_WAIT_MS = 3000;
/** The value of sources.connector for what a friend sent. */
export const FRIEND = 'friend';
export const LOOKUP_CACHE = 'lookup-cache';

interface SourceRow {
  slug: string;
  connector: string;
  config: string | null;
  needs_confirmation: number;
}

interface Answer {
  step: LookupStep;
  product: SourceProduct | null;
}

export class LookupService {
  private readonly db: Db;
  private readonly connectors: Map<string, SourceConnector>;
  private readonly fetcher: Fetch | undefined;
  private readonly resolve: Resolve | undefined;
  private readonly nextSlot = new Map<string, number>();

  /** The fetcher is for the sources added by a person. */
  constructor(db: Db, connectors: SourceConnector[], fetcher?: Fetch, resolve?: Resolve) {
    this.db = db;
    this.fetcher = fetcher;
    this.resolve = resolve;
    this.connectors = new Map(connectors.map((connector) => [connector.key, connector]));
  }

  /** Asks each source in the order stored in the database until name and quantity are known. */
  async lookup(barcode: string): Promise<LookupResult> {
    const steps: LookupStep[] = [];
    const trusted: LookupProduct = { tags: [], sources: [] };
    let suggestion: LookupProduct | null = null;

    for (const source of this.sources()) {
      const answer = source.connector === FRIEND ? this.askFriend(source, barcode) : await this.askConnector(source, barcode);
      if (!answer) continue;
      const { step, product } = answer;
      steps.push(step);
      if (!product) continue;
      if (source.needs_confirmation) {
        suggestion ??= merge({ tags: [], sources: [] }, product, source.slug);
      } else {
        merge(trusted, product, source.slug);
        if (isComplete(trusted)) break;
      }
    }

    const product = trusted.sources.length ? trusted : null;
    return { barcode, product, suggestion, complete: isComplete(trusted), steps };
  }

  private askFriend({ slug, config }: SourceRow, barcode: string): Answer {
    const { contactId } = JSON.parse(config!) as { contactId: string };
    const product = findInFriend(this.db, contactId, barcode);
    return { step: { source: slug, status: product ? 'FOUND' : 'NOT_FOUND', cached: false, ms: 0 }, product };
  }

  private async askConnector(source: SourceRow, barcode: string): Promise<Answer | null> {
    const connector = this.connectorOf(source);
    return connector?.lookupByBarcode ? this.ask(source.slug, connector, barcode) : null;
  }

  private connectorOf({ slug, connector, config }: SourceRow): SourceConnector | undefined {
    if (connector !== JSON_API) return this.connectors.get(connector);
    return this.fetcher && config ? jsonApi(this.fetcher, slug, JSON.parse(config) as StoredConfig, this.resolve) : undefined;
  }

  private sources(): SourceRow[] {
    return this.db
      .prepare(
        `SELECT slug, connector, config, needs_confirmation FROM sources
         WHERE is_active = 1 AND lookup_order IS NOT NULL
         ORDER BY lookup_order, slug`,
      )
      .all() as unknown as SourceRow[];
  }

  private async ask(
    slug: string,
    connector: SourceConnector,
    barcode: string,
  ): Promise<Answer> {
    const started = Date.now();
    const done = (status: LookupStatus, product: SourceProduct | null, cached = false) => ({
      step: { source: slug, status, cached, ms: Date.now() - started },
      product,
    });

    const cacheKey = `${slug}:${barcode}`;
    const cached = this.readCache(cacheKey);
    if (cached) return done(cached.product ? 'FOUND' : 'NOT_FOUND', cached.product, true);

    try {
      await this.waitForSlot(connector);
      const product = await connector.lookupByBarcode!(barcode);
      this.writeCache(cacheKey, product);
      return done(product ? 'FOUND' : 'NOT_FOUND', product);
    } catch (error) {
      const kind = error instanceof ConnectorError ? error.kind : 'PARSE_FAILED';
      return done(kind, null);
    }
  }

  private async waitForSlot(connector: SourceConnector): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot.get(connector.key) ?? 0);
    if (slot - now > MAX_WAIT_MS) throw new ConnectorError('RATE_LIMITED', 'Local rate limit');
    this.nextSlot.set(connector.key, slot + connector.minRequestIntervalMs);
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }

  private readCache(key: string): { product: SourceProduct | null } | null {
    const row = this.db
      .prepare('SELECT data FROM documents WHERE collection = ? AND key = ? AND expires_at > ?')
      .get(LOOKUP_CACHE, key, new Date().toISOString()) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }

  private writeCache(key: string, product: SourceProduct | null): void {
    const now = Date.now();
    const expires = new Date(now + (product ? FOUND_TTL : NOT_FOUND_TTL)).toISOString();
    this.db
      .prepare('INSERT OR REPLACE INTO documents (collection, key, data, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(LOOKUP_CACHE, key, JSON.stringify({ product }), expires, new Date(now).toISOString());
  }
}

/** Fills only what is still missing. */
function merge(target: LookupProduct, from: SourceProduct, slug: string): LookupProduct {
  target.name ??= from.name;
  target.brand ??= from.brand;
  target.imageUrl ??= from.imageUrl;
  target.groupName ??= from.groupName;
  if (!target.quantity) {
    const quantity = from.quantity ?? parseQuantity(from.quantityText) ?? parseQuantity(from.name);
    if (quantity) {
      target.quantity = quantity;
      target.quantityText = from.quantityText;
    } else {
      target.quantityText ??= from.quantityText;
    }
  }
  if (!target.tags.length) target.tags = from.tags ?? [];
  target.sources.push(slug);
  return target;
}

function isComplete(product: LookupProduct): boolean {
  return !!product.name && !!product.quantity;
}

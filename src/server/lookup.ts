import type { LookupProduct, LookupResult, LookupStatus, LookupStep, SourceProduct } from '../shared/types.ts';
import { parseQuantity } from '../shared/quantity.ts';
import type { Db } from './db.ts';
import { ConnectorError, type SourceConnector } from './connectors/types.ts';

const DAY = 24 * 60 * 60 * 1000;
const FOUND_TTL = 7 * DAY;
const NOT_FOUND_TTL = DAY;
const MAX_WAIT_MS = 3000;
const CACHE = 'lookup-cache';

interface SourceRow {
  slug: string;
  connector: string;
  needs_confirmation: number;
}

export class LookupService {
  private readonly db: Db;
  private readonly connectors: Map<string, SourceConnector>;
  private readonly nextSlot = new Map<string, number>();

  constructor(db: Db, connectors: SourceConnector[]) {
    this.db = db;
    this.connectors = new Map(connectors.map((connector) => [connector.key, connector]));
  }

  /** Asks each source in the order stored in the database until name and quantity are known. */
  async lookup(barcode: string): Promise<LookupResult> {
    const steps: LookupStep[] = [];
    const trusted: LookupProduct = { tags: [], sources: [] };
    let suggestion: LookupProduct | null = null;

    for (const source of this.sources()) {
      const connector = this.connectors.get(source.connector);
      if (!connector?.lookupByBarcode) continue;
      const { step, product } = await this.ask(source.slug, connector, barcode);
      steps.push(step);
      if (!product) continue;
      if (source.needs_confirmation) {
        suggestion ??= merge({ tags: [], sources: [] }, product, source.slug);
      } else {
        merge(trusted, product, source.slug);
        if (isComplete(trusted)) break;
      }
    }

    // Doubtful data is only offered when no trusted source knows the product.
    const needsConfirmation = !trusted.name && suggestion !== null;
    const product = needsConfirmation ? suggestion : trusted.sources.length ? trusted : null;
    return { barcode, product, needsConfirmation, complete: !!product && isComplete(product), steps };
  }

  private sources(): SourceRow[] {
    return this.db
      .prepare(
        `SELECT slug, connector, needs_confirmation FROM sources
         WHERE is_active = 1 AND lookup_order IS NOT NULL
         ORDER BY lookup_order, slug`,
      )
      .all() as unknown as SourceRow[];
  }

  private async ask(
    slug: string,
    connector: SourceConnector,
    barcode: string,
  ): Promise<{ step: LookupStep; product: SourceProduct | null }> {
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
      .get(CACHE, key, new Date().toISOString()) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }

  private writeCache(key: string, product: SourceProduct | null): void {
    const now = Date.now();
    const expires = new Date(now + (product ? FOUND_TTL : NOT_FOUND_TTL)).toISOString();
    this.db
      .prepare('INSERT OR REPLACE INTO documents (collection, key, data, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(CACHE, key, JSON.stringify({ product }), expires, new Date(now).toISOString());
  }
}

/** Fills only what is still missing. */
function merge(target: LookupProduct, from: SourceProduct, slug: string): LookupProduct {
  target.name ??= from.name;
  target.brand ??= from.brand;
  target.imageUrl ??= from.imageUrl;
  if (!target.quantity) {
    const quantity = parseQuantity(from.quantityText);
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

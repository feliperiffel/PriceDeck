import type { LookupResult, RecentItem } from '../shared/types.ts';
import type { CatalogService } from './catalog.ts';
import type { Db } from './db.ts';

const RECENT = 'recent';
const KEEP = 20;

type Entry = { productId: string } | { groupId: string } | { barcode: string; name: string | null; imageUrl: string | null };

/** What each person looked up, newest first. Kept here because a phone at home and away uses two addresses. */
export class RecentService {
  private readonly db: Db;
  private readonly catalog: CatalogService;

  constructor(db: Db, catalog: CatalogService) {
    this.db = db;
    this.catalog = catalog;
  }

  addProduct(userId: string, productId: string): void {
    this.add(userId, productId, { productId });
  }

  addGroup(userId: string, groupId: string): void {
    this.add(userId, groupId, { groupId });
  }

  addUnknown(userId: string, barcode: string, { product }: LookupResult): void {
    this.add(userId, barcode, { barcode, name: product?.name ?? null, imageUrl: product?.imageUrl ?? null });
  }

  list(userId: string): RecentItem[] {
    // A barcode registered after it was looked up becomes its product.
    const entries = this.entries(userId).map((entry) => {
      const productId = 'barcode' in entry && this.catalog.findByBarcode(entry.barcode, userId)?.id;
      return productId ? { productId } : entry;
    });
    const ids = [...new Set(entries.flatMap((entry) => ('productId' in entry ? entry.productId : [])))];
    const products = new Map(this.catalog.summariesOf(ids).map((product) => [product.id, product]));
    const items: RecentItem[] = [];
    for (const entry of entries) {
      if ('barcode' in entry) {
        items.push({ kind: 'unknown', ...entry });
        continue;
      }
      if ('groupId' in entry) {
        const group = this.catalog.groupSummary(entry.groupId);
        if (group) items.push({ kind: 'group', group });
        continue;
      }
      const product = products.get(entry.productId);
      if (product) items.push({ kind: 'product', product });
      products.delete(entry.productId);
    }
    return items;
  }

  private entries(userId: string): Entry[] {
    const rows = this.db
      .prepare('SELECT data FROM documents WHERE collection = ? ORDER BY updated_at DESC, rowid DESC')
      .all(collection(userId)) as { data: string }[];
    return rows.map((row) => JSON.parse(row.data) as Entry);
  }

  private add(userId: string, key: string, entry: Entry): void {
    this.db
      .prepare('INSERT OR REPLACE INTO documents (collection, key, data, updated_at) VALUES (?, ?, ?, ?)')
      .run(collection(userId), key, JSON.stringify(entry), new Date().toISOString());
    this.db
      .prepare(
        `DELETE FROM documents WHERE collection = ?1 AND key NOT IN (
           SELECT key FROM documents WHERE collection = ?1 ORDER BY updated_at DESC, rowid DESC LIMIT ?2)`,
      )
      .run(collection(userId), KEEP);
  }
}

function collection(userId: string): string {
  return `${RECENT}:${userId}`;
}

import { randomUUID } from 'node:crypto';
import { fold } from '../shared/text.ts';
import type { BaseUnit } from '../shared/quantity.ts';
import type {
  BarcodeConflict, Group, GroupFields, GroupPrice, GroupSummary, GroupView, PriceEntry, ProductDetail, ProductHistory, ProductSummary, ProductView, RatingEntry, SaveError, SaveRequest, Store,
} from '../shared/types.ts';
import type { Db } from './db.ts';
import { friendPrices } from './friend-prices.ts';
import type { PhotoService } from './photos.ts';

export class CatalogError extends Error {
  readonly code: SaveError;
  constructor(code: SaveError, message: string = code) {
    super(message);
    this.code = code;
  }
}

type SavedProduct = NonNullable<SaveRequest['product']>;

const NEW_STORE_CURRENCY = 'EUR';
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export class CatalogService {
  private readonly db: Db;
  private readonly photos: PhotoService;

  constructor(db: Db, photos: PhotoService) {
    this.db = db;
    this.photos = photos;
  }

  /** The stores with the most prices come first. */
  stores(): Store[] {
    return this.db
      .prepare(
        `SELECT s.id, s.name, s.currency FROM sources s
         LEFT JOIN price_observations o ON o.source_id = s.id AND o.voided_at IS NULL
         WHERE s.is_store = 1 AND s.is_active = 1
         GROUP BY s.id ORDER BY count(o.id) DESC, s.name`,
      )
      .all() as unknown as Store[];
  }

  groups(): Group[] {
    const rows = this.db
      .prepare(
        `SELECT g.id, g.name, g.base_unit AS baseUnit, g.description, g.image_url AS imageUrl,
                count(DISTINCT m.product_id) AS productCount,
                json_group_array(DISTINCT t.name) FILTER (WHERE t.name IS NOT NULL) AS tags
         FROM product_groups g
         LEFT JOIN product_group_members m ON m.group_id = g.id
         LEFT JOIN product_tags pt ON pt.product_id = m.product_id
         LEFT JOIN tags t ON t.id = pt.tag_id
         GROUP BY g.id
         ORDER BY g.name`,
      )
      .all() as unknown as (Omit<Group, 'tags'> & { tags: string })[];
    return rows.map((row) => ({ ...row, tags: JSON.parse(row.tags) as string[] }));
  }

  findByBarcode(barcode: string, userId: string): ProductDetail | null {
    const row = this.db
      .prepare("SELECT product_id FROM product_identifiers WHERE type = 'BARCODE' AND value = ?")
      .get(barcode) as { product_id: string } | undefined;
    return row ? this.product(row.product_id, userId) : null;
  }

  /** Every word must appear in the name, brand, group or tags. Without words, the latest activity comes first. */
  search(query: string): ProductSummary[] {
    const words = fold(query).split(/\s+/).filter(Boolean).slice(0, 8);
    const latestActivity = `max(p.updated_at,
      coalesce((SELECT max(observed_at) FROM price_observations o WHERE o.product_id = p.id), ''),
      coalesce((SELECT max(recorded_at) FROM product_feedback o WHERE o.product_id = p.id), '')) DESC, p.name`;
    return this.summaries(
      words.map(() => 'instr(f.text, ?) > 0').join(' AND ') || '1',
      words,
      words.length ? 'f.group_name, b.ppsu IS NULL, b.ppsu, p.name' : latestActivity,
    );
  }

  /** Products in the order of the ids. Unknown and archived ones are left out. */
  summariesOf(ids: string[]): ProductSummary[] {
    const found = new Map(
      this.summaries(`p.id IN (${ids.map(() => '?').join(', ')})`, ids, 'p.id').map((product) => [product.id, product]),
    );
    return ids.flatMap((id) => found.get(id) ?? []);
  }

  private summaries(where: string, params: string[], order: string, limit = 50): ProductSummary[] {
    const rows = this.db
      .prepare(
        `WITH found AS (
           SELECT p.id, g.name AS group_name,
                  fold(concat_ws(' ', p.name, p.brand, g.name, group_concat(t.name, ' '))) AS text
           FROM products p
           LEFT JOIN product_group_members m ON m.product_id = p.id
           LEFT JOIN product_groups g ON g.id = m.group_id
           LEFT JOIN product_tags pt ON pt.product_id = p.id
           LEFT JOIN tags t ON t.id = pt.tag_id
           WHERE p.archived_at IS NULL
           GROUP BY p.id
         ), best AS (
           SELECT c.*, s.name AS store_name,
                  row_number() OVER (PARTITION BY c.product_id ORDER BY c.ppsu, c.observed_at DESC) AS rn
           FROM current_prices c JOIN sources s ON s.id = c.source_id AND s.is_active = 1
         )
         SELECT p.id, p.name, p.brand, p.image_url, p.base_unit, p.package_qty, p.pack_count, f.group_name,
                r.avg_rating, coalesce(r.rating_count, 0) AS rating_count,
                (SELECT note FROM product_feedback n WHERE n.product_id = p.id AND n.note IS NOT NULL
                 ORDER BY n.recorded_at DESC, n.rowid DESC LIMIT 1) AS note,
                b.source_id, b.store_name, b.currency, b.price, b.ppsu, b.needs_loyalty, b.observed_at
         FROM found f
         JOIN products p ON p.id = f.id
         LEFT JOIN best b ON b.product_id = p.id AND b.rn = 1
         LEFT JOIN product_ratings r ON r.product_id = p.id
         WHERE ${where}
         ORDER BY ${order}
         LIMIT ?`,
      )
      .all(...params, limit) as Record<string, string | number | null>[];
    const disputed = new Set(this.disputes().flatMap((entry) => [entry.ownerId, entry.otherId]));
    return rows.map((row) => {
      const shared = { avgRating: row['avg_rating'] as number | null, ratingCount: row['rating_count'] as number };
      const baseUnit = row['base_unit'] as BaseUnit;
      return {
        ...shared,
        id: row['id'] as string,
        name: row['name'] as string,
        brand: row['brand'] as string | null,
        imageUrl: row['image_url'] as string | null,
        baseUnit,
        packageQty: row['package_qty'] as number,
        packCount: row['pack_count'] as number,
        groupName: row['group_name'] as string | null,
        note: row['note'] as string | null,
        hasDuplicate: disputed.has(row['id'] as string),
        best:
          row['source_id'] === null
            ? null
            : {
                ...shared,
                productId: row['id'] as string,
                productName: row['name'] as string,
                storeId: row['source_id'] as string,
                storeName: row['store_name'] as string,
                currency: row['currency'] as string,
                price: row['price'] as number,
                ppsu: row['ppsu'] as number,
                baseUnit,
                needsLoyalty: row['needs_loyalty'] === 1,
                observedAt: row['observed_at'] as string,
              },
      };
    });
  }

  /** Null when the group no longer exists. */
  groupSummary(id: string): GroupSummary | null {
    const row = this.db
      .prepare('SELECT id, name, image_url AS imageUrl, (SELECT count(*) FROM product_group_members WHERE group_id = g.id) AS productCount FROM product_groups g WHERE id = ?')
      .get(id) as Omit<GroupSummary, 'best'> | undefined;
    return row ? { ...row, best: this.groupPrices(id)[0] ?? null } : null;
  }

  group(id: string): GroupView | null {
    const group = this.db
      .prepare('SELECT id, name, description, image_url AS imageUrl FROM product_groups WHERE id = ?')
      .get(id) as (GroupFields & { id: string }) | undefined;
    if (!group) return null;
    const prices = this.groupPrices(id);
    const priced = new Set(prices.map((entry) => entry.productId));
    const members = this.db
      .prepare(
        `SELECT p.id, p.name FROM product_group_members m JOIN products p ON p.id = m.product_id
         WHERE m.group_id = ? AND p.archived_at IS NULL ORDER BY p.name`,
      )
      .all(id) as { id: string; name: string }[];
    return { ...group, productCount: members.length, prices, withoutPrice: members.filter((member) => !priced.has(member.id)).map(({ id, name }) => ({ id, name })), friendPrices: friendPrices(this.db, id) };
  }

  history(productId: string, userId: string, limit = 100): ProductHistory | null {
    const view = this.view(productId, userId);
    if (!view) return null;
    const history = this.db
      .prepare(
        `SELECT o.id, s.name AS storeName, o.currency, o.price_regular AS regular, o.price_promo AS promo,
                o.promo_label AS promoLabel, o.promo_ends_at AS promoEndsAt, o.requires_loyalty AS requiresLoyalty,
                o.deposit, coalesce(o.price_promo, o.price_regular) / o.base_qty AS ppsu,
                o.observed_at AS observedAt, u.display_name AS userName
         FROM price_observations o
         JOIN sources s ON s.id = o.source_id
         LEFT JOIN users u ON u.id = o.created_by
         WHERE o.product_id = ? AND o.voided_at IS NULL
         ORDER BY o.observed_at DESC, o.rowid DESC LIMIT ?`,
      )
      .all(productId, limit) as unknown as (Omit<PriceEntry, 'requiresLoyalty'> & { requiresLoyalty: number })[];
    const ratings = this.db
      .prepare(
        `SELECT f.id, u.display_name AS userName, f.rating, f.note, f.recorded_at AS recordedAt,
                row_number() OVER (PARTITION BY f.user_id ORDER BY f.recorded_at DESC, f.rowid DESC) = 1 AS isCurrent
         FROM product_feedback f JOIN users u ON u.id = f.user_id
         WHERE f.product_id = ?
         ORDER BY f.recorded_at DESC, f.rowid DESC LIMIT ?`,
      )
      .all(productId, limit) as unknown as (Omit<RatingEntry, 'isCurrent'> & { isCurrent: number })[];
    return {
      ...view,
      history: history.map((entry) => ({ ...entry, requiresLoyalty: entry.requiresLoyalty === 1 })),
      ratings: ratings.map((entry) => ({ ...entry, isCurrent: entry.isCurrent === 1 })),
      friendPrices: view.product.group ? friendPrices(this.db, view.product.group.id) : [],
    };
  }

  /** A wrong price stops counting but stays in the database. Returns false when it does not exist. */
  voidPrice(id: string): boolean {
    this.db.prepare('UPDATE price_observations SET voided_at = ? WHERE id = ? AND voided_at IS NULL').run(new Date().toISOString(), id);
    return this.db.prepare('SELECT 1 FROM price_observations WHERE id = ?').get(id) !== undefined;
  }

  product(id: string, userId: string): ProductDetail | null {
    const row = this.db
      .prepare(
        `SELECT p.*, g.id AS group_id, g.name AS group_name, r.avg_rating, r.rating_count
         FROM products p
         LEFT JOIN product_group_members m ON m.product_id = p.id
         LEFT JOIN product_groups g ON g.id = m.group_id
         LEFT JOIN product_ratings r ON r.product_id = p.id
         WHERE p.id = ?`,
      )
      .get(id) as Record<string, string | number | null> | undefined;
    if (!row) return null;
    const names = (sql: string) => (this.db.prepare(sql).all(id) as { v: string }[]).map((entry) => entry.v);
    const feedback = this.db
      .prepare('SELECT rating, note FROM product_feedback WHERE product_id = ? AND user_id = ? ORDER BY recorded_at DESC, rowid DESC')
      .get(id, userId) as { rating: number; note: string | null } | undefined;
    return {
      id,
      name: row['name'] as string,
      brand: row['brand'] as string | null,
      imageUrl: row['image_url'] as string | null,
      baseUnit: row['base_unit'] as BaseUnit,
      packageQty: row['package_qty'] as number,
      packCount: row['pack_count'] as number,
      soldByWeight: row['sold_by_weight'] === 1,
      tags: names('SELECT t.name AS v FROM product_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.product_id = ? ORDER BY pt.rowid'),
      barcodes: names("SELECT value AS v FROM product_identifiers WHERE product_id = ? AND type = 'BARCODE' ORDER BY value"),
      group: row['group_id'] ? { id: row['group_id'] as string, name: row['group_name'] as string } : null,
      avgRating: row['avg_rating'] as number | null,
      ratingCount: (row['rating_count'] as number | null) ?? 0,
      myFeedback: feedback ? { rating: feedback.rating, note: feedback.note } : null,
      duplicates: this.disputes().flatMap(({ barcode, ownerId, ownerName, otherId, otherName }) =>
        id === ownerId ? { barcode, other: { id: otherId, name: otherName } }
        : id === otherId ? { barcode, other: { id: ownerId, name: ownerName } }
        : []),
    };
  }

  groupPrices(groupId: string): GroupPrice[] {
    const rows = this.db
      .prepare(
        `SELECT gp.product_id AS productId, p.name AS productName, gp.source_id AS storeId, s.name AS storeName,
                gp.currency, gp.price, gp.ppsu, p.base_unit AS baseUnit, gp.needs_loyalty AS needsLoyalty,
                gp.observed_at AS observedAt, gp.avg_rating AS avgRating, coalesce(r.rating_count, 0) AS ratingCount,
                p.image_url AS imageUrl, p.package_qty AS packageQty, p.pack_count AS packCount
         FROM group_prices gp
         JOIN products p ON p.id = gp.product_id
         JOIN sources s ON s.id = gp.source_id
         LEFT JOIN product_ratings r ON r.product_id = gp.product_id
         WHERE gp.group_id = ?
         ORDER BY gp.currency, gp.rank_in_group`,
      )
      .all(groupId) as unknown as (Omit<GroupPrice, 'needsLoyalty'> & { needsLoyalty: number })[];
    return rows.map((row) => ({ ...row, needsLoyalty: row.needsLoyalty === 1 }));
  }

  view(productId: string, userId: string): ProductView | null {
    const product = this.product(productId, userId);
    return product && { product, groupPrices: product.group ? this.groupPrices(product.group.id) : [] };
  }

  /** Creates or changes a group. The ones registered here stay even without products. */
  saveGroup(id: string, group: GroupFields): GroupView {
    this.inTransaction(() => {
      if (this.db.prepare('SELECT 1 FROM product_groups WHERE fold(name) = ? AND id <> ?').get(fold(group.name), id)) {
        throw new CatalogError('GROUP_EXISTS');
      }
      this.db
        .prepare(
          `INSERT INTO product_groups (id, name, description, image_url, is_registered, created_at) VALUES (?, ?, ?, ?, 1, ?)
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description,
             image_url = excluded.image_url, is_registered = 1`,
        )
        .run(id, group.name.trim(), group.description?.trim() || null, this.photos.attach(id, group.imageUrl), new Date().toISOString());
    });
    return this.group(id)!;
  }

  /** Only without products, because a product is always compared inside a group. */
  deleteGroup(id: string): void {
    this.inTransaction(() => {
      if (this.db.prepare('SELECT 1 FROM product_group_members WHERE group_id = ?').get(id)) throw new CatalogError('GROUP_IN_USE');
      this.photos.remove(id);
      this.db.prepare('DELETE FROM list_items WHERE group_id = ?').run(id);
      this.db.prepare('DELETE FROM product_groups WHERE id = ?').run(id);
    });
  }

  /** Barcodes that a person still has to decide about, newest first. */
  conflicts(): BarcodeConflict[] {
    const open = this.disputes();
    const ids = [...new Set(open.flatMap((entry) => [entry.ownerId, entry.otherId]))];
    const products = new Map(this.summariesOf(ids).map((product) => [product.id, product]));
    return open.map(({ id, barcode, createdAt, ownerId, otherId }) => ({
      id, barcode, createdAt, owner: products.get(ownerId)!, other: products.get(otherId)!,
    }));
  }

  /** Leaves the barcode only with the chosen product. */
  resolveConflict(id: string, productId: string): void {
    this.inTransaction(() => {
      const found = this.disputes().find((entry) => entry.id === id);
      if (!found) throw new CatalogError('NOT_FOUND');
      if (![found.ownerId, found.otherId].includes(productId)) throw new CatalogError('INVALID');
      this.db.prepare("UPDATE product_identifiers SET product_id = ? WHERE type = 'BARCODE' AND value = ?").run(productId, found.barcode);
      this.db.prepare('UPDATE data_conflicts SET resolved_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    });
  }

  /** What no longer exists, or was solved by editing the products, is left out. */
  private disputes() {
    return this.db
      .prepare(
        `SELECT c.id, i.value AS barcode, c.created_at AS createdAt,
                owner.id AS ownerId, owner.name AS ownerName, other.id AS otherId, other.name AS otherName
         FROM data_conflicts c
         JOIN product_identifiers i ON i.type = 'BARCODE' AND i.value = c.details ->> 'barcode'
         JOIN products owner ON owner.id = i.product_id AND owner.archived_at IS NULL
         JOIN products other ON other.id = c.details ->> 'productId' AND other.archived_at IS NULL
         WHERE c.kind = 'BARCODE_IN_USE' AND c.resolved_at IS NULL AND other.id <> owner.id
         ORDER BY c.created_at DESC, c.rowid DESC`,
      )
      .all() as { id: string; barcode: string; createdAt: string; ownerId: string; ownerName: string; otherId: string; otherName: string }[];
  }

  private inTransaction(action: () => void): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      action();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Saves everything in the request, or nothing. */
  save(request: SaveRequest, userId: string): ProductView {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = new Date().toISOString();
      const isNew = this.db
        .prepare('INSERT INTO processed_ops (op_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING')
        .run(request.opId, now).changes;
      if (isNew) this.apply(request, userId, now);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      if (error instanceof CatalogError && error.code === 'BARCODE_IN_USE') {
        // The product may still be saved without the barcode, and then the report shows both.
        for (const barcode of request.product!.barcodes) this.reportClaim(request.productId, barcode, new Date().toISOString());
      }
      throw error;
    }
    const view = this.view(request.productId, userId);
    if (!view) throw new CatalogError('INVALID', 'Unknown product');
    return view;
  }

  private apply(request: SaveRequest, userId: string, now: string): void {
    const { productId } = request;
    // A phone may send this later, but its clock must not place prices in the future.
    const sent = Date.parse(request.observedAt);
    if (Number.isNaN(sent)) throw new CatalogError('INVALID', 'Invalid date');
    const observedAt = sent > Date.now() + MAX_CLOCK_SKEW_MS ? now : new Date(sent).toISOString();

    if (request.product) this.applyProduct(productId, request.product, request.groupName!, now);
    else if (!this.db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId)) {
      throw new CatalogError('INVALID', 'Unknown product');
    }
    if (request.price) this.addPrice(request, userId, observedAt);
    if (request.feedback) {
      const rating = Math.round(request.feedback.rating * 100) / 100;
      if (Math.abs(rating - request.feedback.rating) > 1e-9) throw new CatalogError('INVALID', 'Rating has more than two decimals');
      this.db
        .prepare('INSERT INTO product_feedback (id, product_id, user_id, rating, note, recorded_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), productId, userId, rating, request.feedback.note?.trim() || null, observedAt);
    }
  }

  private applyProduct(productId: string, product: SavedProduct, groupName: string, now: string): void {
    const previousGroup = this.db.prepare('SELECT group_id FROM product_group_members WHERE product_id = ?').get(productId) as
      | { group_id: string }
      | undefined;
    // The membership holds the unit, so it leaves before the product can change.
    this.db.prepare('DELETE FROM product_group_members WHERE product_id = ?').run(productId);

    this.writeProduct(productId, { ...product, imageUrl: this.photos.attach(productId, product.imageUrl) }, now);
    this.writeBarcodes(productId, product.barcodes);
    for (const barcode of product.claimedBarcodes ?? []) this.reportClaim(productId, barcode, now);
    this.writeTags(productId, product.tags);
    const groupId = this.joinGroup(productId, groupName, product.baseUnit, now);
    if (previousGroup && previousGroup.group_id !== groupId) this.dropGroupIfUnused(previousGroup.group_id);
  }

  private writeProduct(id: string, product: SavedProduct, now: string): void {
    const locked = this.db.prepare('SELECT locked_fields AS v FROM products WHERE id = ?').get(id) as { v: string } | undefined;
    const lockedFields = JSON.stringify([...new Set([...(locked ? (JSON.parse(locked.v) as string[]) : []), ...product.editedFields])]);
    this.db
      .prepare(
        `INSERT INTO products (id, name, brand, image_url, base_unit, package_qty, pack_count, sold_by_weight,
                               locked_fields, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name, brand = excluded.brand, image_url = excluded.image_url,
           base_unit = excluded.base_unit, package_qty = excluded.package_qty, pack_count = excluded.pack_count,
           sold_by_weight = excluded.sold_by_weight, locked_fields = excluded.locked_fields,
           updated_at = excluded.updated_at`,
      )
      .run(
        id, product.name.trim(), product.brand?.trim() || null, product.imageUrl, product.baseUnit, product.packageQty,
        product.packCount, product.soldByWeight ? 1 : 0, lockedFields, now, now,
      );
  }

  private writeBarcodes(productId: string, barcodes: string[]): void {
    this.db
      .prepare(
        `DELETE FROM product_identifiers
         WHERE product_id = ? AND type = 'BARCODE' AND value NOT IN (SELECT value FROM json_each(?))`,
      )
      .run(productId, JSON.stringify(barcodes));
    for (const barcode of barcodes) this.addBarcode(productId, barcode);
  }

  private addBarcode(productId: string, barcode: string): void {
    const owner = this.db
      .prepare("SELECT product_id FROM product_identifiers WHERE type = 'BARCODE' AND value = ?")
      .get(barcode) as { product_id: string } | undefined;
    if (owner?.product_id === productId) return;
    if (owner) throw new CatalogError('BARCODE_IN_USE');
    this.db
      .prepare("INSERT INTO product_identifiers (id, product_id, type, value) VALUES (?, ?, 'BARCODE', ?)")
      .run(randomUUID(), productId, barcode);
  }

  private writeTags(productId: string, tags: string[]): void {
    this.db.prepare('DELETE FROM product_tags WHERE product_id = ?').run(productId);
    for (const name of new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))) {
      this.db.prepare('INSERT INTO tags (id, name) VALUES (?, ?) ON CONFLICT DO NOTHING').run(randomUUID(), name);
      this.db
        .prepare('INSERT INTO product_tags (product_id, tag_id) SELECT ?, id FROM tags WHERE name = ? ON CONFLICT DO NOTHING')
        .run(productId, name);
    }
  }

  private joinGroup(productId: string, name: string, unit: BaseUnit, now: string): string {
    const existing = this.db
      .prepare(
        `SELECT g.id, g.base_unit AS unit, (SELECT count(*) FROM product_group_members m WHERE m.group_id = g.id) AS members
         FROM product_groups g WHERE fold(g.name) = ?`,
      )
      .get(fold(name)) as { id: string; unit: BaseUnit | null; members: number } | undefined;
    const id = existing?.id ?? this.createGroup(name, now, unit);
    if (existing && existing.unit !== unit) {
      if (existing.members > 0) throw new CatalogError('UNIT_MISMATCH');
      this.db.prepare('UPDATE product_groups SET base_unit = ? WHERE id = ?').run(unit, id);
    }
    this.db
      .prepare('INSERT INTO product_group_members (product_id, group_id, base_unit) VALUES (?, ?, ?)')
      .run(productId, id, unit);
    return id;
  }

  /** Without a unit until its first product. */
  createGroup(name: string, now: string, unit: BaseUnit | null = null): string {
    const id = randomUUID();
    this.db.prepare('INSERT INTO product_groups (id, name, base_unit, created_at) VALUES (?, ?, ?, ?)').run(id, name.trim(), unit, now);
    return id;
  }

  private dropGroupIfUnused(groupId: string): void {
    this.db
      .prepare(
        `DELETE FROM product_groups WHERE id = ?1 AND is_registered = 0
           AND NOT EXISTS (SELECT 1 FROM product_group_members WHERE group_id = ?1)
           AND NOT EXISTS (SELECT 1 FROM list_items WHERE group_id = ?1)`,
      )
      .run(groupId);
  }

  private addPrice(request: SaveRequest, userId: string, observedAt: string): void {
    const price = request.price!;
    const store = this.priceStore(price);
    if (!store) throw new CatalogError('INVALID', 'Unknown store');
    if (price.promo !== undefined && price.promo > price.regular) throw new CatalogError('INVALID', 'Promotion above regular price');
    const hasPromo = price.promo !== undefined;
    const { quantity } = this.db
      .prepare('SELECT package_qty * pack_count AS quantity FROM products WHERE id = ?')
      .get(request.productId) as { quantity: number };
    this.db
      .prepare(
        `INSERT INTO price_observations (id, product_id, source_id, created_by, currency, price_regular, price_promo,
           promo_label, promo_ends_at, requires_loyalty, deposit, base_qty, capture_method, observed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL', ?)`,
      )
      .run(
        randomUUID(), request.productId, store.id, userId, store.currency, price.regular, price.promo ?? null,
        price.promoLabel?.trim() || null, hasPromo ? (price.promoEndsAt ?? null) : null, hasPromo && price.requiresLoyalty ? 1 : 0,
        price.deposit, quantity, observedAt,
      );
  }

  /** A name that is already in use, even written differently, is the same store. */
  private priceStore({ storeId, newStore }: NonNullable<SaveRequest['price']>): { id: string; currency: string } | undefined {
    const find = (where: string, value: string) =>
      this.db.prepare(`SELECT id, currency FROM sources WHERE is_store = 1 AND ${where}`).get(value) as
        | { id: string; currency: string }
        | undefined;
    if (storeId) return find('id = ?', storeId);
    if (!newStore) return undefined;
    const existing = find('fold(name) = ?', fold(newStore));
    if (existing) {
      this.db.prepare('UPDATE sources SET is_active = 1 WHERE id = ?').run(existing.id);
      return existing;
    }
    const store = { id: randomUUID(), currency: NEW_STORE_CURRENCY };
    this.db
      .prepare('INSERT INTO sources (id, slug, name, is_store, currency) VALUES (?, ?, ?, 1, ?)')
      .run(store.id, `store-${store.id}`, newStore.trim(), store.currency);
    return store;
  }

  /** Notes that this product also wants a barcode of another one. The same claim is noted once. */
  private reportClaim(productId: string, barcode: string, now: string): void {
    const owner = this.db
      .prepare("SELECT product_id AS id FROM product_identifiers WHERE type = 'BARCODE' AND value = ?")
      .get(barcode) as { id: string } | undefined;
    if (!owner || owner.id === productId) return;
    const details = JSON.stringify({ barcode, productId });
    this.db
      .prepare(
        `INSERT INTO data_conflicts (id, kind, details, created_at) SELECT ?1, 'BARCODE_IN_USE', ?2, ?3
         WHERE NOT EXISTS (SELECT 1 FROM data_conflicts WHERE details = ?2 AND resolved_at IS NULL)`,
      )
      .run(randomUUID(), details, now);
  }
}

import { randomUUID } from 'node:crypto';
import { fold } from '../shared/text.ts';
import type { FriendList, FriendReceipt } from '../shared/types.ts';
import { CatalogError } from './catalog.ts';
import type { Db } from './db.ts';
import { normalizeCode, signerOf, type Identity } from './identity.ts';
import { FRIEND } from './lookup.ts';
import type { Photo } from './photos.ts';
import { readShare, writeShare, type SharedData, type SharedPrice, type SharedProduct } from './share-file.ts';

interface Row {
  id: string;
  name: string;
  code: string;
  isVerified: number;
  showPrices: number;
  receivedAt: string | null;
  products: number;
}

/**
 * Sends the products and prices to friends who have their own PriceDeck, and receives theirs.
 * Only files made for one person are exchanged: nobody connects to anyone.
 */
export class FriendService {
  private readonly db: Db;
  private readonly identity: Identity;

  constructor(db: Db, identity: Identity) {
    this.db = db;
    this.identity = identity;
  }

  list(): FriendList {
    return {
      code: this.identity.code,
      friends: this.rows().map(({ code, isVerified, showPrices, ...friend }) => ({
        ...friend,
        isVerified: isVerified === 1,
        showPrices: showPrices === 1,
        safetyNumber: this.identity.safetyNumber(code),
      })),
    };
  }

  add(id: string, name: string, text: string): void {
    const code = normalizeCode(text);
    if (!code) throw new CatalogError('BAD_CODE');
    if (code === this.identity.code) throw new CatalogError('OWN_CODE');
    const known = this.rows();
    // Sent again after an answer that was lost.
    if (known.some((friend) => friend.id === id && friend.code === code)) return;
    if (known.some((friend) => friend.id === id || fold(friend.name) === fold(name) || signerOf(friend.code) === signerOf(code))) {
      throw new CatalogError('FRIEND_EXISTS');
    }
    this.db.prepare('INSERT INTO contacts (id, name, code, created_at) VALUES (?, ?, ?, ?)').run(id, name.trim(), code, new Date().toISOString());
  }

  change(id: string, { isVerified, showPrices }: { isVerified?: boolean; showPrices?: boolean }): void {
    this.find(id);
    if (isVerified !== undefined) this.db.prepare('UPDATE contacts SET is_verified = ? WHERE id = ?').run(isVerified ? 1 : 0, id);
    if (showPrices !== undefined) this.db.prepare('UPDATE contacts SET show_prices = ? WHERE id = ?').run(showPrices ? 1 : 0, id);
  }

  /** What they sent goes away too. What was saved here from it stays. */
  remove(id: string): void {
    this.find(id);
    this.inTransaction(() => {
      this.db.prepare('DELETE FROM sources WHERE slug = ?').run(slugOf(id));
      this.db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
    });
  }

  /** A file that only this friend can open. */
  exportFor(id: string): Buffer {
    const friend = this.find(id);
    if (!friend.isVerified) throw new CatalogError('NOT_VERIFIED');
    return this.identity.seal(writeShare(this.collect()), friend.code);
  }

  /** Replaces what this friend had sent before. */
  receive(file: Buffer): FriendReceipt {
    const opened = this.identity.open(file);
    if (!opened) throw new CatalogError('BAD_FILE');
    const friend = this.rows().find((entry) => signerOf(entry.code) === opened.signer);
    if (!friend) throw new CatalogError('UNKNOWN_SENDER');
    if (!friend.isVerified) throw new CatalogError('NOT_VERIFIED');
    const data = readShare(opened.message);
    if (!data) throw new CatalogError('BAD_FILE');
    if (friend.receivedAt && data.createdAt < friend.receivedAt) throw new CatalogError('OLD_FILE');
    this.inTransaction(() => this.replace(friend, data));
    return {
      friendId: friend.id,
      friendName: friend.name,
      products: data.products.length,
      prices: data.products.reduce((sum, product) => sum + product.prices.length, 0),
    };
  }

  private collect(): SharedData {
    const createdAt = new Date().toISOString();
    const products = this.db
      .prepare(
        `SELECT p.id, p.name, p.brand, p.base_unit AS baseUnit, p.package_qty AS packageQty, p.pack_count AS packCount, g.name AS groupName,
                (SELECT json_group_array(t.name) FROM product_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.product_id = p.id) AS tags,
                (SELECT json_group_array(value) FROM product_identifiers WHERE product_id = p.id AND type = 'BARCODE') AS barcodes
         FROM products p
         LEFT JOIN product_group_members m ON m.product_id = p.id
         LEFT JOIN product_groups g ON g.id = m.group_id
         WHERE p.archived_at IS NULL ORDER BY p.updated_at DESC`,
      )
      .all() as unknown as (Omit<SharedProduct, 'tags' | 'barcodes' | 'prices' | 'photo'> & { tags: string; barcodes: string })[];
    // The latest price of each store, with the day but not the time, and without who saw it.
    const prices = this.db.prepare(
      `SELECT s.name AS storeName, o.currency, o.price_regular AS regular, o.price_promo AS promo, o.promo_ends_at AS promoEndsAt,
              o.requires_loyalty AS requiresLoyalty, o.base_qty AS baseQty, substr(o.observed_at, 1, 10) AS observedOn
       FROM current_prices c
       JOIN price_observations o ON o.id = c.observation_id
       JOIN sources s ON s.id = o.source_id AND s.is_active = 1
       WHERE c.product_id = ?`,
    );
    const photo = this.db.prepare('SELECT type, data FROM photos WHERE owner_id = ? AND is_saved = 1');
    return {
      createdAt,
      products: products.map((product) => {
        const image = photo.get(product.id) as { type: string; data: Uint8Array } | undefined;
        return {
          ...product,
          tags: JSON.parse(product.tags) as string[],
          barcodes: JSON.parse(product.barcodes) as string[],
          prices: (prices.all(product.id) as unknown as (Omit<SharedPrice, 'requiresLoyalty'> & { requiresLoyalty: number })[]).map((price) => ({
            ...price,
            requiresLoyalty: price.requiresLoyalty === 1,
          })),
          photo: image ? ({ type: image.type, data: Buffer.from(image.data) } satisfies Photo) : null,
        };
      }),
    };
  }

  private replace(friend: Row, { createdAt, products }: SharedData): void {
    this.db.prepare('DELETE FROM shared_products WHERE contact_id = ?').run(friend.id);
    const addProduct = this.db.prepare(
      `INSERT INTO shared_products (contact_id, remote_id, name, brand, base_unit, package_qty, pack_count, group_name, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const addBarcode = this.db.prepare('INSERT INTO shared_barcodes (contact_id, barcode, remote_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
    const addPrice = this.db.prepare(
      `INSERT INTO shared_prices (contact_id, remote_id, store_name, currency, price_regular, price_promo, promo_ends_at, requires_loyalty, base_qty, observed_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    );
    const addPhoto = this.db.prepare('INSERT INTO shared_photos (id, contact_id, remote_id, type, data) VALUES (?, ?, ?, ?, ?)');
    for (const product of products) {
      addProduct.run(
        friend.id, product.id, product.name, product.brand, product.baseUnit, product.packageQty, product.packCount, product.groupName,
        JSON.stringify(product.tags),
      );
      for (const barcode of product.barcodes) addBarcode.run(friend.id, barcode, product.id);
      for (const price of product.prices) {
        addPrice.run(
          friend.id, product.id, price.storeName, price.currency, price.regular, price.promo, price.promoEndsAt,
          price.requiresLoyalty ? 1 : 0, price.baseQty, price.observedOn,
        );
      }
      if (product.photo) addPhoto.run(randomUUID(), friend.id, product.id, product.photo.type, product.photo.data);
    }
    this.db.prepare('UPDATE contacts SET received_at = ? WHERE id = ?').run(createdAt, friend.id);
    // A friend becomes a source like the others, asked first because it needs no internet.
    this.db
      .prepare(
        `INSERT INTO sources (id, slug, name, is_store, connector, config, lookup_order)
         VALUES (?, ?, ?, 0, ?, json_object('contactId', ?), (SELECT coalesce(min(lookup_order), 0) - 10 FROM sources))
         ON CONFLICT (slug) DO NOTHING`,
      )
      .run(randomUUID(), slugOf(friend.id), friend.name, FRIEND, friend.id);
  }

  private rows(): Row[] {
    return this.db
      .prepare(
        `SELECT id, name, code, is_verified AS isVerified, show_prices AS showPrices, received_at AS receivedAt,
                (SELECT count(*) FROM shared_products WHERE contact_id = c.id) AS products
         FROM contacts c ORDER BY name`,
      )
      .all() as unknown as Row[];
  }

  private find(id: string): Row {
    const friend = this.rows().find((entry) => entry.id === id);
    if (!friend) throw new CatalogError('NOT_FOUND');
    return friend;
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
}

function slugOf(friendId: string): string {
  return `friend-${friendId}`;
}

import type { FriendPrice } from '../shared/types.ts';
import type { Db } from './db.ts';

/**
 * What friends paid for the products of this group: the ones with the same barcode, and the ones
 * they keep in a group with the same name. They are never mixed with the prices registered here.
 */
export function friendPrices(db: Db, groupId: string): FriendPrice[] {
  const rows = db
    .prepare(
      `WITH here AS (SELECT fold(name) AS name, base_unit FROM product_groups WHERE id = ?1),
       matching AS (
         SELECT b.contact_id, b.remote_id FROM shared_barcodes b
         JOIN product_identifiers i ON i.type = 'BARCODE' AND i.value = b.barcode
         JOIN product_group_members m ON m.product_id = i.product_id AND m.group_id = ?1
         UNION
         SELECT p.contact_id, p.remote_id FROM shared_products p JOIN here ON here.name = fold(p.group_name)
       ), priced AS (
         SELECT *, price_promo IS NOT NULL AND (promo_ends_at IS NULL OR promo_ends_at >= date('now')) AS promo_active
         FROM shared_prices
       )
       SELECT c.name AS friendName, p.name AS productName, x.store_name AS storeName, x.currency, p.base_unit AS baseUnit,
              CASE WHEN x.promo_active THEN x.price_promo ELSE x.price_regular END AS price,
              (CASE WHEN x.promo_active THEN x.price_promo ELSE x.price_regular END) / x.base_qty AS ppsu,
              CASE WHEN x.promo_active THEN x.requires_loyalty ELSE 0 END AS needsLoyalty,
              x.observed_on AS observedOn
       FROM matching
       JOIN contacts c ON c.id = matching.contact_id AND c.show_prices = 1
       JOIN shared_products p ON p.contact_id = matching.contact_id AND p.remote_id = matching.remote_id
       JOIN here ON here.base_unit = p.base_unit
       JOIN priced x ON x.contact_id = p.contact_id AND x.remote_id = p.remote_id
       ORDER BY x.currency, ppsu, x.observed_on DESC LIMIT 50`,
    )
    .all(groupId) as unknown as (Omit<FriendPrice, 'needsLoyalty'> & { needsLoyalty: number })[];
  return rows.map((row) => ({ ...row, needsLoyalty: row.needsLoyalty === 1 }));
}

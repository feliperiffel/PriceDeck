import type { BaseUnit } from '../../shared/quantity.ts';
import type { SourceProduct } from '../../shared/types.ts';
import type { Db } from '../db.ts';

/** Reads what a friend sent. It is already here, so nothing is asked over the internet. */
export function findInFriend(db: Db, contactId: string, barcode: string): SourceProduct | null {
  const row = db
    .prepare(
      `SELECT p.remote_id AS id, p.name, p.brand, p.base_unit AS baseUnit, p.package_qty AS packageQty, p.pack_count AS packCount,
              p.group_name AS groupName, p.tags, f.id AS photoId
       FROM shared_barcodes b
       JOIN shared_products p ON p.contact_id = b.contact_id AND p.remote_id = b.remote_id
       LEFT JOIN shared_photos f ON f.contact_id = p.contact_id AND f.remote_id = p.remote_id
       WHERE b.contact_id = ? AND b.barcode = ?`,
    )
    .get(contactId, barcode) as
    | { id: string; name: string; brand: string | null; baseUnit: BaseUnit; packageQty: number; packCount: number; groupName: string | null; tags: string; photoId: string | null }
    | undefined;
  if (!row) return null;
  return {
    externalId: row.id,
    barcodes: [barcode],
    name: row.name,
    brand: row.brand ?? undefined,
    quantity: { baseUnit: row.baseUnit, packageQty: row.packageQty, packCount: row.packCount },
    groupName: row.groupName ?? undefined,
    imageUrl: row.photoId ? `api/photos/${row.photoId}` : undefined,
    tags: JSON.parse(row.tags) as string[],
  };
}

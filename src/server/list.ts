import { randomUUID } from 'node:crypto';
import type { ListOp } from '../shared/list.ts';
import { fold } from '../shared/text.ts';
import type { ListItem, ListRequest } from '../shared/types.ts';
import type { CatalogService } from './catalog.ts';
import type { Db } from './db.ts';

/** Requests take different times to arrive, so a change may look slightly older than the item it is about. */
const TOLERANCE_MS = 60_000;

/** The shopping list, the same for everyone. Its items are groups. */
export class ListService {
  private readonly db: Db;
  private readonly catalog: CatalogService;

  constructor(db: Db, catalog: CatalogService) {
    this.db = db;
    this.catalog = catalog;
  }

  items(): ListItem[] {
    const rows = this.db
      .prepare(
        `SELECT i.group_id AS groupId, g.name, g.image_url AS imageUrl, i.checked_at IS NOT NULL AS checked, u.display_name AS checkedBy,
                (SELECT count(*) FROM product_group_members m WHERE m.group_id = g.id) AS productCount
         FROM list_items i
         JOIN product_groups g ON g.id = i.group_id
         LEFT JOIN users u ON u.id = i.checked_by
         WHERE i.removed_at IS NULL
         ORDER BY i.added_at, i.rowid`,
      )
      .all() as unknown as (Omit<ListItem, 'prices' | 'checked' | 'groupId'> & { groupId: string; checked: number })[];
    return rows.map((row) => ({ ...row, checked: row.checked === 1, prices: this.catalog.groupPrices(row.groupId) }));
  }

  /** Safe to send again: each change is applied once. */
  change({ opId, ageMs, op }: ListRequest, userId: string): ListItem[] {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = Date.now();
      const isNew = this.db
        .prepare('INSERT INTO processed_ops (op_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING')
        .run(opId, new Date(now).toISOString()).changes;
      if (isNew) this.apply(op, now - ageMs, userId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return this.items();
  }

  private apply(op: ListOp, time: number, userId: string): void {
    const at = new Date(time).toISOString();
    /** Something added again after this change was made is not touched by it. */
    const limit = new Date(time + TOLERANCE_MS).toISOString();
    if (op.type === 'clear') {
      for (const name of op.names) {
        this.db
          .prepare('UPDATE list_items SET removed_at = ?, version = version + 1 WHERE group_id = ? AND removed_at IS NULL AND checked_at <= ?')
          .run(at, this.findGroup(name) ?? '', limit);
      }
      return;
    }

    const groupId = this.findGroup(op.name) ?? (op.type === 'add' ? this.catalog.createGroup(op.name, at) : null);
    if (!groupId) return;
    const isOpen = this.db
      .prepare('SELECT 1 FROM list_items WHERE group_id = ? AND removed_at IS NULL AND checked_at IS NULL')
      .get(groupId) !== undefined;
    switch (op.type) {
      case 'add':
        if (isOpen) return;
        // What was bought before stays in the history.
        this.removeChecked(groupId, at);
        this.db.prepare('INSERT INTO list_items (id, group_id, added_by, added_at) VALUES (?, ?, ?, ?)').run(randomUUID(), groupId, userId, at);
        return;
      case 'check':
        this.db
          .prepare(
            `UPDATE list_items SET checked_at = ?, checked_by = ?, version = version + 1
             WHERE group_id = ? AND removed_at IS NULL AND checked_at IS NULL AND added_at <= ?`,
          )
          .run(at, userId, groupId, limit);
        return;
      case 'uncheck':
        if (isOpen) return this.removeChecked(groupId, at);
        this.db
          .prepare('UPDATE list_items SET checked_at = NULL, checked_by = NULL, version = version + 1 WHERE group_id = ? AND removed_at IS NULL')
          .run(groupId);
        return;
      case 'remove':
        this.db
          .prepare('UPDATE list_items SET removed_at = ?, version = version + 1 WHERE group_id = ? AND removed_at IS NULL AND added_at <= ?')
          .run(at, groupId, limit);
        this.forgetMistake(groupId);
    }
  }

  private findGroup(name: string): string | null {
    const row = this.db.prepare('SELECT id FROM product_groups WHERE fold(name) = ?').get(fold(name)) as { id: string } | undefined;
    return row?.id ?? null;
  }

  private removeChecked(groupId: string, at: string): void {
    this.db
      .prepare('UPDATE list_items SET removed_at = ?, version = version + 1 WHERE group_id = ? AND removed_at IS NULL AND checked_at IS NOT NULL')
      .run(at, groupId);
  }

  /** A name that was typed, never bought and has no products leaves nothing behind. */
  private forgetMistake(groupId: string): void {
    const isUsed = this.db
      .prepare(
        `SELECT 1 FROM product_group_members WHERE group_id = ?1
         UNION ALL SELECT 1 FROM product_groups WHERE id = ?1 AND is_registered = 1
         UNION ALL SELECT 1 FROM list_items WHERE group_id = ?1 AND (removed_at IS NULL OR checked_at IS NOT NULL)`,
      )
      .get(groupId);
    if (isUsed) return;
    this.db.prepare('DELETE FROM list_items WHERE group_id = ?').run(groupId);
    this.db.prepare('DELETE FROM product_groups WHERE id = ?').run(groupId);
  }
}

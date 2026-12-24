import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

/** A photo that no product uses is kept this long, because its product may still be on someone's screen. */
const UNUSED_PHOTO_HOURS = 24;

export class PhotoService {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /** Returns the address of the photo, relative to the app. */
  add(data: Buffer, userId: string): string {
    this.removeUnused();
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO photos (id, data, created_by, created_at) VALUES (?, ?, ?, ?)')
      .run(id, data, userId, new Date().toISOString());
    return address(id);
  }

  get(id: string): Buffer | null {
    const row = this.db.prepare('SELECT data FROM photos WHERE id = ?').get(id) as { data: Uint8Array } | undefined;
    return row ? Buffer.from(row.data) : null;
  }

  private removeUnused(): void {
    const limit = new Date(Date.now() - UNUSED_PHOTO_HOURS * 60 * 60 * 1000).toISOString();
    this.db
      .prepare(`DELETE FROM photos WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM products WHERE image_url = ? || photos.id)`)
      .run(limit, address(''));
  }
}

function address(id: string): string {
  return `api/photos/${id}`;
}

export function isJpeg(data: unknown): data is Buffer {
  return Buffer.isBuffer(data) && data.length > 3 && data.readUIntBE(0, 3) === 0xffd8ff;
}

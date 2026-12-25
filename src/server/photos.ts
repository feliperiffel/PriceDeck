import { randomUUID } from 'node:crypto';
import { VERSION } from '../shared/version.ts';
import type { Fetch } from './connectors/types.ts';
import type { Db } from './db.ts';

/** A photo that was not saved is kept this long, because its product may still be on someone's screen. */
const UNSAVED_PHOTO_HOURS = 24;
const ADDRESS = 'api/photos/';
const DOWNLOAD_TIMEOUT_MS = 15_000;
const DOWNLOAD_PAUSE_MS = 500;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

export interface Photo {
  type: string;
  data: Buffer;
}

export class PhotoService {
  private readonly db: Db;
  private readonly fetcher: Fetch | undefined;
  private copying: Promise<void> | null = null;
  private copyAgain = false;

  /** Without a fetcher, photos of the sources are never copied. */
  constructor(db: Db, fetcher?: Fetch) {
    this.db = db;
    this.fetcher = fetcher;
  }

  /** Keeps a new photo until its product or group is saved, in place of another one waiting. Returns its address, relative to the app. */
  add(ownerId: string, photo: Photo, userId: string): string {
    const limit = new Date(Date.now() - UNSAVED_PHOTO_HOURS * 60 * 60 * 1000).toISOString();
    this.db.prepare('DELETE FROM photos WHERE is_saved = 0 AND (owner_id = ? OR created_at < ?)').run(ownerId, limit);
    return this.insert(ownerId, photo, { saved: false, userId, sourceUrl: null });
  }

  get(id: string): Photo | null {
    const row = this.db
      .prepare('SELECT type, data FROM photos WHERE id = ?1 UNION ALL SELECT type, data FROM shared_photos WHERE id = ?1')
      .get(id) as { type: string; data: Uint8Array } | undefined;
    return row ? { type: row.type, data: Buffer.from(row.data) } : null;
  }

  /** Makes this the only photo of the product or group. Returns the address to save in it. Runs inside the save. */
  attach(ownerId: string, imageUrl: string | null): string | null {
    const saved = this.db.prepare('SELECT id, source_url FROM photos WHERE owner_id = ? AND is_saved = 1').get(ownerId) as
      | { id: string; source_url: string | null }
      | undefined;
    // A screen opened before the copy was made still has the address of the source.
    if (saved && imageUrl && (imageUrl === ADDRESS + saved.id || imageUrl === saved.source_url)) return ADDRESS + saved.id;
    const newId = imageUrl?.startsWith(ADDRESS) ? imageUrl.slice(ADDRESS.length) : null;
    const shared = newId && this.db.prepare('SELECT type, data FROM shared_photos WHERE id = ?').get(newId);
    if (shared) {
      // The one from a friend is replaced when they send again, so the product gets its own copy.
      this.db.prepare('DELETE FROM photos WHERE owner_id = ? AND is_saved = 1').run(ownerId);
      const { type, data } = shared as { type: string; data: Uint8Array };
      return this.insert(ownerId, { type, data: Buffer.from(data) }, { saved: true, userId: null, sourceUrl: ADDRESS + newId });
    }
    if (newId && !this.db.prepare('SELECT 1 FROM photos WHERE id = ? AND owner_id = ?').get(newId, ownerId)) {
      // Someone else changed the photo while this screen was open: theirs stays.
      return saved ? ADDRESS + saved.id : null;
    }
    this.db.prepare('DELETE FROM photos WHERE owner_id = ? AND is_saved = 1').run(ownerId);
    if (newId) this.db.prepare('UPDATE photos SET is_saved = 1 WHERE id = ?').run(newId);
    return imageUrl;
  }

  /** For a product or group that is being deleted. */
  remove(ownerId: string): void {
    this.db.prepare('DELETE FROM photos WHERE owner_id = ?').run(ownerId);
  }

  /** Copies the photos that are still only at the sources. What fails is tried again the next time. */
  copyFromSources(): Promise<void> {
    if (!this.fetcher) return Promise.resolve();
    this.copyAgain = true;
    this.copying ??= this.copyAll(this.fetcher).finally(() => {
      this.copying = null;
    });
    return this.copying;
  }

  private async copyAll(fetcher: Fetch): Promise<void> {
    const failed = new Set<string>();
    while (this.copyAgain) {
      this.copyAgain = false;
      const products = this.db
        .prepare("SELECT id, image_url AS url FROM products WHERE image_url LIKE 'https://%' AND archived_at IS NULL")
        .all() as { id: string; url: string }[];
      for (const { id, url } of products) {
        if (failed.has(url)) continue;
        const photo = await download(fetcher, url);
        if (photo) this.saveCopy(id, url, photo);
        else failed.add(url);
        await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_PAUSE_MS).unref());
      }
    }
  }

  private saveCopy(ownerId: string, url: string, photo: Photo): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      // The product may have changed, or been deleted, during the download.
      const unchanged = this.db.prepare('SELECT 1 FROM products WHERE id = ? AND image_url = ?').get(ownerId, url);
      if (unchanged) {
        this.db.prepare('DELETE FROM photos WHERE owner_id = ? AND is_saved = 1').run(ownerId);
        const address = this.insert(ownerId, photo, { saved: true, userId: null, sourceUrl: url });
        this.db.prepare('UPDATE products SET image_url = ? WHERE id = ?').run(address, ownerId);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private insert(ownerId: string, { type, data }: Photo, { saved, userId, sourceUrl }: { saved: boolean; userId: string | null; sourceUrl: string | null }): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO photos (id, owner_id, is_saved, type, data, source_url, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, ownerId, saved ? 1 : 0, type, data, sourceUrl, userId, new Date().toISOString());
    return ADDRESS + id;
  }
}

async function download(fetcher: Fetch, url: string): Promise<Photo | null> {
  try {
    const response = await fetcher(url, {
      headers: { 'User-Agent': `PriceDeck/${VERSION}`, Accept: 'image/jpeg, image/png, image/webp' },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok || !response.body) return null;
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > MAX_PHOTO_BYTES) return null;
      parts.push(part);
    }
    return readPhoto(Buffer.concat(parts));
  } catch {
    return null;
  }
}

/** Trusts the content, not what the sender says it is. Null when it is not a photo. */
export function readPhoto(data: unknown): Photo | null {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  if (data.readUIntBE(0, 3) === 0xffd8ff) return { type: 'image/jpeg', data };
  if (data.readUInt32BE(0) === 0x89504e47) return { type: 'image/png', data };
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', data };
  return null;
}

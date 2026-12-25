import { existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fold } from '../shared/text.ts';
import initial from './migrations/001-initial.sql';
import seed from './migrations/002-seed-sources.sql';
import stableLatest from './migrations/003-stable-latest.sql';
import photos from './migrations/004-photos.sql';
import onePhoto from './migrations/005-one-photo.sql';
import groups from './migrations/006-groups.sql';
import sharing from './migrations/007-sharing.sql';

/** Append only: a migration that was released must never change. */
const MIGRATIONS = [initial, seed, stableLatest, photos, onePhoto, groups, sharing];

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const isFile = path !== ':memory:';
  if (isFile) mkdirSync(dirname(path), { recursive: true });
  const existed = isFile && existsSync(path);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (isFile) db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    db.function('new_id', () => randomUUID());
    db.function('fold', { deterministic: true }, (text) => (typeof text === 'string' ? fold(text) : null));
    migrate(db, existed ? path : null);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: Db, backupBase: string | null): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`Database version ${current} is newer than this app (${MIGRATIONS.length}). Update PriceDeck.`);
  }
  if (current === MIGRATIONS.length) return;
  if (backupBase && current > 0) {
    const copy = `${backupBase}.v${current}.bak`;
    if (!existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
  }
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

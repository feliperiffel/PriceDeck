import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Db } from './db.ts';

export interface User {
  id: string;
  displayName: string;
  fromHomeAssistant: boolean;
}

/** Home Assistant sends the signed-in user in these headers on every ingress request. */
export function currentUser(db: Db, headers: IncomingHttpHeaders): User {
  const header = (name: string) => {
    const value = headers[name];
    return typeof value === 'string' && value ? decodeHeader(value) : undefined;
  };
  const haId = header('x-remote-user-id');
  const name = header('x-remote-user-display-name') ?? header('x-remote-user-name') ?? 'Local user';
  const row = db
    .prepare(
      `INSERT INTO users (id, ha_user_id, display_name, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (ha_user_id) DO UPDATE SET display_name = excluded.display_name
       RETURNING id, display_name`,
    )
    .get(randomUUID(), haId ?? 'local', name, new Date().toISOString()) as { id: string; display_name: string };
  return { id: row.id, displayName: row.display_name, fromHomeAssistant: haId !== undefined };
}

/** Node reads headers as latin1, but names such as "João" arrive as UTF-8 bytes. */
function decodeHeader(value: string): string {
  const decoded = Buffer.from(value, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? value : decoded;
}

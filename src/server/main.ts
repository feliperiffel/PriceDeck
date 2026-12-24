import { join } from 'node:path';
import { buildApp } from './app.ts';
import { openFacts } from './connectors/open-facts.ts';
import { upcItemDb } from './connectors/upcitemdb.ts';
import { openDb } from './db.ts';
import { LookupService } from './lookup.ts';
import { VERSION } from '../shared/version.ts';

const dev = process.env['PRICEDECK_DEV'] === '1';
const dataDir = process.env['PRICEDECK_DATA'] ?? '/data';
const port = Number(process.env['PRICEDECK_PORT'] ?? 8099);

const db = openDb(join(dataDir, 'pricedeck.db'));
const lookup = new LookupService(db, [openFacts(fetch), upcItemDb(fetch)]);
const app = buildApp({
  db,
  lookup,
  webRoot: join(import.meta.dirname, 'web'),
  allowAnyClient: dev,
  logger: true,
});

let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    await app.close();
    db.close();
    process.exit(0);
  });
}

await app.listen({ port, host: dev ? '127.0.0.1' : '0.0.0.0' });
app.log.info(`PriceDeck ${VERSION} ready`);

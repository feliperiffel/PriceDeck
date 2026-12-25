import { join } from 'node:path';
import { buildApp } from './app.ts';
import { openFacts } from './connectors/open-facts.ts';
import { upcItemDb } from './connectors/upcitemdb.ts';
import { openDb, type Db } from './db.ts';
import { Identity } from './identity.ts';
import { LookupService } from './lookup.ts';
import { VERSION } from '../shared/version.ts';

const dev = process.env['PRICEDECK_DEV'] === '1';
const dataDir = process.env['PRICEDECK_DATA'] ?? '/data';
const port = Number(process.env['PRICEDECK_PORT'] ?? 8099);

const newLookup = (from: Db) => new LookupService(from, [openFacts(fetch), upcItemDb(fetch)], fetch);
const db = openDb(join(dataDir, 'pricedeck.db'));
const testDb = openTestDb();
const app = buildApp({
  db,
  lookup: newLookup(db),
  identity: loadIdentity('sharing-key.json'),
  test: testDb && { db: testDb, lookup: newLookup(testDb), identity: loadIdentity('sharing-key-test.json') },
  fetcher: fetch,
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
    testDb?.close();
    process.exit(0);
  });
}

await app.listen({ port, host: dev ? '127.0.0.1' : '0.0.0.0' });
app.log.info(`PriceDeck ${VERSION} ready`);

/** A problem with the keys must stop only the sharing. */
function loadIdentity(name: string): Identity | undefined {
  try {
    return Identity.load(join(dataDir, name));
  } catch (error) {
    console.error('The sharing keys did not open', error);
    return undefined;
  }
}

/** A problem in the test database must not stop the real one. */
function openTestDb(): Db | undefined {
  try {
    return openDb(join(dataDir, 'pricedeck-test.db'));
  } catch (error) {
    console.error('The test database did not open', error);
    return undefined;
  }
}

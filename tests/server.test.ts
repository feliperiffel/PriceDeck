import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { openFacts } from '../src/server/connectors/open-facts.ts';
import type { Fetch } from '../src/server/connectors/types.ts';
import { upcItemDb } from '../src/server/connectors/upcitemdb.ts';
import { openDb } from '../src/server/db.ts';
import { LookupService } from '../src/server/lookup.ts';

const COKE = '5449000000996';
const offFound = (product: object) => ({ status: 1, product });
const upcFound = (item: object) => ({ items: [item] });

function setup(answers: { off?: unknown; upc?: unknown }) {
  const calls: string[] = [];
  const fetcher = (async (input: string) => {
    const source = input.includes('openfoodfacts') ? 'off' : 'upc';
    calls.push(source);
    const answer = answers[source];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'number') return new Response('x', { status: answer });
    return Response.json(answer ?? (source === 'off' ? { status: 0 } : { items: [] }));
  }) as unknown as Fetch;
  const db = openDb(':memory:');
  const lookup = new LookupService(db, [openFacts(fetcher), upcItemDb(fetcher)]);
  return { db, lookup, calls, app: buildApp({ db, lookup, allowAnyClient: true }) };
}

describe('lookup', () => {
  it('stops at the first source with name and quantity, then uses the cache', async () => {
    const { lookup, calls } = setup({ off: offFound({ product_name: 'Coca-Cola', quantity: '330 ml' }) });
    const first = await lookup.lookup(COKE);
    expect(first).toMatchObject({ complete: true, suggestion: null, product: { sources: ['open-facts'] } });
    expect((await lookup.lookup(COKE)).steps[0]?.cached).toBe(true);
    expect(calls).toEqual(['off']);
  });

  it('keeps data from a doubtful source apart as a suggestion', async () => {
    const { lookup } = setup({ upc: upcFound({ title: 'Coke', size: '330 ml' }) });
    expect(await lookup.lookup(COKE)).toMatchObject({ product: null, complete: false, suggestion: { name: 'Coke' } });
  });

  it('never mixes doubtful data into trusted data', async () => {
    const { lookup } = setup({ off: offFound({ product_name: 'Coca-Cola' }), upc: upcFound({ title: 'DVD', size: '1 kg' }) });
    const result = await lookup.lookup(COKE);
    expect(result).toMatchObject({ complete: false, product: { name: 'Coca-Cola' }, suggestion: { name: 'DVD', quantity: { packageQty: 1000 } } });
    expect(result.product?.quantity).toBeUndefined();
  });

  it.each([
    [429, 'RATE_LIMITED'],
    [403, 'BLOCKED'],
    [500, 'UNAVAILABLE'],
    [new Error('offline'), 'UNAVAILABLE'],
    [{ surprise: true }, 'PARSE_FAILED'],
  ])('goes on to the next source when one fails (%s)', async (off, status) => {
    const { lookup, calls } = setup({ off, upc: upcFound({ title: 'Coke' }) });
    const result = await lookup.lookup(COKE);
    expect(result.steps.map((step) => step.status)).toEqual([status, 'FOUND']);
    expect(calls).toEqual(['off', 'upc']);
  });

  it('follows the order stored in the database', async () => {
    const { db, lookup, calls } = setup({});
    db.exec("UPDATE sources SET lookup_order = 1 WHERE slug = 'upcitemdb'");
    await lookup.lookup(COKE);
    expect(calls).toEqual(['upc', 'off']);
  });

  it('skips inactive sources', async () => {
    const { db, lookup, calls } = setup({});
    db.exec("UPDATE sources SET is_active = 0 WHERE slug = 'open-facts'");
    await lookup.lookup(COKE);
    expect(calls).toEqual(['upc']);
  });
});

describe('api', () => {
  it('identifies the Home Assistant user, including accents', async () => {
    const { app } = setup({});
    const headers = {
      'x-remote-user-id': 'abc',
      'x-remote-user-display-name': Buffer.from('João').toString('latin1'),
    };
    const first = (await app.inject({ url: '/api/me', headers })).json();
    expect(first).toMatchObject({ displayName: 'João', fromHomeAssistant: true });
    expect((await app.inject({ url: '/api/me', headers })).json().id).toBe(first.id);
  });

  it('rejects clients that do not come through ingress', async () => {
    const { db, lookup } = setup({});
    const app = buildApp({ db, lookup, allowAnyClient: false });
    expect((await app.inject('/api/me')).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/me', remoteAddress: '172.30.32.2' })).statusCode).toBe(200);
  });

  it('never lets a phone keep an old page, only the named assets', async () => {
    const webRoot = mkdtempSync(join(tmpdir(), 'pricedeck-web-'));
    try {
      mkdirSync(join(webRoot, 'assets'));
      writeFileSync(join(webRoot, 'index.html'), '<p>page</p>');
      writeFileSync(join(webRoot, 'assets', 'index-abc.js'), '1');
      const { db, lookup } = setup({});
      const app = buildApp({ db, lookup, webRoot, allowAnyClient: true });
      const cache = async (url: string) => (await app.inject(url)).headers['cache-control'];
      expect(await cache('/')).toBe('no-store');
      expect(await cache('/api/me')).toBe('no-store');
      expect(await cache('/assets/index-abc.js')).toContain('immutable');
      expect(await cache('/assets/missing.js')).toBe('no-store');
      await app.close();
    } finally {
      rmSync(webRoot, { recursive: true, force: true });
    }
  });

  it('records, lists and clears diagnostics', async () => {
    const { app } = setup({ off: offFound({ product_name: 'Coca-Cola', quantity: '330 ml' }) });
    const post = (barcode: string) =>
      app.inject({ method: 'POST', url: '/api/diagnostics', payload: { barcode, method: 'typed' } });
    expect((await post('123')).statusCode).toBe(400);
    expect((await post(COKE)).statusCode).toBe(200);
    await post(COKE);
    expect((await app.inject('/api/diagnostics')).json()).toMatchObject([{ barcode: COKE, complete: true }]);
    await app.inject({ method: 'DELETE', url: '/api/diagnostics' });
    expect((await app.inject('/api/diagnostics')).json()).toEqual([]);
  });
});

describe('database', () => {
  it('keeps data when reopened and refuses a newer version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pricedeck-'));
    const path = join(dir, 'test.db');
    try {
      const db = openDb(path);
      db.exec("UPDATE sources SET lookup_order = 5 WHERE slug = 'upcitemdb'");
      db.close();
      const again = openDb(path);
      expect(again.prepare("SELECT lookup_order AS o FROM sources WHERE slug = 'upcitemdb'").get()).toMatchObject({ o: 5 });
      again.exec('PRAGMA user_version = 999');
      again.close();
      expect(() => openDb(path)).toThrow(/newer/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses prices from a source that is not a store', () => {
    const { db } = setup({});
    db.exec("INSERT INTO products (id, name, base_unit, package_qty, created_at, updated_at) VALUES ('p', 'Juice', 'ml', 1000, '', '')");
    const insert = (slug: string) =>
      db.prepare(
        `INSERT INTO price_observations (id, product_id, source_id, currency, price_regular, base_qty, capture_method, observed_at)
         SELECT new_id(), 'p', id, 'EUR', 115, 1000, 'MANUAL', '2026-12-23' FROM sources WHERE slug = ?`,
      ).run(slug);
    expect(() => insert('open-facts')).toThrow(/not a store/);
    expect(insert('lidl-ie').changes).toBe(1);
  });
});

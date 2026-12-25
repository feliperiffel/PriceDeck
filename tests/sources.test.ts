import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { isAllowedAddress } from '../src/server/connectors/json-api.ts';
import type { Fetch } from '../src/server/connectors/types.ts';
import { openDb } from '../src/server/db.ts';
import { LookupService } from '../src/server/lookup.ts';
import { guessFields, listValues } from '../src/shared/sources.ts';
import type { SourceList } from '../src/shared/types.ts';

const COKE = '5449000000996';
const ANSWER = { products: [{ title: 'Coke', brand: 'Coca-Cola', size: '330', unit: 'ml', images: ['https://img.example.com/a.jpg'], category: 'Drinks > Colas' }] };
const FIELDS = { name: 'products.0.title', brand: 'products.0.brand', quantity: 'products.0.size', unit: 'products.0.unit', image: 'products.0.images', tags: 'products.0.category' };

function setup(answer: () => Response = () => Response.json(ANSWER), address = '93.184.216.34') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer();
  }) as unknown as Fetch;
  const resolve = async () => [address];
  const db = openDb(':memory:');
  const app = buildApp({ db, lookup: new LookupService(db, [], fetcher, resolve), fetcher, resolve, allowAnyClient: true });
  const config = { url: 'https://api.example.com/p/{barcode}?k={key}', headerName: '', headerValue: '', fields: FIELDS, secondsBetween: 0 };
  const send = (method: 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url: `/api/sources/${url}`, payload });
  const save = (id: string, over: object = {}, key?: string) =>
    send('PUT', id, { name: 'Example', needsConfirmation: false, config: { ...config, ...over }, ...(key !== undefined && { key }) });
  const list = async () => (await app.inject('/api/sources')).json() as SourceList;
  return { app, db, calls, config, send, save, list };
}

describe('addresses', () => {
  it.each(['https://api.example.com/{barcode}', 'https://api.example.co.uk/?c={gtin14}&k={key}'])('accepts %s', (url) => expect(isAllowedAddress(url)).toBe(true));
  it.each([
    'http://api.example.com/{barcode}', 'https://api.example.com/', 'https://192.168.1.10/{barcode}', 'https://[::1]/{barcode}', 'https://2130706433/{barcode}',
    'https://homeassistant.local/{barcode}', 'https://supervisor/{barcode}', 'https://api.example.com:8123/{barcode}', 'https://{barcode}.example.com/', 'https://a:b@example.com/{barcode}', 'nothing {barcode}',
  ])('refuses %s', (url) => expect(isAllowedAddress(url)).toBe(false));
});

describe('sources added by a person', () => {
  it('fills in a product from the chosen fields', async () => {
    const { app, calls, save } = setup();
    expect((await save(randomUUID(), {}, 'a b&c')).statusCode).toBe(400);
    expect((await save(randomUUID(), {}, 'a&c')).statusCode).toBe(200);
    const { lookup } = (await app.inject(`/api/scan/${COKE}`)).json();
    expect(lookup.product).toMatchObject({ name: 'Coke', brand: 'Coca-Cola', quantity: { baseUnit: 'ml', packageQty: 330 }, imageUrl: 'https://img.example.com/a.jpg', tags: ['drinks', 'colas'] });
    expect(calls[0]!.url).toBe(`https://api.example.com/p/${COKE}?k=a%26c`);
  });

  it('never shows the key, and never sends it to another site', async () => {
    const { app, calls, config, save, send, list } = setup();
    const id = randomUUID();
    await save(id, { headerName: 'Authorization', headerValue: 'Bearer {key}' }, 'secret');
    expect(JSON.stringify([await list(), (await app.inject('/api/data/sources')).json(), (await app.inject('/api/data/sources/csv')).body])).not.toContain('secret');
    expect((await list()).lookups.at(-1)).toMatchObject({ name: 'Example', hasKey: true });
    const test = (url: string) => send('POST', 'test', { id, barcode: COKE, config: { ...config, url, headerName: 'X-Key', headerValue: '{key}' } });
    await test('https://api.example.com/v2/{barcode}');
    expect(calls.at(-1)!.init.headers).toMatchObject({ 'X-Key': 'secret' });
    await test('https://other.example.net/{barcode}?k={key}');
    expect(JSON.stringify(calls.at(-1))).not.toContain('secret');
    await save(id, { url: 'https://other.example.net/{barcode}' });
    expect((await list()).lookups.at(-1)!.hasKey).toBe(false);
  });

  it('never reaches the home network or follows a redirect', async () => {
    const inside = setup(undefined, '192.168.1.10');
    const body = { id: randomUUID(), barcode: COKE, config: inside.config };
    expect((await inside.send('POST', 'test', body)).json()).toMatchObject({ status: 'BLOCKED' });
    expect((await setup(undefined, '::ffff:127.0.0.1').send('POST', 'test', body)).json()).toMatchObject({ status: 'BLOCKED' });
    expect(inside.calls).toHaveLength(0);
    const moved = setup(() => new Response(null, { status: 302, headers: { location: 'https://x.example.org' } }));
    expect((await moved.send('POST', 'test', body)).json()).toMatchObject({ status: 'UNAVAILABLE' });
    expect(moved.calls[0]!.init.redirect).toBe('manual');
  });

  it('orders, pauses and deletes, but keeps what comes with the app', async () => {
    const { app, calls, save, send, list } = setup();
    const id = randomUUID();
    await save(id);
    const builtIn = (await list()).lookups[0]!;
    await send('POST', 'order', { ids: [id] });
    expect((await list()).lookups.map((source) => source.name)).toEqual(['Example', 'Open Food Facts', 'UPCitemdb']);
    await send('PATCH', id, { isActive: false });
    await app.inject(`/api/scan/${COKE}`);
    expect(calls).toHaveLength(0);
    expect((await send('DELETE', builtIn.id)).statusCode).toBe(404);
    expect((await save(builtIn.id)).statusCode).toBe(400);
    expect((await save(randomUUID())).json().error).toBe('NAME_IN_USE');
    expect(((await send('DELETE', id)).json() as SourceList).lookups).toHaveLength(2);
  });

  it('renames a store and takes it out of use', async () => {
    const { app, send, list } = setup();
    const boots = (await list()).stores.find((store) => store.name === 'Boots')!;
    expect((await send('PATCH', boots.id, { name: 'tesco' })).json().error).toBe('NAME_IN_USE');
    await send('PATCH', boots.id, { name: 'Boots Galway', isActive: false });
    expect((await list()).stores.at(-1)).toMatchObject({ name: 'Boots Galway', isActive: false });
    expect((await app.inject('/api/stores')).body).not.toContain('Boots');
  });

  it('asks again after the source changes', async () => {
    const { app, calls, save } = setup();
    const id = randomUUID();
    await save(id);
    await app.inject(`/api/scan/${COKE}`);
    await app.inject(`/api/scan/${COKE}`);
    expect(calls).toHaveLength(1);
    await save(id, { fields: { name: 'products.0.brand' } });
    expect((await app.inject(`/api/scan/${COKE}`)).json().lookup.product.name).toBe('Coca-Cola');
  });

  it('guesses the fields from the answer', () => {
    expect(guessFields(listValues(ANSWER))).toEqual(FIELDS);
    expect(guessFields(listValues({ error: 'no key' }))).toEqual({});
  });
});

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { LookupService } from '../src/server/lookup.ts';
import { newGroupName, suggestGroups } from '../src/shared/groups.ts';
import { formatPpsu, formatQuantity, parseMoney } from '../src/shared/price.ts';
import type { DataPage, DataTable, Group, GroupView, ProductHistory, ProductSummary, RecentItem, SaveRequest, ProductView, Store } from '../src/shared/types.ts';

const COKE = '5449000000996';

async function setup() {
  const db = openDb(':memory:');
  const app = buildApp({ db, lookup: new LookupService(db, []), allowAnyClient: true });
  const stores = (await app.inject('/api/stores')).json() as Store[];
  const store = (name: string) => stores.find((entry) => entry.name === name)!.id;
  const request = (
    name: string,
    over: { product?: Partial<NonNullable<SaveRequest['product']>>; [key: string]: unknown } = {},
  ): SaveRequest => {
    const { product, ...rest } = over;
    return {
      opId: randomUUID(), productId: randomUUID(), observedAt: new Date().toISOString(), groupName: 'Suco de laranja', ...rest,
      product: { name, brand: null, imageUrl: null, baseUnit: 'ml', packageQty: 1000, packCount: 1, soldByWeight: false, tags: [], barcodes: [], editedFields: [], ...product },
    } as SaveRequest;
  };
  const price = (storeName: string, regular: number, extra = {}) => ({ storeId: store(storeName), regular, requiresLoyalty: false, deposit: 0, ...extra });
  const post = (payload: SaveRequest, user = 'felipe') =>
    app.inject({ method: 'POST', url: '/api/save', payload, headers: { 'x-remote-user-id': user } });
  const save = async (payload: SaveRequest, user?: string) => {
    const response = await post(payload, user);
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as ProductView;
  };
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { db, app, request, price, post, save, count };
}

describe('saving', () => {
  it('compares the three juices per litre', async () => {
    const { request, price, save } = await setup();
    await save(request('Suquisso', { price: price('Lidl', 115) }));
    await save(request('Suquimi', { product: { packageQty: 2000 }, price: price('Aldi', 190) }));
    const { groupPrices } = await save(request('Tescosuco', { price: price('Tesco', 129) }));
    expect(groupPrices.map((entry) => [entry.productName, entry.storeName, entry.ppsu])).toEqual([
      ['Suquimi', 'Aldi', 0.095], ['Suquisso', 'Lidl', 0.115], ['Tescosuco', 'Tesco', 0.129],
    ]);
  });

  it('saves only once when the phone retries', async () => {
    const { request, price, save, count } = await setup();
    const payload = request('Juice', { price: price('Lidl', 115), feedback: { rating: 4.25, note: 'ok' } });
    await save(payload);
    expect((await save(payload)).product.myFeedback).toEqual({ rating: 4.25, note: 'ok' });
    expect([count('products'), count('price_observations'), count('product_feedback')]).toEqual([1, 1, 1]);
  });

  it('finds a registered barcode without asking any source', async () => {
    const { app, request, save } = await setup();
    await save(request('Coke', { product: { barcodes: [COKE] } }));
    expect((await app.inject(`/api/scan/${COKE}`)).json()).toMatchObject({ existing: { name: 'Coke' }, lookup: null });
  });

  it('reports a barcode that belongs to another product and saves nothing', async () => {
    const { request, post, save, count } = await setup();
    await save(request('Coke', { product: { barcodes: [COKE] } }));
    const response = await post(request('Pepsi', { product: { barcodes: [COKE] } }));
    expect([response.statusCode, response.json().error]).toEqual([409, 'BARCODE_IN_USE']);
    expect([count('products'), count('data_conflicts')]).toEqual([1, 1]);
  });

  it('adds and removes barcodes of a product', async () => {
    const { app, request, post, save } = await setup();
    const other = '4006381333931';
    const coke = request('Coke', { product: { barcodes: [COKE] } });
    await save(coke);
    const change = (barcodes: string[]) => ({ ...coke, opId: randomUUID(), product: { ...coke.product!, barcodes } });
    expect((await save(change([COKE, other]))).product.barcodes).toEqual([other, COKE]);
    expect((await save(change([other]))).product.barcodes).toEqual([other]);
    expect((await app.inject(`/api/scan/${COKE}`)).json().existing).toBeNull();
    expect((await post(change(['123']))).json().error).toBe('INVALID');
  });

  it('creates a store with its first price and reuses it by name', async () => {
    const { app, request, save, post, count } = await setup();
    const before = count('sources');
    const at = (newStore?: string) => ({ ...(newStore && { newStore }), regular: 150, requiresLoyalty: false, deposit: 0 });
    const first = await save(request('Juice', { price: at(' Dealz ') }));
    expect(first.groupPrices[0]).toMatchObject({ storeName: 'Dealz', currency: 'EUR' });
    const second = await save(request('Other juice', { price: at('dealz') }));
    expect(second.groupPrices.map((entry) => entry.storeName)).toEqual(['Dealz', 'Dealz']);
    await save(request('Third juice', { price: at('TESCO') }));
    expect(count('sources')).toBe(before + 1);
    expect(((await app.inject('/api/stores')).json() as Store[])[0]!.name).toBe('Dealz');
    expect((await post(request('No store', { price: at() }))).json().error).toBe('INVALID');
    expect(count('products')).toBe(3);
  });

  it('keeps groups with a single unit', async () => {
    const { request, post, save, count } = await setup();
    await save(request('Juice'));
    const response = await post(request('Cheese', { product: { baseUnit: 'g' }, groupName: 'SUCO de Laranja' }));
    expect(response.json().error).toBe('UNIT_MISMATCH');
    expect(count('products')).toBe(1);
  });

  it('lets the only product of a group change its unit and its group', async () => {
    const { request, save, count } = await setup();
    const first = request('Capsules', { groupName: 'Coffee' });
    await save(first);
    const changed = { ...first, opId: randomUUID(), product: { ...first.product!, baseUnit: 'un' as const, packageQty: 10 } };
    expect((await save(changed)).product).toMatchObject({ baseUnit: 'un', group: { name: 'Coffee' } });
    await save({ ...changed, opId: randomUUID(), groupName: 'Coffee capsules' });
    expect(count('product_groups')).toBe(1);
  });

  it('keeps old prices comparable when the package shrinks', async () => {
    const { db, request, price, save } = await setup();
    const first = request('Juice', { price: price('Lidl', 100) });
    await save(first);
    await save({ ...first, opId: randomUUID(), price: undefined, product: { ...first.product!, packageQty: 900 } });
    expect(db.prepare('SELECT base_qty FROM price_observations').get()).toMatchObject({ base_qty: 1000 });
  });

  it('adds a price or a rating without rewriting the product', async () => {
    const { app, request, price, save, post, count } = await setup();
    const first = request('Juice');
    await save(first);
    // Someone else changed the product in the meantime.
    await save({ ...first, opId: randomUUID(), product: { ...first.product!, name: 'Better name', packageQty: 500 } });
    const only = (extra: object) =>
      ({ opId: randomUUID(), productId: first.productId, observedAt: new Date().toISOString(), ...extra }) as SaveRequest;
    await save(only({ feedback: { rating: 3 } }));
    const view = await save(only({ price: price('Lidl', 100) }));
    expect(view).toMatchObject({ product: { name: 'Better name' }, groupPrices: [{ ppsu: 0.2 }] });
    expect((await app.inject({ url: `/api/products/${first.productId}`, headers: { 'x-remote-user-id': 'felipe' } })).json()).toEqual(view);

    expect((await post({ ...only({ price: price('Lidl', 100) }), productId: randomUUID() })).statusCode).toBe(400);
    expect((await post(only({ product: first.product }))).statusCode).toBe(400);
    expect((await app.inject(`/api/products/${randomUUID()}`)).statusCode).toBe(404);
    expect(count('price_observations')).toBe(1);
  });

  it('applies promotions and rejects one above the regular price', async () => {
    const { request, price, save, post } = await setup();
    const { groupPrices } = await save(request('Juice', { price: price('Tesco', 200, { promo: 150, requiresLoyalty: true }) }));
    expect(groupPrices[0]).toMatchObject({ price: 150, needsLoyalty: true });
    expect((await post(request('Other', { price: price('Tesco', 100, { promo: 150 }) }))).statusCode).toBe(400);
  });

  it('averages the latest rating of each person', async () => {
    const { request, save } = await setup();
    const first = request('Juice', { feedback: { rating: 2 } });
    await save(first);
    await save({ ...first, opId: randomUUID(), feedback: { rating: 4 } });
    const { product } = await save({ ...first, opId: randomUUID(), feedback: { rating: 5 } }, 'other');
    expect(product).toMatchObject({ avgRating: 4.5, ratingCount: 2, myFeedback: { rating: 5 } });
  });

  it.each([
    ['rating above 5', { feedback: { rating: 5.5 } }],
    ['rating with three decimals', { feedback: { rating: 4.123 } }],
    ['empty group', { groupName: ' ' }],
    ['image that is not https', { product: { imageUrl: 'javascript:alert(1)' } }],
    ['no quantity', { product: { packageQty: 0 } }],
  ])('rejects %s', async (_name, over) => {
    const { request, post, count } = await setup();
    expect((await post(request('Juice', over))).statusCode).toBe(400);
    expect(count('products')).toBe(0);
  });

  it('accepts every rating with two decimals', async () => {
    const { request, save } = await setup();
    const base = request('Juice');
    for (let cents = 0; cents <= 500; cents += 1) await save({ ...base, opId: randomUUID(), feedback: { rating: cents / 100 } });
  });

  it('never places a price in the future', async () => {
    const { request, price, save } = await setup();
    const { groupPrices } = await save(request('Juice', { observedAt: '2999-01-01T00:00:00Z', price: price('Lidl', 100) }));
    expect(Date.parse(groupPrices[0]!.observedAt)).toBeLessThanOrEqual(Date.now());
  });

  it('searches without accents in name, group and tags', async () => {
    const { app, request, save } = await setup();
    await save(request('Pão Francês', { product: { tags: ['Padaria'] }, groupName: 'Pães' }));
    for (const q of ['pao', 'PADARIA', 'frances paes']) {
      expect((await app.inject({ url: '/api/products', query: { q } })).json(), q).toHaveLength(1);
    }
    expect((await app.inject('/api/products?q=%25')).json()).toHaveLength(0);
  });
});

describe('searching', () => {
  it('shows the best price, rating and latest note of each product', async () => {
    const { app, request, price, save } = await setup();
    const juice = request('Juice', { price: price('Tesco', 150), feedback: { rating: 4, note: 'Sweet' } });
    await save(juice);
    const only = (extra: object) => ({ opId: randomUUID(), productId: juice.productId, observedAt: new Date().toISOString(), ...extra }) as SaveRequest;
    await save(only({ price: price('Lidl', 115) }));
    await save(only({ feedback: { rating: 5 } }), 'other');
    await save(request('Cheap juice', { price: price('Aldi', 90) }));
    await save(request('Unpriced juice'));

    const found = (await app.inject('/api/products?q=juice')).json() as ProductSummary[];
    expect(found.map((entry) => [entry.name, entry.best?.storeName, entry.best?.price])).toEqual([
      ['Cheap juice', 'Aldi', 90], ['Juice', 'Lidl', 115], ['Unpriced juice', undefined, undefined],
    ]);
    expect(found[1]).toMatchObject({ avgRating: 4.5, ratingCount: 2, note: 'Sweet', groupName: 'Suco de laranja' });

    await save(only({ price: price('Lidl', 116, {}), observedAt: new Date(Date.now() + 1000).toISOString() }));
    expect(((await app.inject('/api/products')).json() as ProductSummary[])[0]!.name).toBe('Juice');
  });

  it('keeps what each person looked up, newest first and without repeats', async () => {
    const { app, request, price, save } = await setup();
    const coke = await save(request('Coke', { product: { barcodes: [COKE] }, price: price('Lidl', 115) }));
    const juice = await save(request('Juice'));
    const headers = { 'x-remote-user-id': 'felipe' };
    const add = async (payload: object) => (await app.inject({ method: 'POST', url: '/api/recent', payload, headers })).json() as RecentItem[];
    const names = (items: RecentItem[]) => items.map((item) => (item.kind === 'product' ? item.product.name : item.kind === 'group' ? item.group.name : item.barcode));

    expect((await app.inject({ url: '/api/recent', headers })).json()).toEqual([]);
    expect(names(await add({ barcode: COKE }))).toEqual(['Coke']);
    expect(names(await add({ productId: juice.product.id }))).toEqual(['Juice', 'Coke']);
    const items = await add({ productId: coke.product.id });
    expect(names(items)).toEqual(['Coke', 'Juice']);
    expect(items[0]).toMatchObject({ kind: 'product', product: { best: { storeName: 'Lidl', price: 115 } } });
    expect((await app.inject({ url: '/api/recent', headers: { 'x-remote-user-id': 'other' } })).json()).toEqual([]);
  });

  it('turns an unknown barcode into its product once it is registered', async () => {
    const { app, request, save } = await setup();
    const add = (payload: object) => app.inject({ method: 'POST', url: '/api/recent', payload });
    expect((await add({ barcode: COKE })).json()).toEqual([{ kind: 'unknown', barcode: COKE, name: null, imageUrl: null }]);
    const coke = await save(request('Coke', { product: { barcodes: [COKE] } }));
    await add({ productId: coke.product.id });
    const items = (await app.inject('/api/recent')).json() as RecentItem[];
    expect(items).toMatchObject([{ kind: 'product', product: { name: 'Coke' } }]);
    expect((await add({ barcode: '123' })).statusCode).toBe(400);
    expect((await add({ productId: 'missing' })).statusCode).toBe(404);
  });

  it('keeps groups in the recent list until they no longer exist', async () => {
    const { app, request, price, save } = await setup();
    const juice = request('Juice', { price: price('Lidl', 115) });
    const { product } = await save(juice);
    const add = (payload: object) => app.inject({ method: 'POST', url: '/api/recent', payload });
    await add({ groupId: product.group!.id });
    expect((await add({ productId: product.id })).json()).toMatchObject([
      { kind: 'product' },
      { kind: 'group', group: { name: 'Suco de laranja', productCount: 1, best: { storeName: 'Lidl', productName: 'Juice', price: 115 } } },
    ]);
    expect((await add({ groupId: 'missing' })).statusCode).toBe(404);
    expect((await add({})).statusCode).toBe(400);
    await save({ ...juice, opId: randomUUID(), groupName: 'Another', price: undefined });
    expect((await app.inject('/api/recent')).json()).toMatchObject([{ kind: 'product' }]);
  });

  it('lists the group with and without prices', async () => {
    const { app, request, price, save } = await setup();
    const { product } = await save(request('Juice', { price: price('Lidl', 115) }));
    await save(request('Unpriced'));
    const view = (await app.inject(`/api/groups/${product.group!.id}`)).json() as GroupView;
    expect([view.prices.map((entry) => entry.productName), view.withoutPrice.map((entry) => entry.name)]).toEqual([['Juice'], ['Unpriced']]);
    expect((await app.inject('/api/groups/none')).statusCode).toBe(404);
  });

  it('removes a wrong price from comparisons and brings the previous one back', async () => {
    const { app, db, request, price, save } = await setup();
    const juice = request('Juice', { price: price('Lidl', 115), observedAt: '2026-01-01T00:00:00.000Z' });
    await save(juice);
    await save({ opId: randomUUID(), productId: juice.productId, observedAt: '2026-01-02T00:00:00.000Z', price: price('Lidl', 11) });
    const read = async () => (await app.inject(`/api/products/${juice.productId}/history`)).json() as ProductHistory;
    const before = await read();
    expect(before.history.map((entry) => entry.regular)).toEqual([11, 115]);
    const url = `/api/prices/${before.history[0]!.id}`;
    expect([(await app.inject({ method: 'DELETE', url })).statusCode, (await app.inject({ method: 'DELETE', url })).statusCode]).toEqual([204, 204]);
    const after = await read();
    expect([after.history.length, after.groupPrices[0]!.price]).toEqual([1, 115]);
    expect(db.prepare('SELECT count(*) AS n FROM price_observations').get()).toMatchObject({ n: 2 });
    expect((await app.inject({ method: 'DELETE', url: '/api/prices/none' })).statusCode).toBe(404);
  });

  it('keeps every rating and averages only the latest of each person', async () => {
    const { app, request, save } = await setup();
    const juice = request('Juice', { feedback: { rating: 2, note: 'old' } });
    await save(juice);
    const again = (rating: number) => ({ opId: randomUUID(), productId: juice.productId, observedAt: new Date().toISOString(), feedback: { rating } }) as SaveRequest;
    await save(again(4));
    await save(again(5), 'other');
    const { ratings, product } = (await app.inject(`/api/products/${juice.productId}/history`)).json() as ProductHistory;
    expect(ratings.map((entry) => [entry.rating, entry.note, entry.isCurrent])).toEqual([
      [5, null, true], [4, null, true], [2, 'old', false],
    ]);
    expect(product).toMatchObject({ avgRating: 4.5, ratingCount: 2 });
  });
});

describe('group suggestions', () => {
  const group = (name: string, tags: string[], baseUnit: Group['baseUnit'] = 'ml'): Group => ({ id: name, name, tags, baseUnit, productCount: 1 });
  const groups = [group('Orange juice', ['beverages', 'juices', 'orange juices']), group('Colas', ['beverages', 'colas']), group('Cheese', ['cheeses'], 'g')];
  const names = (name: string, tags: string[], baseUnit: Group['baseUnit'] = 'ml') =>
    suggestGroups(groups, { name, tags, baseUnit }).map((entry) => entry.name);

  it('matches specific tags or the group name, not general tags', () => {
    expect(names('Solevita', ['beverages', 'orange juices'])).toEqual(['Orange juice']);
    expect(names('Tesco Orange Juice 1L', [])).toEqual(['Orange juice']);
    expect(names('Water', ['beverages', 'waters', 'still waters'])).toEqual([]);
    expect(names('Cheese', ['cheeses'], 'un')).toEqual([]);
  });

  it('names a new group after the most specific tag', () => {
    expect(newGroupName({ name: 'X', tags: ['beverages', 'orange juices'], baseUnit: 'ml' })).toBe('Orange juices');
  });
});

describe('prices', () => {
  it.each([['1.15', 115], ['1,15', 115], ['€2', 200], ['2.5', 250], ['0.05', 5]])('reads %s', (text, cents) => expect(parseMoney(text)).toBe(cents));
  it.each(['', 'abc', '1.155', '-1', '1.2.3'])('rejects %s', (text) => expect(parseMoney(text)).toBeNull());
  it('shows prices per large unit', () => {
    expect(formatPpsu(0.115, 'ml', 'EUR', 'en')).toBe('€1.15/L');
    expect(formatPpsu(3, 'un', 'EUR', 'en')).toBe('€0.03/un');
    expect(formatQuantity(1500, 1, 'ml', 'en')).toBe('1.5 L');
    expect(formatQuantity(330, 6, 'ml', 'en')).toBe('6 × 330 ml');
  });
});

describe('photos', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  it('keeps the photo of a product and removes the ones nobody uses', async () => {
    const { app, db, request, save, count } = await setup();
    const upload = (payload: Buffer) => app.inject({ method: 'POST', url: '/api/photos', payload, headers: { 'content-type': 'image/jpeg' } });
    const { url } = (await upload(JPEG)).json() as { url: string };
    const { product } = await save(request('Soap', { product: { imageUrl: url } }));
    expect(product.imageUrl).toBe(url);
    const photo = await app.inject(`/${url}`);
    expect([photo.headers['content-type'], photo.rawPayload.equals(JPEG)]).toEqual(['image/jpeg', true]);

    await upload(JPEG);
    db.exec("UPDATE photos SET created_at = '2026-01-01T00:00:00.000Z'");
    await upload(JPEG);
    expect(count('photos')).toBe(2);
    expect((await app.inject(`/${url}`)).statusCode).toBe(200);
    expect((await upload(Buffer.from('<html></html>'))).statusCode).toBe(400);
  });
});

describe('data', () => {
  it('shows tables with names in place of ids', async () => {
    const { app, request, price, save } = await setup();
    await save(request('Água', { price: price('Lidl', 115) }));
    await save(request('=Juice, "big"', { price: price('Tesco', 200) }));
    const read = async (url: string) => (await app.inject(url)).json() as DataPage;
    const cells = ({ columns, rows }: DataPage, name: string) => rows.map((row) => row[columns.indexOf(name)]);

    const tables = (await app.inject('/api/data')).json() as DataTable[];
    expect(tables).toContainEqual({ name: 'products', isView: false, rows: 2 });
    expect(tables).toContainEqual({ name: 'group_prices', isView: true, rows: 2 });
    for (const { name } of tables) expect((await app.inject(`/api/data/${name}`)).statusCode, name).toBe(200);

    const sorted = await read('/api/data/price_observations?sort=price_regular&descending=true');
    expect([cells(sorted, 'price_regular'), cells(sorted, 'source_id')]).toEqual([[200, 115], ['Tesco', 'Lidl']]);
    expect(cells(await read('/api/data/price_observations?search=agua%20lidl'), 'product_id')).toEqual(['Água']);
    expect((await read('/api/data/products?page=1'))).toMatchObject({ rows: [], total: 2 });
    expect((await app.inject('/api/data/products%22;drop')).statusCode).toBe(404);

    const csv = await app.inject('/api/data/products/csv?search=juice&sort=nothing');
    expect(csv.headers['content-disposition']).toContain('pricedeck-products.csv');
    expect(csv.body).toContain(`"'=Juice, ""big"""`);
    expect(csv.body).not.toContain('Água');
  });
});

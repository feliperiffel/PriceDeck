import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { LookupService } from '../src/server/lookup.ts';
import { PhotoService } from '../src/server/photos.ts';
import type { Fetch } from '../src/server/connectors/types.ts';
import type { ListOp } from '../src/shared/list.ts';
import { newGroupName, suggestGroups } from '../src/shared/groups.ts';
import { formatPpsu, formatQuantity, parseMoney } from '../src/shared/price.ts';
import type { BarcodeConflict, DataPage, DataTable, Group, GroupView, ListItem, ProductHistory, ProductSummary, RecentItem, SaveRequest, ProductView, Store } from '../src/shared/types.ts';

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

describe('duplicate barcodes', () => {
  async function twoCokes() {
    const all = await setup();
    const coke = all.request('Coke', { product: { barcodes: [COKE] } });
    const other = all.request('Coke Zero', { product: { claimedBarcodes: [COKE] } });
    await all.save(coke);
    const view = await all.save(other);
    const conflicts = async () => (await all.app.inject('/api/conflicts')).json() as BarcodeConflict[];
    const keep = (id: string, productId: string) => all.app.inject({ method: 'POST', url: `/api/conflicts/${id}`, payload: { productId } });
    return { ...all, coke, other, view, conflicts, keep };
  }

  it('saves the second product without the barcode and warns on both', async () => {
    const { app, coke, other, view, save, conflicts } = await twoCokes();
    expect(view.product).toMatchObject({ barcodes: [], duplicates: [{ barcode: COKE, other: { id: coke.productId } }] });
    const scan = (await app.inject(`/api/scan/${COKE}`)).json();
    expect(scan.existing).toMatchObject({ name: 'Coke', duplicates: [{ other: { id: other.productId, name: 'Coke Zero' } }] });
    expect(((await app.inject('/api/products?q=coke')).json() as ProductSummary[]).map((entry) => entry.hasDuplicate)).toEqual([true, true]);
    await save({ ...other, opId: randomUUID() });
    expect(await conflicts()).toMatchObject([{ barcode: COKE, owner: { name: 'Coke' }, other: { name: 'Coke Zero' } }]);
  });

  it('gives the barcode to the chosen product', async () => {
    const { app, coke, other, conflicts, keep } = await twoCokes();
    const [conflict] = await conflicts();
    expect((await keep(conflict!.id, randomUUID())).statusCode).toBe(400);
    expect((await keep(conflict!.id, other.productId)).json()).toEqual([]);
    expect((await app.inject(`/api/scan/${COKE}`)).json().existing).toMatchObject({ name: 'Coke Zero', duplicates: [] });
    expect((await keep(conflict!.id, coke.productId)).statusCode).toBe(404);
  });

  it('forgets what was solved by editing, and reports a refused save once the product exists', async () => {
    const { request, post, save, coke, conflicts } = await twoCokes();
    await save({ ...coke, opId: randomUUID(), product: { ...coke.product!, barcodes: [] } });
    expect(await conflicts()).toEqual([]);
    await save({ ...coke, opId: randomUUID() });
    const third = request('Cola', { product: { barcodes: [COKE] } });
    expect((await post(third)).statusCode).toBe(409);
    expect(await conflicts()).toHaveLength(1);
    await save({ ...third, opId: randomUUID(), product: { ...third.product!, barcodes: [] } });
    expect((await conflicts()).map((entry) => entry.other.name).sort()).toEqual(['Coke Zero', 'Cola']);
  });
});

describe('groups', () => {
  async function withGroups() {
    const all = await setup();
    const put = (id: string, name: string, extra: object = {}) =>
      all.app.inject({ method: 'PUT', url: `/api/groups/${id}`, payload: { name, description: null, imageUrl: null, ...extra } });
    return { ...all, put, remove: (id: string) => all.app.inject({ method: 'DELETE', url: `/api/groups/${id}` }) };
  }

  it('registers a group with photo and description, and keeps it without products', async () => {
    const { app, put, request, save, count } = await withGroups();
    const id = randomUUID();
    const photo = await app.inject({ method: 'POST', url: `/api/photos/${id}`, payload: Buffer.from('ffd8ff000000000000000000', 'hex'), headers: { 'content-type': 'image/jpeg' } });
    const imageUrl = photo.json().url as string;
    expect((await put(id, ' Soap ', { description: 'For hands', imageUrl })).json()).toEqual({
      id, name: 'Soap', description: 'For hands', imageUrl, productCount: 0, prices: [], withoutPrice: [], friendPrices: [],
    });
    const soap = request('Dove', { groupName: 'soap' });
    expect((await save(soap)).product.group).toEqual({ id, name: 'Soap' });
    await save({ ...soap, opId: randomUUID(), groupName: 'Other' });
    expect((await app.inject('/api/groups')).json()).toMatchObject([{ name: 'Other' }, { name: 'Soap', description: 'For hands', imageUrl }]);
    const change = (op: object) => app.inject({ method: 'POST', url: '/api/list', payload: { opId: randomUUID(), ageMs: 0, op } });
    expect((await change({ type: 'add', name: 'Soap' })).json()).toMatchObject([{ imageUrl }]);
    await change({ type: 'remove', name: 'Soap' });
    expect(count('product_groups')).toBe(2);
  });

  it('refuses a repeated name and deletes only empty groups', async () => {
    const { app, put, remove, request, save, count } = await withGroups();
    const { product } = await save(request('Juice'));
    expect((await put(randomUUID(), 'SUCO de laranja')).json().error).toBe('GROUP_EXISTS');
    expect((await put(product.group!.id, 'Suco')).json()).toMatchObject({ name: 'Suco', productCount: 1 });
    expect((await remove(product.group!.id)).json().error).toBe('GROUP_IN_USE');
    const id = randomUUID();
    await put(id, 'Empty');
    await app.inject({ method: 'POST', url: '/api/list', payload: { opId: randomUUID(), ageMs: 0, op: { type: 'add', name: 'Empty' } } });
    expect((await remove(id)).statusCode).toBe(204);
    expect([count('product_groups'), count('list_items')]).toEqual([1, 0]);
    expect((await put(randomUUID(), 'X', { imageUrl: 'https://example.com/a.jpg' })).statusCode).toBe(400);
  });
});

describe('group suggestions', () => {
  const group = (name: string, tags: string[], baseUnit: Group['baseUnit'] = 'ml'): Group => ({ id: name, name, tags, baseUnit, productCount: 1, description: null, imageUrl: null });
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
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8]);

  it('keeps only one photo of each product', async () => {
    const { app, db, request, save, count } = await setup();
    const soap = request('Soap');
    const upload = async (payload: Buffer) => {
      const response = await app.inject({ method: 'POST', url: `/api/photos/${soap.productId}`, payload, headers: { 'content-type': 'image/jpeg' } });
      return { status: response.statusCode, url: (response.json() as { url: string }).url };
    };
    const saveWith = async (imageUrl: string | null) =>
      (await save({ ...soap, opId: randomUUID(), product: { ...soap.product!, imageUrl } })).product.imageUrl;

    const first = await upload(JPEG);
    expect(await saveWith(first.url)).toBe(first.url);
    const photo = await app.inject(`/${first.url}`);
    expect([photo.headers['content-type'], photo.rawPayload.equals(JPEG)]).toEqual(['image/jpeg', true]);

    // Two new ones in the same edit: the saved one stays until the last one replaces it.
    const second = await upload(JPEG);
    const third = await upload(JPEG);
    expect(count('photos')).toBe(2);
    expect((await app.inject(`/${first.url}`)).statusCode).toBe(200);
    expect(await saveWith(third.url)).toBe(third.url);
    expect(count('photos')).toBe(1);
    expect((await app.inject(`/${second.url}`)).statusCode).toBe(404);
    // A screen opened before the change does not bring the old one back, nor erase the new one.
    expect(await saveWith(first.url)).toBe(third.url);
    expect((await app.inject(`/${third.url}`)).statusCode).toBe(200);

    expect((await upload(Buffer.from('<html>no photo</html>'))).status).toBe(400);
    await upload(JPEG);
    db.exec("UPDATE photos SET created_at = '2026-01-01' WHERE is_saved = 0; UPDATE photos SET owner_id = 'other' WHERE is_saved = 0");
    await upload(JPEG);
    expect(count('photos')).toBe(2);
    expect(await saveWith(null)).toBeNull();
  });

  it('copies the photos of the sources to its own database', async () => {
    const { db, request, save, count } = await setup();
    const url = 'https://images.example/coke.png';
    const coke = request('Coke', { product: { imageUrl: url } });
    const missing = request('Missing', { product: { imageUrl: 'https://images.example/none.png' } });
    await save(coke);
    await save(missing);
    const photos = new PhotoService(db, (async (address: string) =>
      address === url ? new Response(PNG) : new Response('x', { status: 404 })) as unknown as Fetch);
    await photos.copyFromSources();
    const saved = () => (db.prepare('SELECT image_url AS url FROM products ORDER BY name').all() as { url: string }[]).map((row) => row.url);
    expect(saved()).toEqual([expect.stringMatching(/^api\/photos\//), 'https://images.example/none.png']);
    expect(photos.get(saved()[0]!.slice('api/photos/'.length))).toEqual({ type: 'image/png', data: PNG });
    // A screen opened before the copy saves the old address again.
    const copied = saved()[0];
    expect((await save({ ...coke, opId: randomUUID() })).product.imageUrl).toBe(copied);
    expect(count('photos')).toBe(1);
  });
});

describe('shopping list', () => {
  async function setupList() {
    const base = await setup();
    const send = async (op: ListOp, { user = 'felipe', ageMs = 0, opId = randomUUID() as string } = {}) => {
      const response = await base.app.inject({ method: 'POST', url: '/api/list', payload: { opId, ageMs, op }, headers: { 'x-remote-user-id': user, 'x-remote-user-name': user } });
      expect(response.statusCode, response.body).toBe(200);
      return response.json() as ListItem[];
    };
    const names = (items: ListItem[]) => items.map((item) => (item.checked ? `(${item.name})` : item.name));
    return { ...base, send, names };
  }

  it('shows the current prices of each group, best first', async () => {
    const { request, price, save, send } = await setupList();
    await save(request('Suquisso', { price: price('Lidl', 115) }));
    await save(request('Tescosuco', { product: { imageUrl: 'https://images.example/a.png' }, price: price('Tesco', 99) }));
    const [juice, batteries] = [(await send({ type: 'add', name: 'SUCO de laranja' }))[0]!, (await send({ type: 'add', name: 'Pilhas' }))[1]!];
    expect(juice).toMatchObject({ name: 'Suco de laranja', productCount: 2, checked: false });
    expect(juice.prices.map((entry) => [entry.productName, entry.storeName, entry.packageQty])).toEqual([['Tescosuco', 'Tesco', 1000], ['Suquisso', 'Lidl', 1000]]);
    expect(juice.prices[0]!.imageUrl).toBe('https://images.example/a.png');
    expect(batteries).toMatchObject({ name: 'Pilhas', productCount: 0, prices: [] });
    // Its first product gives the group its unit.
    const { product } = await save(request('AA', { groupName: 'pilhas', product: { baseUnit: 'un', packageQty: 4 } }));
    expect(product.group!.id).toBe(batteries.groupId);
  });

  it('is shared, and each change is applied once', async () => {
    const { send, names, count } = await setupList();
    const opId = randomUUID();
    await send({ type: 'add', name: 'Milk' }, { opId });
    expect(names(await send({ type: 'add', name: 'milk' }, { user: 'other' }))).toEqual(['Milk']);
    const checked = await send({ type: 'check', name: 'Milk' }, { user: 'other' });
    expect(checked).toMatchObject([{ checked: true, checkedBy: 'other' }]);
    expect(names(await send({ type: 'add', name: 'Milk' }, { opId }))).toEqual(['(Milk)']);
    expect(names(await send({ type: 'uncheck', name: 'Milk' }))).toEqual(['Milk']);
    await send({ type: 'check', name: 'Milk' });
    // Buying it again keeps the first purchase in the history.
    expect(names(await send({ type: 'add', name: 'Milk' }))).toEqual(['Milk']);
    expect(count('list_items')).toBe(2);
  });

  it('clears only what was checked and forgets a typing mistake', async () => {
    const { send, names, count } = await setupList();
    for (const name of ['Milk', 'Bread', 'Mlik']) await send({ type: 'add', name });
    await send({ type: 'check', name: 'Milk' });
    expect(names(await send({ type: 'clear', names: ['Milk', 'Bread'] }))).toEqual(['Bread', 'Mlik']);
    expect(names(await send({ type: 'remove', name: 'Mlik' }))).toEqual(['Bread']);
    expect(count('product_groups')).toBe(2);
    expect((await send({ type: 'check', name: 'Unknown' })).length).toBe(1);
  });

  it('ignores a change made before the item was added again', async () => {
    const { send, names } = await setupList();
    await send({ type: 'add', name: 'Milk' });
    expect(names(await send({ type: 'check', name: 'Milk' }, { ageMs: 10 * 60_000 }))).toEqual(['Milk']);
    expect(names(await send({ type: 'check', name: 'Milk' }, { ageMs: 5_000 }))).toEqual(['(Milk)']);
  });

  it('refuses incomplete changes', async () => {
    const { app } = await setupList();
    for (const op of [{ type: 'add' }, { type: 'clear' }, { type: 'eat', name: 'x' }, { type: 'add', name: '  ' }]) {
      expect((await app.inject({ method: 'POST', url: '/api/list', payload: { opId: randomUUID(), ageMs: 0, op } })).statusCode).toBe(400);
    }
  });
});

describe('test database', () => {
  it('is separate, can start from the real data and is erased alone', async () => {
    const { db, request, price, save, count } = await setup();
    const testDb = openDb(':memory:');
    const app = buildApp({ db, lookup: new LookupService(db, []), test: { db: testDb, lookup: new LookupService(testDb, []) }, allowAnyClient: true });
    const products = async (base: string) => ((await app.inject(`${base}/api/products`)).json() as ProductSummary[]).map((product) => product.name);
    const post = async (url: string, payload = {}) => (await app.inject({ method: 'POST', url, payload })).statusCode;

    await save(request('Juice', { price: price('Lidl', 115), feedback: { rating: 4 } }));
    await save(request('Soap', { groupName: 'Soap', price: { newStore: 'Dealz', regular: 100, requiresLoyalty: false, deposit: 0 } }));
    expect(await products('/test')).toEqual([]);
    expect(await post('/test/api/data/copy')).toBe(204);
    expect((await products('/test')).sort()).toEqual(['Juice', 'Soap']);
    expect(testDb.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    expect(await post('/api/data/reset', { database: 'test' })).toBe(400);
    expect(await post('/test/api/data/reset', { database: 'test' })).toBe(204);
    expect([await products('/test'), (await products('')).length]).toEqual([[], 2]);

    expect(await post('/api/data/copy')).toBe(404);
    expect(await post('/api/data/reset', { database: 'real' })).toBe(204);
    expect([count('products'), count('price_observations'), count('product_groups')]).toEqual([0, 0, 0]);
    const stores = ((await app.inject('/api/stores')).json() as Store[]).map((store) => store.name);
    expect([stores.includes('Lidl'), stores.includes('Dealz')]).toEqual([true, false]);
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

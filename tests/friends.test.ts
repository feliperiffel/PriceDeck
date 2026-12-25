import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { Identity, normalizeCode } from '../src/server/identity.ts';
import { LookupService } from '../src/server/lookup.ts';
import { readShare, writeShare } from '../src/server/share-file.ts';
import type { FriendList, GroupView, SaveRequest } from '../src/shared/types.ts';

const COKE = '5449000000996';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

/** One PriceDeck with its own database and keys. */
async function newDeck() {
  const db = openDb(':memory:');
  const identity = Identity.create();
  const app = buildApp({ db, lookup: new LookupService(db, []), identity, allowAnyClient: true });
  const get = async <T>(url: string) => (await app.inject(`/api/${url}`)).json() as T;
  const send = (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url: `/api/${url}`, payload });
  const save = async (over: { name?: string; group?: string; barcodes?: string[]; imageUrl?: string | null; productId?: string; cents?: number; store?: string } = {}) => {
    const productId = over.productId ?? randomUUID();
    const body: SaveRequest = {
      opId: randomUUID(), productId, observedAt: new Date().toISOString(), groupName: over.group ?? 'Cola',
      product: {
        name: over.name ?? 'Coke', brand: 'Coca-Cola', imageUrl: over.imageUrl ?? null, baseUnit: 'ml', packageQty: 330, packCount: 6,
        soldByWeight: false, tags: ['colas'], barcodes: over.barcodes ?? [], editedFields: [],
      },
      price: { newStore: over.store ?? 'Lidl', regular: over.cents ?? 396, requiresLoyalty: false, deposit: 0 },
      feedback: { rating: 4, note: 'private note' },
    };
    const response = await send('POST', 'save', body);
    expect(response.statusCode).toBe(200);
    return productId;
  };
  const photo = async (id: string) =>
    (await app.inject({ method: 'POST', url: `/api/photos/${id}`, headers: { 'content-type': 'image/jpeg' }, payload: JPEG })).json().url as string;
  const befriend = async (code: string, name: string, verify = true) => {
    const id = randomUUID();
    const response = await send('PUT', `friends/${id}`, { name, code });
    if (verify) await send('PATCH', `friends/${id}`, { isVerified: true });
    return { id, response };
  };
  const file = async (id: string) => (await app.inject(`/api/friends/${id}/file`)).rawPayload;
  const receive = (payload: Buffer) =>
    app.inject({ method: 'POST', url: '/api/friends/file', headers: { 'content-type': 'application/octet-stream' }, payload });
  return { db, app, identity, get, send, save, photo, befriend, file, receive };
}

async function pair() {
  const [ana, bob] = [await newDeck(), await newDeck()];
  const bobAtAna = (await ana.befriend(bob.identity.code, 'Bob')).id;
  const anaAtBob = (await bob.befriend(ana.identity.code, 'Ana')).id;
  return { ana, bob, bobAtAna, anaAtBob };
}

describe('keys', () => {
  it('opens only for the right person, and shows who sent it', () => {
    const [ana, bob, eve] = [Identity.create(), Identity.create(), Identity.create()];
    const file = ana.seal(Buffer.from('hello'), bob.code);
    expect(file.includes('hello')).toBe(false);
    expect(bob.open(file)!.message.toString()).toBe('hello');
    expect(eve.open(file)).toBeNull();
    expect(ana.open(file)).toBeNull();
    expect(bob.open(eve.seal(Buffer.from('x'), bob.code))!.signer).not.toBe(bob.open(file)!.signer);
  });

  it('notices any change in the file', () => {
    const [ana, bob] = [Identity.create(), Identity.create()];
    const file = ana.seal(Buffer.from('hello'), bob.code);
    for (let index = 0; index < file.length; index++) {
      const changed = Buffer.from(file);
      changed[index]! ^= 1;
      expect(bob.open(changed)).toBeNull();
    }
    expect(bob.open(file.subarray(0, 40))).toBeNull();
    expect(bob.open(Buffer.alloc(0))).toBeNull();
  });

  it('accepts a code with spaces and refuses a changed one', () => {
    const { code } = Identity.create();
    expect(normalizeCode(` ${code.slice(0, 20)}\n${code.slice(20)} `)).toBe(code);
    expect(normalizeCode(code.slice(0, -1))).toBeNull();
    expect(normalizeCode(code.slice(0, 30) + (code[30] === 'A' ? 'B' : 'A') + code.slice(31))).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });

  it('shows the same numbers on both sides only without someone in the middle', () => {
    const [ana, bob, eve] = [Identity.create(), Identity.create(), Identity.create()];
    expect(ana.safetyNumber(bob.code)).toMatch(/^(\d{5} ){5}\d{5}$/);
    expect(ana.safetyNumber(bob.code)).toBe(bob.safetyNumber(ana.code));
    expect(ana.safetyNumber(eve.code)).not.toBe(bob.safetyNumber(eve.code));
  });

  let folder = '';
  afterEach(() => folder && rmSync(folder, { recursive: true, force: true }));
  it('keeps the same keys, and never replaces a file it cannot read', () => {
    folder = mkdtempSync(join(tmpdir(), 'pricedeck-'));
    const path = join(folder, 'key.json');
    const { code } = Identity.load(path);
    expect(Identity.load(path).code).toBe(code);
    writeFileSync(path, 'broken');
    expect(() => Identity.load(path)).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('broken');
  });
});

describe('friends', () => {
  it('sends products, photos and prices, and nothing personal', async () => {
    const { ana, bob, bobAtAna, anaAtBob } = await pair();
    const productId = randomUUID();
    await ana.save({ productId, barcodes: [COKE], imageUrl: await ana.photo(productId) });
    const file = await ana.file(bobAtAna);
    const text = bob.identity.open(file)!.message.toString('latin1');
    expect(text).toContain('Coke');
    expect(text).not.toMatch(/private note|Local user|rating/);

    expect((await bob.receive(file)).json()).toEqual({ friendId: anaAtBob, friendName: 'Ana', products: 1, prices: 1 });
    expect(await bob.get('products?q=')).toEqual([]);
    const { existing, lookup } = await bob.get<any>(`scan/${COKE}`);
    expect(existing).toBeNull();
    expect(lookup.product).toMatchObject({ name: 'Coke', groupName: 'Cola', quantity: { baseUnit: 'ml', packageQty: 330, packCount: 6 }, tags: ['colas'] });
    expect((await bob.app.inject(`/${lookup.product.imageUrl}`)).rawPayload).toEqual(JPEG);

    // Saved here, the photo no longer depends on the friend.
    const mine = await bob.save({ barcodes: [COKE], imageUrl: lookup.product.imageUrl, cents: 500 });
    await bob.send('DELETE', `friends/${anaAtBob}`);
    const saved = await bob.get<any>(`products/${mine}`);
    expect(saved.product.imageUrl).not.toBe(lookup.product.imageUrl);
    expect((await bob.app.inject(`/${saved.product.imageUrl}`)).rawPayload).toEqual(JPEG);
  });

  it('shows the prices apart from the ones registered here', async () => {
    const { ana, bob, bobAtAna, anaAtBob } = await pair();
    await ana.save({ name: 'Same barcode', group: 'Other name', barcodes: [COKE], cents: 198 });
    await ana.save({ name: 'Same group', group: 'COLA', cents: 99 });
    await ana.save({ name: 'Unrelated', group: 'Milk', cents: 1 });
    await bob.save({ barcodes: [COKE], cents: 500 });
    await bob.receive(await ana.file(bobAtAna));
    const { id } = (await bob.get<{ id: string }[]>('groups'))[0]!;
    const group = await bob.get<GroupView>(`groups/${id}`);
    expect(group.prices.map((entry) => entry.price)).toEqual([500]);
    expect(group.friendPrices).toMatchObject([
      { friendName: 'Ana', productName: 'Same group', storeName: 'Lidl', price: 99 },
      { friendName: 'Ana', productName: 'Same barcode', price: 198, ppsu: 198 / 1980 },
    ]);
    await bob.send('PATCH', `friends/${anaAtBob}`, { showPrices: false });
    expect((await bob.get<GroupView>(`groups/${id}`)).friendPrices).toEqual([]);
  });

  it('exchanges nothing before the numbers are compared', async () => {
    const [ana, bob] = [await newDeck(), await newDeck()];
    const { id } = await ana.befriend(bob.identity.code, 'Bob', false);
    const refused = await ana.app.inject(`/api/friends/${id}/file`);
    expect([refused.statusCode, refused.json().error]).toEqual([409, 'NOT_VERIFIED']);
    await ana.send('PATCH', `friends/${id}`, { isVerified: true });
    const file = await ana.file(id);
    expect((await bob.receive(file)).json().error).toBe('UNKNOWN_SENDER');
    await bob.befriend(ana.identity.code, 'Ana', false);
    expect((await bob.receive(file)).json().error).toBe('NOT_VERIFIED');
  });

  it('replaces what came before, and refuses an older file', async () => {
    const { ana, bob, bobAtAna } = await pair();
    const productId = await ana.save({ barcodes: [COKE] });
    const old = await ana.file(bobAtAna);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await ana.save({ productId, name: 'New name', barcodes: [COKE] });
    await bob.receive(await ana.file(bobAtAna));
    expect((await bob.receive(old)).json().error).toBe('OLD_FILE');
    expect((await bob.get<any>(`scan/${COKE}`)).lookup.product.name).toBe('New name');
    expect((await bob.get<FriendList>('friends')).friends[0]).toMatchObject({ products: 1, isVerified: true });
  });

  it('refuses the own code, a repeated friend and something that is not a code', async () => {
    const { ana, bob } = await pair();
    const error = async (code: string, name: string) => (await ana.befriend(code, name, false)).response.json().error;
    expect(await error(ana.identity.code, 'Me')).toBe('OWN_CODE');
    expect(await error(bob.identity.code, 'Bob again')).toBe('FRIEND_EXISTS');
    expect(await error(Identity.create().code, 'bob')).toBe('FRIEND_EXISTS');
    expect(await error('pd1-nothing', 'X')).toBe('BAD_CODE');
  });

  it('is one source among the others, which can be paused', async () => {
    const { ana, bob, bobAtAna, anaAtBob } = await pair();
    await ana.save({ barcodes: [COKE] });
    await bob.receive(await ana.file(bobAtAna));
    const source = (await bob.get<any>('sources')).lookups[0];
    expect(source).toMatchObject({ name: 'Ana', isFriend: true, config: null });
    await bob.send('PATCH', `sources/${source.id}`, { isActive: false });
    await bob.receive(await ana.file(bobAtAna));
    expect((await bob.get<any>(`scan/${COKE}`)).lookup.product).toBeNull();
    await bob.send('DELETE', `friends/${anaAtBob}`);
    expect((await bob.get<any>('sources')).lookups.some((entry: any) => entry.isFriend)).toBe(false);
    expect(bob.db.prepare('SELECT count(*) AS n FROM shared_products').get()).toEqual({ n: 0 });
  });

  it('forgets the friends when the data is erased', async () => {
    const { ana, bob, bobAtAna } = await pair();
    await ana.save({ barcodes: [COKE] });
    await bob.receive(await ana.file(bobAtAna));
    expect((await bob.send('POST', 'data/reset', { database: 'real' })).statusCode).toBe(204);
    expect((await bob.get<FriendList>('friends')).friends).toEqual([]);
    expect((await bob.get<any>('sources')).lookups).toHaveLength(2);
  });
});

describe('content of the file', () => {
  const pack = (content: unknown, photos = Buffer.alloc(0)) => {
    const text = Buffer.from(JSON.stringify(content));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(text.length);
    return Buffer.concat([length, text, photos]);
  };
  const product = { id: 'a', name: 'A', brand: null, baseUnit: 'g', packageQty: 1, packCount: 1, groupName: null, tags: [], barcodes: [], prices: [], photoBytes: 0 };
  const createdAt = '2026-01-01T00:00:00.000Z';

  it('leaves out what makes no sense, even from a friend', () => {
    const price = { storeName: 'Lidl', currency: 'EUR', regular: 100, promo: null, promoEndsAt: null, requiresLoyalty: false, baseQty: 1, observedOn: '2026-01-01' };
    const read = readShare(pack({
      version: 1, createdAt,
      products: [
        { ...product, barcodes: ['123', COKE], prices: [price, { ...price, regular: -1 }, { ...price, observedOn: '2999-01-01' }, { ...price, promo: 200 }, { ...price, baseQty: 0 }, null], photoBytes: 14 },
        { ...product, id: 'b', packageQty: 0 },
        { ...product, id: 'c', baseUnit: 'kg' },
      ],
    }, Buffer.from('<svg onload=x>')))!;
    expect(read.products).toHaveLength(1);
    expect(read.products[0]).toMatchObject({ barcodes: [COKE], prices: [price], photo: null });
  });

  it('refuses a file that lies about its size, version or date', () => {
    const base = { version: 1, createdAt, products: [product] };
    expect(readShare(pack(base))).not.toBeNull();
    expect(readShare(pack({ ...base, version: 2 }))).toBeNull();
    expect(readShare(pack({ ...base, createdAt: '2999-01-01' }))).toBeNull();
    expect(readShare(pack({ ...base, products: [{ ...product, photoBytes: 10 }] }))).toBeNull();
    expect(readShare(Buffer.from([255, 255, 255, 255, 1]))).toBeNull();
    expect(readShare(Buffer.alloc(2))).toBeNull();
  });

  it('leaves out photos that are too large', () => {
    const photo = { type: 'image/jpeg', data: Buffer.concat([JPEG, Buffer.alloc(600 * 1024)]) };
    const { photoBytes: _, ...fields } = product;
    const message = writeShare({ createdAt, products: [{ ...fields, baseUnit: 'g', photo }] });
    expect(message.length).toBeLessThan(1000);
  });
});

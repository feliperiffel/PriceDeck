import { normalizeBarcode } from '../shared/barcode.ts';
import type { BaseUnit } from '../shared/quantity.ts';
import { readPhoto, type Photo } from './photos.ts';

/*
 * What goes inside the encrypted file: size of the text (4) | JSON | photos, one after the other.
 * Nothing is compressed, so a small file can never become a huge one here.
 */

/** Uploads through Home Assistant have a limit, so the file stays well below it. */
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_PHOTOS_BYTES = 8 * 1024 * 1024;
const MAX_PHOTO_BYTES = 512 * 1024;
const MAX_PRODUCTS = 20_000;
const VERSION = 1;
const DAY = 24 * 60 * 60 * 1000;

export interface SharedPrice {
  storeName: string;
  currency: string;
  regular: number;
  promo: number | null;
  promoEndsAt: string | null;
  requiresLoyalty: boolean;
  baseQty: number;
  observedOn: string;
}

export interface SharedProduct {
  id: string;
  name: string;
  brand: string | null;
  baseUnit: BaseUnit;
  packageQty: number;
  packCount: number;
  groupName: string | null;
  tags: string[];
  barcodes: string[];
  prices: SharedPrice[];
  photo: Photo | null;
}

export interface SharedData {
  createdAt: string;
  products: SharedProduct[];
}

export function writeShare({ createdAt, products }: SharedData): Buffer {
  const photos: Buffer[] = [];
  let size = 0;
  const entries = products.map(({ photo, ...product }) => {
    const fits = photo && photo.data.length <= MAX_PHOTO_BYTES && size + photo.data.length <= MAX_PHOTOS_BYTES;
    if (!fits) return { ...product, photoBytes: 0 };
    photos.push(photo.data);
    size += photo.data.length;
    return { ...product, photoBytes: photo.data.length };
  });
  const text = Buffer.from(JSON.stringify({ version: VERSION, createdAt, products: entries }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length);
  return Buffer.concat([length, text, ...photos]);
}

/**
 * The signature proves who sent it, not that it is right: everything is checked again here.
 * A product with a problem is left out. Null when the file as a whole makes no sense.
 */
export function readShare(message: Buffer): SharedData | null {
  if (message.length < 4) return null;
  const end = 4 + message.readUInt32BE(0);
  if (end > message.length) return null;
  let content: unknown;
  try {
    content = JSON.parse(message.toString('utf8', 4, end));
  } catch {
    return null;
  }
  if (!isRecord(content) || content['version'] !== VERSION || !Array.isArray(content['products'])) return null;
  const created = typeof content['createdAt'] === 'string' ? Date.parse(content['createdAt']) : NaN;
  if (Number.isNaN(created) || created > Date.now() + DAY || content['products'].length > MAX_PRODUCTS) return null;

  const products = new Map<string, SharedProduct>();
  let offset = end;
  for (const entry of content['products']) {
    if (!isRecord(entry)) return null;
    const bytes = entry['photoBytes'];
    if (!isWhole(bytes) || offset + bytes > message.length) return null;
    const data = message.subarray(offset, offset + bytes);
    offset += bytes;
    const product = readProduct(entry, bytes <= MAX_PHOTO_BYTES ? readPhoto(data) : null);
    if (product) products.set(product.id, product);
  }
  return { createdAt: new Date(created).toISOString(), products: [...products.values()] };
}

function readProduct(entry: Record<string, unknown>, photo: Photo | null): SharedProduct | null {
  const id = text(entry['id'], 64);
  const name = text(entry['name'], 200);
  const { baseUnit, packageQty, packCount } = entry;
  if (!id || !name || (baseUnit !== 'g' && baseUnit !== 'ml' && baseUnit !== 'un')) return null;
  if (!isAmount(packageQty) || !isWhole(packCount) || packCount < 1 || packCount > 10_000) return null;
  return {
    id, name, baseUnit, packageQty, packCount, photo,
    brand: text(entry['brand'], 200),
    groupName: text(entry['groupName'], 200),
    tags: list(entry['tags'], 40).flatMap((tag) => text(tag, 100) ?? []),
    barcodes: list(entry['barcodes'], 50).flatMap((barcode) => (typeof barcode === 'string' ? (normalizeBarcode(barcode) ?? []) : [])),
    prices: list(entry['prices'], 200).flatMap((price) => readPrice(price) ?? []),
  };
}

function readPrice(entry: unknown): SharedPrice | null {
  if (!isRecord(entry)) return null;
  const { currency, regular, promo, baseQty, observedOn, promoEndsAt } = entry;
  const storeName = text(entry['storeName'], 100);
  if (!storeName || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  if (!isWhole(regular) || !isAmount(baseQty) || !isDate(observedOn) || Date.parse(observedOn) > Date.now() + DAY) return null;
  if (promo !== null && (!isWhole(promo) || promo > regular)) return null;
  return {
    storeName, currency, regular, baseQty, observedOn, promo,
    promoEndsAt: isDate(promoEndsAt) ? promoEndsAt : null,
    requiresLoyalty: entry['requiresLoyalty'] === true,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.trim().slice(0, max) || null : null;
}

function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function isWhole(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100_000_000;
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && value <= 100_000_000;
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

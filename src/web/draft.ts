import type { BaseUnit, Quantity } from '../shared/quantity.ts';
import { parseMoney } from '../shared/price.ts';
import type { LookupProduct, ProductDetail, ProductFields, SaveRequest } from '../shared/types.ts';

export const UNITS = {
  g: ['g', 1],
  kg: ['g', 1000],
  ml: ['ml', 1],
  cl: ['ml', 10],
  L: ['ml', 1000],
  un: ['un', 1],
} as const satisfies Record<string, readonly [BaseUnit, number]>;
export type UnitName = keyof typeof UNITS;

/** The product form, as typed. */
export interface ProductDraft {
  barcode: string | null;
  name: string;
  brand: string;
  imageUrl: string | null;
  amount: string;
  unit: UnitName;
  packs: string;
  soldByWeight: boolean;
  tags: string;
  groupName: string;
}

export function emptyProduct(barcode: string | null, name = ''): ProductDraft {
  return { barcode, name, brand: '', imageUrl: null, amount: '', unit: 'g', packs: '1', soldByWeight: false, tags: '', groupName: '' };
}

export function withSourceData(draft: ProductDraft, product: LookupProduct): ProductDraft {
  return {
    ...draft,
    name: draft.name || (product.name ?? ''),
    brand: draft.brand || (product.brand ?? ''),
    imageUrl: draft.imageUrl ?? product.imageUrl ?? null,
    tags: draft.tags || product.tags.join(', '),
    ...(product.quantity && !draft.amount ? quantityFields(product.quantity) : {}),
  };
}

export function draftOf(product: ProductDetail): ProductDraft {
  return {
    ...quantityFields(product),
    barcode: product.barcodes[0] ?? null,
    name: product.name,
    brand: product.brand ?? '',
    imageUrl: product.imageUrl,
    soldByWeight: product.soldByWeight,
    tags: product.tags.join(', '),
    groupName: product.group?.name ?? '',
  };
}

function quantityFields({ baseUnit, packageQty, packCount }: Quantity): Pick<ProductDraft, 'amount' | 'unit' | 'packs'> {
  const large = baseUnit !== 'un' && packageQty >= 1000;
  return {
    amount: String(large ? packageQty / 1000 : packageQty),
    unit: large ? (baseUnit === 'g' ? 'kg' : 'L') : baseUnit,
    packs: String(packCount),
  };
}

export function readQuantity(draft: ProductDraft): Quantity | null {
  const [baseUnit, factor] = UNITS[draft.unit];
  if (draft.soldByWeight) return { baseUnit, packageQty: baseUnit === 'un' ? 1 : 1000, packCount: 1 };
  if (!/^\d+([.,]\d+)?$/.test(draft.amount.trim()) || !/^\d+$/.test(draft.packs.trim())) return null;
  const packageQty = Number((Number(draft.amount.replace(',', '.')) * factor).toFixed(3));
  const packCount = Number(draft.packs);
  return packageQty > 0 && packCount > 0 ? { baseUnit, packageQty, packCount } : null;
}

export function splitTags(text: string): string[] {
  return text.split(',').map((tag) => tag.trim()).filter(Boolean);
}

export type ProductProblem = 'name' | 'quantity' | 'group';

export function findProductProblem(draft: ProductDraft): ProductProblem | null {
  if (!draft.name.trim()) return 'name';
  if (!readQuantity(draft)) return 'quantity';
  return draft.groupName.trim() ? null : 'group';
}

export function toProduct(draft: ProductDraft, initial: ProductDraft): Pick<SaveRequest, 'product' | 'groupName'> {
  const fields = (from: ProductDraft): ProductFields => ({
    name: from.name.trim(),
    brand: from.brand.trim() || null,
    imageUrl: from.imageUrl,
    ...(readQuantity(from) ?? { baseUnit: 'un', packageQty: 0, packCount: 0 }),
    soldByWeight: from.soldByWeight,
    tags: splitTags(from.tags),
  });
  const product = fields(draft);
  const before = fields(initial);
  const editedFields = (Object.keys(product) as (keyof ProductFields)[]).filter(
    (key) => JSON.stringify(product[key]) !== JSON.stringify(before[key]),
  );
  return { groupName: draft.groupName.trim(), product: { ...product, barcode: draft.barcode, editedFields } };
}

/** The price form, as typed. */
export interface PriceDraft {
  regular: string;
  promo: string;
  promoLabel: string;
  promoEndsAt: string;
  requiresLoyalty: boolean;
  deposit: string;
}

export const EMPTY_PRICE: PriceDraft = { regular: '', promo: '', promoLabel: '', promoEndsAt: '', requiresLoyalty: false, deposit: '' };

export type PriceProblem = 'regular' | 'store' | 'promo' | 'deposit';

export function findPriceProblem(draft: PriceDraft, storeId: string): PriceProblem | null {
  const regular = parseMoney(draft.regular);
  if (!regular) return 'regular';
  if (!storeId) return 'store';
  if (draft.promo.trim()) {
    const promo = parseMoney(draft.promo);
    if (!promo || promo > regular) return 'promo';
  }
  return draft.deposit.trim() && parseMoney(draft.deposit) === null ? 'deposit' : null;
}

export function toPrice(draft: PriceDraft, storeId: string): NonNullable<SaveRequest['price']> {
  const promo = parseMoney(draft.promo);
  return {
    storeId,
    regular: parseMoney(draft.regular)!,
    deposit: parseMoney(draft.deposit) ?? 0,
    requiresLoyalty: promo !== null && draft.requiresLoyalty,
    ...(promo !== null && { promo }),
    ...(draft.promoLabel.trim() && { promoLabel: draft.promoLabel.trim() }),
    ...(promo !== null && draft.promoEndsAt && { promoEndsAt: draft.promoEndsAt }),
  };
}

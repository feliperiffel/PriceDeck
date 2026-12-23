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

/** What is on the form, as typed. */
export interface Draft {
  productId: string;
  existing: boolean;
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
  storeId: string;
  regular: string;
  promo: string;
  promoLabel: string;
  promoEndsAt: string;
  requiresLoyalty: boolean;
  deposit: string;
  rating: number | null;
  note: string;
}

const EMPTY = {
  name: '', brand: '', imageUrl: null, amount: '', unit: 'g', packs: '1', soldByWeight: false, tags: '', groupName: '',
  regular: '', promo: '', promoLabel: '', promoEndsAt: '', requiresLoyalty: false, deposit: '', rating: null, note: '',
} as const;

export function emptyDraft(productId: string, storeId: string, barcode: string | null, name = ''): Draft {
  return { ...EMPTY, productId, storeId, barcode, name, existing: false };
}

export function withSourceData(draft: Draft, product: LookupProduct): Draft {
  return {
    ...draft,
    name: draft.name || (product.name ?? ''),
    brand: draft.brand || (product.brand ?? ''),
    imageUrl: draft.imageUrl ?? product.imageUrl ?? null,
    tags: draft.tags || product.tags.join(', '),
    ...(product.quantity && !draft.amount ? quantityFields(product.quantity) : {}),
  };
}

export function draftOf(product: ProductDetail, storeId: string, barcode: string | null): Draft {
  return {
    ...EMPTY,
    ...quantityFields(product),
    productId: product.id,
    existing: true,
    storeId,
    barcode: barcode ?? product.barcodes[0] ?? null,
    name: product.name,
    brand: product.brand ?? '',
    imageUrl: product.imageUrl,
    soldByWeight: product.soldByWeight,
    tags: product.tags.join(', '),
    groupName: product.group?.name ?? '',
    rating: product.myFeedback?.rating ?? null,
    note: product.myFeedback?.note ?? '',
  };
}

export function quantityFields({ baseUnit, packageQty, packCount }: Quantity): Pick<Draft, 'amount' | 'unit' | 'packs'> {
  const large = baseUnit !== 'un' && packageQty >= 1000;
  return {
    amount: String(large ? packageQty / 1000 : packageQty),
    unit: large ? (baseUnit === 'g' ? 'kg' : 'L') : baseUnit,
    packs: String(packCount),
  };
}

export function readQuantity(draft: Draft): Quantity | null {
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

export type Problem = 'name' | 'quantity' | 'group' | 'store' | 'regular' | 'promo' | 'deposit';

/** The first thing that stops the draft from being saved. */
export function findProblem(draft: Draft): Problem | null {
  if (!draft.name.trim()) return 'name';
  if (!readQuantity(draft)) return 'quantity';
  if (!draft.groupName.trim()) return 'group';
  const regular = parseMoney(draft.regular);
  if (draft.regular.trim() && !regular) return 'regular';
  if (regular && !draft.storeId) return 'store';
  if (draft.promo.trim()) {
    const promo = parseMoney(draft.promo);
    if (!promo || !regular || promo > regular) return 'promo';
  }
  if (draft.deposit.trim() && parseMoney(draft.deposit) === null) return 'deposit';
  return null;
}

export function toRequest(draft: Draft, initial: Draft): Omit<SaveRequest, 'opId' | 'observedAt'> {
  const fields = (from: Draft): ProductFields => ({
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
  const regular = parseMoney(draft.regular);
  const promo = parseMoney(draft.promo);
  const feedbackChanged = draft.rating !== initial.rating || draft.note.trim() !== initial.note.trim();
  return {
    productId: draft.productId,
    groupName: draft.groupName.trim(),
    product: { ...product, barcode: draft.barcode, editedFields },
    price: regular
      ? {
          storeId: draft.storeId,
          regular,
          deposit: parseMoney(draft.deposit) ?? 0,
          requiresLoyalty: promo !== null && draft.requiresLoyalty,
          ...(promo !== null && { promo }),
          ...(draft.promoLabel.trim() && { promoLabel: draft.promoLabel.trim() }),
          ...(promo !== null && draft.promoEndsAt && { promoEndsAt: draft.promoEndsAt }),
        }
      : undefined,
    feedback:
      draft.rating !== null && feedbackChanged
        ? { rating: draft.rating, ...(draft.note.trim() && { note: draft.note.trim() }) }
        : undefined,
  };
}

import type { BaseUnit, Quantity } from './quantity.ts';

export interface SourceProduct {
  externalId: string;
  url?: string;
  barcodes: string[];
  name?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  quantityText?: string;
  tags?: string[];
}

export type LookupStatus =
  | 'FOUND'
  | 'NOT_FOUND'
  | 'BLOCKED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'PARSE_FAILED';

export interface LookupStep {
  source: string;
  status: LookupStatus;
  cached: boolean;
  ms: number;
}

export interface LookupProduct {
  name?: string;
  brand?: string;
  imageUrl?: string;
  quantityText?: string;
  quantity?: Quantity;
  tags: string[];
  sources: string[];
}

export interface LookupResult {
  barcode: string;
  product: LookupProduct | null;
  /** Doubtful data from a source that needs confirmation. Never used unless a person accepts it. */
  suggestion: LookupProduct | null;
  /** Name and quantity are both known, so nothing has to be typed. */
  complete: boolean;
  steps: LookupStep[];
}

export interface Me {
  id: string;
  displayName: string;
  fromHomeAssistant: boolean;
  version: string;
}

export type CaptureMethod = 'live' | 'photo' | 'typed';

export interface DiagnosticEntry {
  barcode: string;
  method: CaptureMethod;
  name: string | null;
  quantityText: string | null;
  complete: boolean;
  sources: string[];
  scannedAt: string;
}

export interface Store {
  id: string;
  name: string;
  currency: string;
}

export interface Group {
  id: string;
  name: string;
  baseUnit: BaseUnit | null;
  productCount: number;
  tags: string[];
}

export interface PriceView {
  productId: string;
  productName: string;
  storeId: string;
  storeName: string;
  currency: string;
  /** In cents, already considering an active promotion. */
  price: number;
  /** In cents per g, ml or unit. */
  ppsu: number;
  baseUnit: BaseUnit;
  needsLoyalty: boolean;
  observedAt: string;
}

export interface ProductFields {
  name: string;
  brand: string | null;
  imageUrl: string | null;
  baseUnit: BaseUnit;
  packageQty: number;
  packCount: number;
  soldByWeight: boolean;
  tags: string[];
}

export interface ProductDetail extends ProductFields {
  id: string;
  barcodes: string[];
  group: { id: string; name: string } | null;
  avgRating: number | null;
  ratingCount: number;
  myFeedback: { rating: number; note: string | null } | null;
}

export interface ScanResult {
  barcode: string;
  /** Already registered: no source is asked. */
  existing: ProductDetail | null;
  lookup: LookupResult | null;
}

/**
 * Creates or changes a product, adds a price, adds a rating, or several of these at once.
 * Prices and ratings are history: they are sent alone and never rewrite the product.
 */
export interface SaveRequest {
  /** Sent again unchanged on a retry, so nothing is saved twice. */
  opId: string;
  productId: string;
  observedAt: string;
  /** Required for a new product. Always sent together with groupName. */
  product?: ProductFields & { barcode: string | null; editedFields: string[] };
  groupName?: string;
  price?: {
    storeId: string;
    regular: number;
    promo?: number;
    promoLabel?: string;
    promoEndsAt?: string;
    requiresLoyalty: boolean;
    deposit: number;
  };
  feedback?: { rating: number; note?: string };
}

/** A product and how it compares with its group. */
export interface ProductView {
  product: ProductDetail;
  /** Current prices in the product's group, best first. */
  groupPrices: PriceView[];
}

export type SaveError = 'UNIT_MISMATCH' | 'BARCODE_IN_USE' | 'INVALID';

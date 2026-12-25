import type { ListOp } from './list.ts';
import type { BaseUnit, Quantity } from './quantity.ts';
import type { SourceConfig, SourceFieldMap, SourceValue } from './sources.ts';

export interface SourceProduct {
  externalId: string;
  url?: string;
  barcodes: string[];
  name?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  quantityText?: string;
  /** Already measured, when the source is another PriceDeck. */
  quantity?: Quantity;
  groupName?: string;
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
  groupName?: string;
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
  description: string | null;
  imageUrl: string | null;
}

/** What a person writes about a group. */
export interface GroupFields {
  name: string;
  description: string | null;
  imageUrl: string | null;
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
  avgRating: number | null;
  ratingCount: number;
}

/** A price in a comparison, with what is needed to recognise the product. */
export interface GroupPrice extends PriceView {
  imageUrl: string | null;
  packageQty: number;
  packCount: number;
}

/** A group in the shopping list. */
export interface ListItem {
  /** Null when it was added without a connection and the server does not know it yet. */
  groupId: string | null;
  name: string;
  /** The photo of the group itself, if it has one. */
  imageUrl: string | null;
  productCount: number;
  checked: boolean;
  checkedBy: string | null;
  /** Current prices, best first. */
  prices: GroupPrice[];
}

export interface ListRequest {
  opId: string;
  /** How long ago the person did it. Phones do not agree on the time, so a date would not do. */
  ageMs: number;
  op: ListOp;
}

/** A search result: the product and its best current price. */
export interface ProductSummary {
  id: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  baseUnit: BaseUnit;
  packageQty: number;
  packCount: number;
  groupName: string | null;
  avgRating: number | null;
  ratingCount: number;
  /** The most recent note from anyone. */
  note: string | null;
  /** One of its barcodes is also claimed by another product. */
  hasDuplicate: boolean;
  best: PriceView | null;
}

/** A group and its best current price. */
export interface GroupSummary {
  id: string;
  name: string;
  imageUrl: string | null;
  productCount: number;
  best: PriceView | null;
}

/** Something the person looked up. For an unregistered barcode there is only what the sources said. */
export type RecentItem =
  | { kind: 'product'; product: ProductSummary }
  | { kind: 'group'; group: GroupSummary }
  | { kind: 'unknown'; barcode: string; name: string | null; imageUrl: string | null };

export type RecentRequest = { barcode: string } | { productId: string } | { groupId: string };

export interface PriceEntry {
  id: string;
  storeName: string;
  currency: string;
  regular: number;
  promo: number | null;
  promoLabel: string | null;
  promoEndsAt: string | null;
  requiresLoyalty: boolean;
  deposit: number;
  /** In cents per g, ml or unit, with the quantity the package had then. */
  ppsu: number;
  observedAt: string;
  /** Null when it was read automatically. */
  userName: string | null;
}

export interface RatingEntry {
  id: string;
  userName: string;
  rating: number;
  note: string | null;
  recordedAt: string;
  /** The latest of this person. Only these count in the average. */
  isCurrent: boolean;
}

export interface GroupView extends GroupFields {
  id: string;
  productCount: number;
  /** Current prices, best first. */
  prices: GroupPrice[];
  withoutPrice: { id: string; name: string }[];
  friendPrices: FriendPrice[];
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
  /** Barcodes disputed with another product. */
  duplicates: { barcode: string; other: { id: string; name: string } }[];
}

/** A barcode that belongs to one product and was also read for another one. */
export interface BarcodeConflict {
  id: string;
  barcode: string;
  owner: ProductSummary;
  other: ProductSummary;
  createdAt: string;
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
  /** The barcodes replace the ones saved before. */
  product?: ProductFields & {
    barcodes: string[];
    editedFields: string[];
    /** Read for this product, but they belong to another one. They are reported and not saved here. */
    claimedBarcodes?: string[];
  };
  groupName?: string;
  /** Either a known store or the name of a new one. */
  price?: {
    storeId?: string;
    newStore?: string;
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
  groupPrices: GroupPrice[];
}

export interface ProductHistory extends ProductView {
  /** Newest first. */
  history: PriceEntry[];
  /** Every rating, newest first. */
  ratings: RatingEntry[];
  /** For the whole group of the product. */
  friendPrices: FriendPrice[];
}

/** Where products are looked up. config is null for the ones that come with the app. */
export interface LookupSource {
  id: string;
  name: string;
  isActive: boolean;
  needsConfirmation: boolean;
  config: SourceConfig | null;
  /** What a friend sent. It is managed with the friend. */
  isFriend: boolean;
  /** The key itself never leaves the server. */
  hasKey: boolean;
}

export interface SourceList {
  /** In the order they are asked. */
  lookups: LookupSource[];
  stores: { id: string; name: string; isActive: boolean; prices: number }[];
}

export interface SourceSave {
  name: string;
  needsConfirmation: boolean;
  config: SourceConfig;
  /** Absent to keep the saved one, and empty to erase it. */
  key?: string;
}

export interface SourceTestRequest {
  id: string;
  barcode: string;
  config: SourceConfig;
  key?: string;
}

export interface SourceTest {
  status: LookupStatus;
  /** Everything the source answered. */
  values: SourceValue[];
  guess: SourceFieldMap;
  /** With the fields chosen so far. */
  product: SourceProduct | null;
}

/** A price that a friend sent, for comparison only. */
export interface FriendPrice {
  friendName: string;
  productName: string;
  storeName: string;
  currency: string;
  price: number;
  /** In cents per g, ml or unit. */
  ppsu: number;
  baseUnit: BaseUnit;
  needsLoyalty: boolean;
  /** Only the day. */
  observedOn: string;
}

export interface Friend {
  id: string;
  name: string;
  /** Both people compared the safety number. Nothing is exchanged before that. */
  isVerified: boolean;
  safetyNumber: string;
  showPrices: boolean;
  /** When the last file received was made. */
  receivedAt: string | null;
  /** How many products came in it. */
  products: number;
}

export interface FriendList {
  /** The public code of this PriceDeck. */
  code: string;
  friends: Friend[];
}

/** What came in a file. */
export interface FriendReceipt {
  friendId: string;
  friendName: string;
  products: number;
  prices: number;
}

/** A table of the database, or a view, which is calculated from the tables. */
export interface DataTable {
  name: string;
  isView: boolean;
  rows: number;
}

export interface DataPage {
  columns: string[];
  rows: (string | number | null)[][];
  /** Rows found, in all pages. */
  total: number;
  pageSize: number;
}

export type SaveError = 'UNIT_MISMATCH' | 'BARCODE_IN_USE' | 'GROUP_EXISTS' | 'GROUP_IN_USE' | 'NAME_IN_USE' | 'BAD_ADDRESS' | 'BAD_CODE' | 'OWN_CODE' | 'FRIEND_EXISTS' | 'NOT_VERIFIED' | 'BAD_FILE' | 'UNKNOWN_SENDER' | 'OLD_FILE' | 'NOT_FOUND' | 'INVALID';

import type { Quantity } from './quantity.ts';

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
  /** True when the data came from a source that must be confirmed by a person. */
  needsConfirmation: boolean;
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

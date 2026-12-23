import type { LookupStatus, SourceProduct } from '../../shared/types.ts';

export type ConnectorErrorKind = Exclude<LookupStatus, 'FOUND' | 'NOT_FOUND'>;

export class ConnectorError extends Error {
  readonly kind: ConnectorErrorKind;
  constructor(kind: ConnectorErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** A connector only reads from its source. It never writes to the database or converts units. */
export interface SourceConnector {
  key: string;
  minRequestIntervalMs: number;
  lookupByBarcode?(barcode: string): Promise<SourceProduct | null>;
}

export type Fetch = typeof fetch;

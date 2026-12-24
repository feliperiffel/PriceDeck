import type {
  CaptureMethod, DataPage, DataTable, DiagnosticEntry, Group, GroupView, LookupResult, Me, ProductHistory, ProductSummary, ProductView, RecentItem,
  RecentRequest, SaveRequest, ScanResult, Store,
} from '../shared/types.ts';

/** code is the error sent by the server, or null when it could not be reached. */
export class ApiError extends Error {
  readonly code: string | null;
  constructor(code: string | null) {
    super(code ?? 'No connection');
    this.code = code;
  }
}

/** Paths are relative because ingress adds a prefix to the address. */
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`./api/${path}`, init);
  } catch {
    throw new ApiError(null);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? null);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return call<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export interface DataQuery {
  search: string;
  sort?: string;
  descending?: boolean;
}

function dataParams({ search, sort, descending }: DataQuery): string {
  return new URLSearchParams({ search, ...(sort && { sort, descending: String(!!descending) }) }).toString();
}

export function dataCsvUrl(table: string, query: DataQuery): string {
  return `./api/data/${table}/csv?${dataParams(query)}`;
}

export const api = {
  me: () => call<Me>('me'),
  stores: () => call<Store[]>('stores'),
  groups: () => call<Group[]>('groups'),
  scan: (barcode: string) => call<ScanResult>(`scan/${barcode}`),
  search: (text: string) => call<ProductSummary[]>(`products?q=${encodeURIComponent(text)}`),
  recent: () => call<RecentItem[]>('recent'),
  addRecent: (item: RecentRequest) => post<RecentItem[]>('recent', item),
  history: (id: string) => call<ProductHistory>(`products/${id}/history`),
  group: (id: string) => call<GroupView>(`groups/${id}`),
  deletePrice: (id: string) => call<void>(`prices/${id}`, { method: 'DELETE' }),
  product: (id: string) => call<ProductView>(`products/${id}`),
  /** Returns the address of the photo. */
  addPhoto: async (jpeg: Blob) =>
    (await call<{ url: string }>('photos', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg })).url,
  dataTables: () => call<DataTable[]>('data'),
  dataPage: (table: string, query: DataQuery, page: number) => call<DataPage>(`data/${table}?${dataParams(query)}&page=${page}`),
  save: (request: SaveRequest) => post<ProductView>('save', request),
  diagnostics: () => call<DiagnosticEntry[]>('diagnostics'),
  clearDiagnostics: () => call<void>('diagnostics', { method: 'DELETE' }),
  check: (barcode: string, method: CaptureMethod) => post<LookupResult>('diagnostics', { barcode, method }),
};

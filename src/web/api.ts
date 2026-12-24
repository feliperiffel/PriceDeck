import type {
  CaptureMethod, DiagnosticEntry, Group, GroupView, LookupResult, Me, ProductHistory, ProductSummary, ProductView, RecentItem,
  SaveRequest, ScanResult, Store,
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

export const api = {
  me: () => call<Me>('me'),
  stores: () => call<Store[]>('stores'),
  groups: () => call<Group[]>('groups'),
  scan: (barcode: string) => call<ScanResult>(`scan/${barcode}`),
  search: (text: string) => call<ProductSummary[]>(`products?q=${encodeURIComponent(text)}`),
  recent: () => call<RecentItem[]>('recent'),
  addRecent: (item: { barcode: string } | { productId: string }) => post<RecentItem[]>('recent', item),
  history: (id: string) => call<ProductHistory>(`products/${id}/history`),
  group: (id: string) => call<GroupView>(`groups/${id}`),
  deletePrice: (id: string) => call<void>(`prices/${id}`, { method: 'DELETE' }),
  product: (id: string) => call<ProductView>(`products/${id}`),
  save: (request: SaveRequest) => post<ProductView>('save', request),
  diagnostics: () => call<DiagnosticEntry[]>('diagnostics'),
  clearDiagnostics: () => call<void>('diagnostics', { method: 'DELETE' }),
  check: (barcode: string, method: CaptureMethod) => post<LookupResult>('diagnostics', { barcode, method }),
};

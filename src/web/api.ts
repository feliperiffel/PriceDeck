import type {
  BarcodeConflict, CaptureMethod, DataPage, DataTable, DiagnosticEntry, FriendList, FriendReceipt, Group, GroupFields, GroupView, ListItem, ListRequest, LookupResult, Me, ProductHistory, ProductSummary, ProductView, RecentItem,
  RecentRequest, SaveRequest, ScanResult, SourceList, SourceSave, SourceTest, SourceTestRequest, Store,
} from '../shared/types.ts';
import { apiBase } from './database.ts';

/** code is the error sent by the server, or null when it could not be reached. */
export class ApiError extends Error {
  readonly code: string | null;
  /** The HTTP status, or null when there was no answer. */
  readonly status: number | null;
  constructor(code: string | null, status: number | null = null) {
    super(code ?? 'No connection');
    this.code = code;
    this.status = status;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiBase + path, init);
  } catch {
    throw new ApiError(null);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? null, response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function post<T>(path: string, body: unknown, signal?: AbortSignal, method = 'POST'): Promise<T> {
  return call<T>(path, {
    signal,
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** With a weak signal a request may never end. Older browsers do not have this and just wait. */
function listTimeout(): AbortSignal | undefined {
  return AbortSignal.timeout?.(10_000);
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
  return `${apiBase}data/${table}/csv?${dataParams(query)}`;
}

export function friendFileUrl(id: string): string {
  return `${apiBase}friends/${id}/file`;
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
  saveGroup: (id: string, group: GroupFields) => post<GroupView>(`groups/${id}`, group, undefined, 'PUT'),
  deleteGroup: (id: string) => call<void>(`groups/${id}`, { method: 'DELETE' }),
  conflicts: () => call<BarcodeConflict[]>('conflicts'),
  /** Leaves the barcode only with this product. Returns what is still open. */
  resolveConflict: (id: string, productId: string) => post<BarcodeConflict[]>(`conflicts/${id}`, { productId }),
  sources: () => call<SourceList>('sources'),
  saveSource: (id: string, source: SourceSave) => post<SourceList>(`sources/${id}`, source, undefined, 'PUT'),
  changeSource: (id: string, values: { isActive?: boolean; needsConfirmation?: boolean; name?: string }) =>
    post<SourceList>(`sources/${id}`, values, undefined, 'PATCH'),
  orderSources: (ids: string[]) => post<SourceList>('sources/order', { ids }),
  deleteSource: (id: string) => call<SourceList>(`sources/${id}`, { method: 'DELETE' }),
  testSource: (request: SourceTestRequest) => post<SourceTest>('sources/test', request),
  friends: () => call<FriendList>('friends'),
  addFriend: (id: string, name: string, code: string) => post<FriendList>(`friends/${id}`, { name, code }, undefined, 'PUT'),
  changeFriend: (id: string, values: { isVerified?: boolean; showPrices?: boolean }) => post<FriendList>(`friends/${id}`, values, undefined, 'PATCH'),
  removeFriend: (id: string) => call<FriendList>(`friends/${id}`, { method: 'DELETE' }),
  receiveFriendFile: (file: Blob) =>
    call<FriendReceipt>('friends/file', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }),
  deletePrice: (id: string) => call<void>(`prices/${id}`, { method: 'DELETE' }),
  product: (id: string) => call<ProductView>(`products/${id}`),
  /** For a product or a group. Returns the address of the photo. */
  addPhoto: async (ownerId: string, jpeg: Blob) =>
    (await call<{ url: string }>(`photos/${ownerId}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg })).url,
  list: () => call<ListItem[]>('list', { signal: listTimeout() }),
  changeList: (request: ListRequest) => post<ListItem[]>('list', request, listTimeout()),
  /** Erases the database in use. Its name is sent so a mistake cannot erase the other one. */
  resetData: (database: 'real' | 'test') => post<void>('data/reset', { database }),
  /** Replaces the test database with a copy of the real one. */
  copyRealData: () => post<void>('data/copy', {}),
  dataTables: () => call<DataTable[]>('data'),
  dataPage: (table: string, query: DataQuery, page: number) => call<DataPage>(`data/${table}?${dataParams(query)}&page=${page}`),
  save: (request: SaveRequest) => post<ProductView>('save', request),
  diagnostics: () => call<DiagnosticEntry[]>('diagnostics'),
  clearDiagnostics: () => call<void>('diagnostics', { method: 'DELETE' }),
  check: (barcode: string, method: CaptureMethod) => post<LookupResult>('diagnostics', { barcode, method }),
};

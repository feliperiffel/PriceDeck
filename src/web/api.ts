import type { CaptureMethod, DiagnosticEntry, LookupResult, Me } from '../shared/types.ts';

/** Paths are relative because ingress adds a prefix to the address. */
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`./api/${path}`, init);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  me: () => call<Me>('me'),
  diagnostics: () => call<DiagnosticEntry[]>('diagnostics'),
  clearDiagnostics: () => call<void>('diagnostics', { method: 'DELETE' }),
  check: (barcode: string, method: CaptureMethod) =>
    call<LookupResult>('diagnostics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ barcode, method }),
    }),
};

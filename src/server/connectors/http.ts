import { VERSION } from '../../shared/version.ts';
import { ConnectorError, type Fetch } from './types.ts';

const TIMEOUT_MS = 8000;

/** Fetches JSON, translating every failure to a ConnectorError. A 404 returns null. */
export async function getJson(
  fetcher: Fetch,
  url: string,
  { headers, redirect = 'follow' }: { headers?: Record<string, string>; redirect?: 'follow' | 'manual' } = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { 'User-Agent': `PriceDeck/${VERSION}`, Accept: 'application/json', ...headers },
      redirect,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new ConnectorError('UNAVAILABLE', String(error));
  }
  if (response.status === 404) return null;
  if (response.status === 429) throw new ConnectorError('RATE_LIMITED', 'HTTP 429');
  if (response.status === 401 || response.status === 403) throw new ConnectorError('BLOCKED', `HTTP ${response.status}`);
  if (!response.ok) throw new ConnectorError('UNAVAILABLE', `HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new ConnectorError('PARSE_FAILED', 'Response is not valid JSON');
  }
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function httpsUrl(value: unknown): string | undefined {
  const url = text(value);
  return url?.startsWith('https://') ? url : undefined;
}

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Which database this device uses. The test one lets a person try things without touching the real data. */
const KEY = 'pricedeck.database';

export const isTest = readChoice();
/** Relative, because ingress adds a prefix to the address. */
export const apiBase = isTest ? './test/api/' : './api/';
export const databaseName = isTest ? 'test' : 'real';

function readChoice(): boolean {
  try {
    return localStorage.getItem(KEY) === 'test';
  } catch {
    return false;
  }
}

export function switchDatabase(toTest: boolean): void {
  try {
    if (toTest) localStorage.setItem(KEY, 'test');
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
  // Nothing loaded from one database can stay on the screen of the other.
  window.location.reload();
}

/** Photos kept by PriceDeck have an address inside the database in use. */
export function photoUrl(url: string): string {
  return url.startsWith('api/') ? apiBase + url.slice('api/'.length) : url;
}

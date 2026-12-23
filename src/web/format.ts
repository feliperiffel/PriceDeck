import { locale } from './i18n.ts';

const OLD_PRICE_DAYS = 30;

export function formatDate(iso: string): string {
  // A date without time means that day here, not midnight in UTC.
  const date = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function isOldPrice(observedAt: string): boolean {
  return Date.now() - Date.parse(observedAt) > OLD_PRICE_DAYS * 24 * 60 * 60 * 1000;
}

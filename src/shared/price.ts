import type { BaseUnit } from './quantity.ts';

/** Reads "1.15", "1,15" or "€1.15" as cents. Null when it is not a price. */
export function parseMoney(text: string): number | null {
  const match = /^[€£$]?\s*(\d{1,6})(?:[.,](\d{1,2}))?\s*€?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function formatMoney(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

const DISPLAY: Record<BaseUnit, [factor: number, label: string]> = {
  g: [1000, 'kg'],
  ml: [1000, 'L'],
  un: [1, 'un'],
};

/** Prices are compared per g, ml or unit, but shown per kg, L or unit. */
export function formatPpsu(centsPerUnit: number, unit: BaseUnit, currency: string, locale: string): string {
  const [factor, label] = DISPLAY[unit];
  const value = (centsPerUnit * factor) / 100;
  const digits = value > 0 && value < 0.1 ? 4 : 2;
  const money = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
  return `${money}/${label}`;
}

export function formatQuantity(packageQty: number, packCount: number, unit: BaseUnit, locale: string): string {
  const large = unit !== 'un' && packageQty >= 1000;
  const value = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(large ? packageQty / 1000 : packageQty);
  const size = `${value} ${large ? DISPLAY[unit][1] : unit}`;
  return packCount > 1 ? `${packCount} × ${size}` : size;
}

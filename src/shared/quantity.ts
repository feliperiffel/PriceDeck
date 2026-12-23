export type BaseUnit = 'g' | 'ml' | 'un';

export interface Quantity {
  baseUnit: BaseUnit;
  packageQty: number;
  packCount: number;
}

const UNITS: Record<string, [BaseUnit, number]> = {
  mg: ['g', 0.001],
  g: ['g', 1],
  gr: ['g', 1],
  gram: ['g', 1],
  grams: ['g', 1],
  kg: ['g', 1000],
  ml: ['ml', 1],
  cl: ['ml', 10],
  dl: ['ml', 100],
  l: ['ml', 1000],
  lt: ['ml', 1000],
  litre: ['ml', 1000],
  litres: ['ml', 1000],
  liter: ['ml', 1000],
  liters: ['ml', 1000],
  un: ['un', 1],
  unit: ['un', 1],
  units: ['un', 1],
  pc: ['un', 1],
  pcs: ['un', 1],
  piece: ['un', 1],
  pieces: ['un', 1],
  rolls: ['un', 1],
  tablets: ['un', 1],
  capsules: ['un', 1],
  bags: ['un', 1],
};

const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const UNIT = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
const PATTERN = new RegExp(
  String.raw`(?:(?<![\d.,])(\d+)\s*[x×*]\s*)?(?<![\d.,])(${NUMBER})\s*(${UNIT})(?![a-z])(?:\s*[x×*]\s*(\d+)(?![\d.,]))?`,
  'i',
);

/** Converts text such as "6 x 330ml" or "1,5 L" to g, ml or un. Null when unclear. */
export function parseQuantity(text: string | undefined | null): Quantity | null {
  const match = text?.match(PATTERN);
  if (!match) return null;
  const [baseUnit, factor] = UNITS[match[3]!.toLowerCase()]!;
  const value = parseNumber(match[2]!, factor);
  const packCount = Number(match[1] ?? match[4] ?? 1);
  const packageQty = Number((value * factor).toFixed(3));
  if (!(packageQty > 0) || !(packCount > 0)) return null;
  return { baseUnit, packageQty, packCount };
}

function parseNumber(text: string, factor: number): number {
  // "1,000 ml" is a thousand, but "0,500 kg" and "1,125 L" are decimals.
  if (factor <= 1 && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(text)) return Number(text.replace(/[.,]/g, ''));
  return Number(text.replace(',', '.'));
}

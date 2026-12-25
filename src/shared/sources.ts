/** What PriceDeck wants to know about a product, and where a source says it. */
export const SOURCE_FIELDS = ['name', 'brand', 'quantity', 'unit', 'image', 'tags'] as const;
export type SourceField = (typeof SOURCE_FIELDS)[number];

/** The place of each field in the answer, such as "items.0.title". */
export type SourceFieldMap = Partial<Record<SourceField, string>>;

/** A source added by a person: an address that answers a barcode with JSON. */
export interface SourceConfig {
  /** Contains {barcode} or {gtin14}, and may contain {key}. */
  url: string;
  headerName: string;
  /** May contain {key}, such as "Bearer {key}". */
  headerValue: string;
  fields: SourceFieldMap;
  secondsBetween: number;
}

/** One value in the answer of a source. */
export interface SourceValue {
  path: string;
  value: string;
}

const MAX_VALUES = 300;
const MAX_LENGTH = 300;

/** Every value in the answer, so a person can point at the ones that matter. */
export function listValues(answer: unknown): SourceValue[] {
  const values: SourceValue[] = [];
  const visit = (value: unknown, path: string[]) => {
    if (values.length >= MAX_VALUES || value === null || value === undefined) return;
    if (typeof value !== 'object') {
      const text = String(value).trim();
      if (text) values.push({ path: path.join('.'), value: text.slice(0, MAX_LENGTH) });
      return;
    }
    // A list of words, such as tags, is also offered as a whole.
    if (isTextList(value) && path.length) values.push({ path: path.join('.'), value: value.join(', ').slice(0, MAX_LENGTH) });
    for (const [key, child] of Object.entries(value)) {
      if (!key.includes('.')) visit(child, [...path, key]);
    }
  };
  visit(answer, []);
  return values;
}

export function readPath(answer: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  let value = answer;
  for (const key of path.split('.')) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** Text or a number. From a list, the first one. */
export function readText(answer: unknown, path: string | undefined): string | undefined {
  const found = readPath(answer, path);
  const value = Array.isArray(found) ? found[0] : found;
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  return String(value).trim() || undefined;
}

export function readList(answer: unknown, path: string | undefined): string[] {
  const value = readPath(answer, path);
  const words = isTextList(value) ? value : typeof value === 'string' ? value.split(/[,>]/) : [];
  return words.map((word) => word.trim().toLowerCase()).filter(Boolean).slice(0, 40);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === 'string');
}

/** Names that sources usually give to each field, best first. */
const USUAL: Record<SourceField, RegExp[]> = {
  name: [/^(product_?)?(name|title)$/i, /(name|title)$/i],
  brand: [/^brands?(_?name)?$/i],
  quantity: [/^(quantity|size|net_?(weight|content)|contents?)$/i, /(quantity|size)$/i],
  unit: [/unit$/i],
  image: [/^images?(_?url)?$/i, /image|photo/i],
  tags: [/^(categories|tags)$/i, /^category(_?name)?$/i],
};

/** A first guess, to be confirmed by a person. */
export function guessFields(values: SourceValue[]): SourceFieldMap {
  const fields: SourceFieldMap = {};
  for (const field of SOURCE_FIELDS) {
    for (const usual of USUAL[field]) {
      const found = values.find(({ path, value }) => {
        const key = path.split('.').filter((part) => !/^\d+$/.test(part)).at(-1) ?? '';
        return usual.test(key) && (field !== 'image' || value.startsWith('https://'));
      });
      if (!found) continue;
      fields[field] = found.path;
      break;
    }
  }
  // A unit only makes sense next to an amount without one.
  const quantity = values.find((entry) => entry.path === fields.quantity)?.value;
  if (!quantity || !/^[\d.,]+$/.test(quantity)) delete fields.unit;
  return fields;
}

import { getJson, httpsUrl, record, text } from './http.ts';
import { ConnectorError, type Fetch, type SourceConnector } from './types.ts';

const FIELDS = [
  'code', 'product_name', 'product_name_en', 'generic_name', 'brands', 'quantity',
  'product_quantity', 'product_quantity_unit', 'image_front_small_url', 'categories_tags',
].join(',');

/** Open Food, Beauty, Products and Pet Food Facts: product_type=all covers the four bases. */
export function openFacts(fetcher: Fetch): SourceConnector {
  return {
    key: 'open-facts',
    minRequestIntervalMs: 700, // documented limit: 100 product reads per minute
    async lookupByBarcode(barcode) {
      const url = `https://world.openfoodfacts.org/api/v2/product/${barcode}?product_type=all&fields=${FIELDS}`;
      const body = await getJson(fetcher, url);
      if (body === null) return null;
      const root = record(body);
      if (!root || !('status' in root)) throw new ConnectorError('PARSE_FAILED', 'Unexpected response');
      const product = record(root['product']);
      if (root['status'] !== 1 || !product) return null;
      const amount = Number(product['product_quantity']);
      const unit = text(product['product_quantity_unit']);
      return {
        externalId: barcode,
        url: `https://world.openfoodfacts.org/product/${barcode}`,
        barcodes: [barcode],
        name: text(product['product_name_en']) ?? text(product['product_name']),
        brand: text(product['brands'])?.split(',')[0]?.trim(),
        description: text(product['generic_name']),
        imageUrl: httpsUrl(product['image_front_small_url']),
        quantityText: text(product['quantity']) ?? (amount > 0 && unit ? `${amount} ${unit}` : undefined),
        tags: englishTags(product['categories_tags']),
      };
    },
  };
}

function englishTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((tag): tag is string => typeof tag === 'string' && tag.startsWith('en:'))
    .map((tag) => tag.slice(3).replaceAll('-', ' '));
}

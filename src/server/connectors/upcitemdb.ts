import { getJson, httpsUrl, record, text } from './http.ts';
import { ConnectorError, type Fetch, type SourceConnector } from './types.ts';

/** Free tier: about 100 requests a day. The data is often wrong, so it needs confirmation. */
export function upcItemDb(fetcher: Fetch): SourceConnector {
  return {
    key: 'upcitemdb',
    minRequestIntervalMs: 10_000,
    async lookupByBarcode(barcode) {
      const body = await getJson(fetcher, `https://api.upcitemdb.com/prod/trial/lookup?upc=${barcode}`);
      if (body === null) return null;
      const items = record(body)?.['items'];
      if (!Array.isArray(items)) throw new ConnectorError('PARSE_FAILED', 'Unexpected response');
      const item = record(items[0]);
      if (!item) return null;
      return {
        externalId: barcode,
        barcodes: [barcode],
        name: text(item['title']),
        brand: text(item['brand']),
        description: text(item['description']),
        imageUrl: Array.isArray(item['images']) ? item['images'].map(httpsUrl).find(Boolean) : undefined,
        quantityText: text(item['size']),
      };
    },
  };
}

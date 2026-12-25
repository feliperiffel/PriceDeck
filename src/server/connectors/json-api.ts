import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { readList, readText, type SourceConfig } from '../../shared/sources.ts';
import type { SourceProduct } from '../../shared/types.ts';
import { getJson, httpsUrl } from './http.ts';
import { ConnectorError, type Fetch, type SourceConnector } from './types.ts';

/** The value of sources.connector for the ones added by a person. */
export const JSON_API = 'json-api';

/** The key is kept apart, because it never goes back to the page. */
export type StoredConfig = SourceConfig & { key?: string };
export type Resolve = (host: string) => Promise<string[]>;

const resolveHost: Resolve = async (host) => (await lookup(host, { all: true })).map((entry) => entry.address);

/** Addresses inside a home or a computer. A source must never reach them. */
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');

function isPrivate(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  return PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

/** Only a public site, by name and with HTTPS. The barcode and the key cannot choose the site. */
export function isAllowedAddress(url: string): boolean {
  if (!/\{(barcode|gtin14)\}/.test(url)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname;
  return (
    parsed.protocol === 'https:' && !parsed.port && !parsed.username && !parsed.password &&
    /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(host) && !/\.(local|localhost|internal|lan|home|arpa)$/i.test(host)
  );
}

export async function askJsonApi(fetcher: Fetch, config: StoredConfig, barcode: string, resolve: Resolve = resolveHost): Promise<unknown> {
  if (!isAllowedAddress(config.url)) throw new ConnectorError('BLOCKED', 'Address not allowed');
  const url = config.url
    .replaceAll('{barcode}', barcode)
    .replaceAll('{gtin14}', barcode.padStart(14, '0'))
    .replaceAll('{key}', encodeURIComponent(config.key ?? ''));
  const addresses = await resolve(new URL(url).hostname).catch(() => {
    throw new ConnectorError('UNAVAILABLE', 'Unknown host');
  });
  if (!addresses.length || addresses.some(isPrivate)) throw new ConnectorError('BLOCKED', 'Address not allowed');
  const headers = config.headerName ? { [config.headerName]: config.headerValue.replaceAll('{key}', config.key ?? '') } : {};
  // Following a redirect could send the key to another site, or lead inside the home.
  return getJson(fetcher, url, { headers, redirect: 'manual' });
}

/** Null when the answer has no name: that is how most sources say they do not know the product. */
export function toSourceProduct(answer: unknown, { fields }: SourceConfig, barcode: string): SourceProduct | null {
  const name = readText(answer, fields.name);
  if (!name) return null;
  const amount = readText(answer, fields.quantity);
  const unit = readText(answer, fields.unit);
  return {
    externalId: barcode,
    barcodes: [barcode],
    name: name.slice(0, 200),
    brand: readText(answer, fields.brand)?.slice(0, 200),
    quantityText: amount && unit ? `${amount} ${unit}` : amount,
    imageUrl: httpsUrl(readText(answer, fields.image)),
    tags: readList(answer, fields.tags),
  };
}

export function jsonApi(fetcher: Fetch, slug: string, config: StoredConfig, resolve?: Resolve): SourceConnector {
  return {
    key: slug,
    minRequestIntervalMs: config.secondsBetween * 1000,
    lookupByBarcode: async (barcode) => toSourceProduct(await askJsonApi(fetcher, config, barcode, resolve), config, barcode),
  };
}

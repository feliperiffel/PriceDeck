import Fastify, { LogController, type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { normalizeBarcode } from '../shared/barcode.ts';
import type { CaptureMethod, DiagnosticEntry, Me, SaveRequest, RecentRequest, ScanResult } from '../shared/types.ts';
import { VERSION } from '../shared/version.ts';
import { CatalogError, CatalogService } from './catalog.ts';
import type { Db } from './db.ts';
import { DataService, type DataQuery } from './data.ts';
import type { LookupService } from './lookup.ts';
import { isJpeg, PhotoService } from './photos.ts';
import { RecentService } from './recent.ts';
import { saveSchema } from './save-schema.ts';
import { currentUser } from './users.ts';

/** The only address Home Assistant uses to reach an app through ingress. */
const INGRESS_IP = '172.30.32.2';
const DIAGNOSTIC = 'diagnostic';
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: blob: data:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join('; ');

export interface AppOptions {
  db: Db;
  lookup: LookupService;
  webRoot?: string;
  /** Accept any client. Only for development on this computer. */
  allowAnyClient: boolean;
  logger?: boolean;
}

export function buildApp({ db, lookup, webRoot, allowAnyClient, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: 64 * 1024, logController: new LogController({ disableRequestLogging: true }) });

  app.addHook('onError', async (request, _reply, error) => {
    if ((error.statusCode ?? 500) >= 500) app.log.error({ err: error, url: request.url }, 'Request failed');
  });

  app.addHook('onRequest', async (request, reply) => {
    const ip = request.socket.remoteAddress?.replace('::ffff:', '');
    if (!allowAnyClient && ip !== INGRESS_IP) return reply.code(403).send({ error: 'FORBIDDEN' });
    // Without this, browsers guess how long to keep the page and may show an old version after an update.
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  app.get('/api/me', async (request): Promise<Me> => ({ ...currentUser(db, request.headers), version: VERSION }));

  const catalog = new CatalogService(db);

  app.get<{ Params: { barcode: string } }>('/api/scan/:barcode', async (request, reply) => {
    const barcode = normalizeBarcode(request.params.barcode);
    if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
    const existing = catalog.findByBarcode(barcode, currentUser(db, request.headers).id);
    const result: ScanResult = { barcode, existing, lookup: existing ? null : await lookup.lookup(barcode) };
    return result;
  });

  const recent = new RecentService(db, catalog);

  app.get('/api/recent', async (request) => recent.list(currentUser(db, request.headers).id));

  app.post<{ Body: RecentRequest }>(
    '/api/recent',
    {
      schema: {
        body: {
          type: 'object',
          properties: { barcode: { type: 'string', maxLength: 32 }, productId: { type: 'string', maxLength: 64 }, groupId: { type: 'string', maxLength: 64 } },
          oneOf: [{ required: ['barcode'] }, { required: ['productId'] }, { required: ['groupId'] }],
        },
      },
    },
    async (request, reply) => {
      const userId = currentUser(db, request.headers).id;
      const item = request.body;
      if ('productId' in item) {
        if (!catalog.product(item.productId, userId)) return reply.code(404).send({ error: 'NOT_FOUND' });
        recent.addProduct(userId, item.productId);
      } else if ('groupId' in item) {
        if (!catalog.groupSummary(item.groupId)) return reply.code(404).send({ error: 'NOT_FOUND' });
        recent.addGroup(userId, item.groupId);
      } else {
        const barcode = normalizeBarcode(item.barcode);
        if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
        const existing = catalog.findByBarcode(barcode, userId);
        if (existing) recent.addProduct(userId, existing.id);
        else recent.addUnknown(userId, barcode, await lookup.lookup(barcode));
      }
      return recent.list(userId);
    },
  );

  app.get('/api/stores', async () => catalog.stores());
  app.get('/api/groups', async () => catalog.groups());

  app.get<{ Querystring: { q?: string } }>('/api/products', async (request) =>
    catalog.search(String(request.query.q ?? '').slice(0, 100)),
  );

  app.get<{ Params: { id: string } }>('/api/products/:id', async (request, reply) => {
    const view = catalog.view(request.params.id, currentUser(db, request.headers).id);
    return view ?? reply.code(404).send({ error: 'NOT_FOUND' });
  });

  app.get<{ Params: { id: string } }>('/api/products/:id/history', async (request, reply) => {
    const history = catalog.history(request.params.id, currentUser(db, request.headers).id);
    return history ?? reply.code(404).send({ error: 'NOT_FOUND' });
  });

  app.get<{ Params: { id: string } }>('/api/groups/:id', async (request, reply) =>
    catalog.group(request.params.id) ?? reply.code(404).send({ error: 'NOT_FOUND' }),
  );

  app.delete<{ Params: { id: string } }>('/api/prices/:id', async (request, reply) =>
    catalog.voidPrice(request.params.id) ? reply.code(204).send() : reply.code(404).send({ error: 'NOT_FOUND' }),
  );

  app.post<{ Body: SaveRequest }>('/api/save', { schema: { body: saveSchema } }, async (request, reply) => {
    const body = request.body;
    if (body.product) {
      const barcodes = body.product.barcodes.map(normalizeBarcode);
      if (barcodes.includes(null)) return reply.code(400).send({ error: 'INVALID' });
      body.product.barcodes = [...new Set(barcodes as string[])];
    }
    try {
      return catalog.save(body, currentUser(db, request.headers).id);
    } catch (error) {
      if (!(error instanceof CatalogError)) throw error;
      return reply.code(error.code === 'INVALID' ? 400 : 409).send({ error: error.code });
    }
  });

  const photos = new PhotoService(db);
  app.addContentTypeParser('image/jpeg', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  app.post('/api/photos', { bodyLimit: MAX_PHOTO_BYTES }, async (request, reply) => {
    if (!isJpeg(request.body)) return reply.code(400).send({ error: 'INVALID' });
    return { url: photos.add(request.body, currentUser(db, request.headers).id) };
  });

  app.get<{ Params: { id: string } }>('/api/photos/:id', async (request, reply) => {
    const photo = photos.get(request.params.id);
    if (!photo) return reply.code(404).send({ error: 'NOT_FOUND' });
    // A new photo gets a new address, so this one never changes.
    return reply.header('Cache-Control', 'private, max-age=31536000, immutable').type('image/jpeg').send(photo);
  });

  const data = new DataService(db);
  const dataSchema = {
    querystring: {
      type: 'object',
      properties: {
        search: { type: 'string', maxLength: 100 },
        sort: { type: 'string', maxLength: 64 },
        descending: { type: 'boolean' },
        page: { type: 'integer', minimum: 0, maximum: 1_000_000, default: 0 },
      },
    },
  };
  interface DataRoute {
    Params: { table: string };
    Querystring: DataQuery & { page: number };
  }

  app.get('/api/data', async () => data.tables());

  app.get<DataRoute>('/api/data/:table', { schema: dataSchema }, async (request, reply) =>
    data.page(request.params.table, request.query, request.query.page) ?? reply.code(404).send({ error: 'NOT_FOUND' }),
  );

  app.get<DataRoute>('/api/data/:table/csv', { schema: dataSchema }, async (request, reply) => {
    const csv = data.csv(request.params.table, request.query);
    if (csv === null) return reply.code(404).send({ error: 'NOT_FOUND' });
    // The table exists, so its name is safe in a header.
    return reply
      .header('Content-Disposition', `attachment; filename="pricedeck-${request.params.table}.csv"`)
      .type('text/csv; charset=utf-8')
      .send(csv);
  });

  app.get('/api/diagnostics', async (): Promise<DiagnosticEntry[]> => {
    const rows = db
      .prepare('SELECT data FROM documents WHERE collection = ? ORDER BY updated_at DESC')
      .all(DIAGNOSTIC) as { data: string }[];
    return rows.map((row) => JSON.parse(row.data));
  });

  app.post<{ Body: { barcode: string; method: CaptureMethod } }>(
    '/api/diagnostics',
    {
      schema: {
        body: {
          type: 'object',
          required: ['barcode', 'method'],
          properties: {
            barcode: { type: 'string', maxLength: 32 },
            method: { type: 'string', enum: ['live', 'photo', 'typed'] },
          },
        },
      },
    },
    async (request, reply) => {
      const barcode = normalizeBarcode(request.body.barcode);
      if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
      const result = await lookup.lookup(barcode);
      const entry: DiagnosticEntry = {
        barcode,
        method: request.body.method,
        name: result.product?.name ?? null,
        quantityText: result.product?.quantityText ?? null,
        complete: result.complete,
        sources: [...(result.product?.sources ?? []), ...(result.suggestion?.sources ?? [])],
        scannedAt: new Date().toISOString(),
      };
      db.prepare('INSERT OR REPLACE INTO documents (collection, key, data, updated_at) VALUES (?, ?, ?, ?)').run(
        DIAGNOSTIC,
        barcode,
        JSON.stringify(entry),
        entry.scannedAt,
      );
      return result;
    },
  );

  app.delete('/api/diagnostics', async (_request, reply) => {
    db.prepare('DELETE FROM documents WHERE collection = ?').run(DIAGNOSTIC);
    return reply.code(204).send();
  });

  if (webRoot) {
    app.register(fastifyStatic, {
      root: webRoot,
      cacheControl: false,
      setHeaders: (reply, path) => {
        // The name of each asset changes with its content, so these can be kept forever.
        if (/[\\/]assets[\\/]/.test(path)) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
  }

  return app;
}

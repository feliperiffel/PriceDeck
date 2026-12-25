import Fastify, { LogController, type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { normalizeBarcode } from '../shared/barcode.ts';
import type { CaptureMethod, DiagnosticEntry, GroupFields, ListRequest, Me, SaveRequest, RecentRequest, ScanResult, SourceSave, SourceTestRequest } from '../shared/types.ts';
import { VERSION } from '../shared/version.ts';
import { CatalogError, CatalogService } from './catalog.ts';
import type { Resolve } from './connectors/json-api.ts';
import type { Fetch } from './connectors/types.ts';
import type { Db } from './db.ts';
import { DataService, type DataQuery } from './data.ts';
import type { LookupService } from './lookup.ts';
import { ListService } from './list.ts';
import { MAX_PHOTO_BYTES, PhotoService, readPhoto } from './photos.ts';
import { RecentService } from './recent.ts';
import { FriendService } from './friends.ts';
import type { Identity } from './identity.ts';
import { MAX_FILE_BYTES } from './share-file.ts';
import { friendChangeSchema, friendSchema, groupSchema, listSchema, saveSchema, sourceChangeSchema, sourceSchema, sourceTestSchema } from './save-schema.ts';
import { SourceService } from './sources.ts';
import { currentUser } from './users.ts';

/** The only address Home Assistant uses to reach an app through ingress. */
const INGRESS_IP = '172.30.32.2';
const DIAGNOSTIC = 'diagnostic';
const PHOTO_COPY_INTERVAL_MS = 6 * 60 * 60 * 1000;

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
  /** The keys used with friends. Without them only the sharing stops. */
  identity?: Identity;
  /** A second database to try things without touching the real one. */
  test?: { db: Db; lookup: LookupService; identity?: Identity };
  /** Used to copy the photos of the sources. */
  fetcher?: Fetch;
  /** Finds the addresses of a site. Only replaced in tests. */
  resolve?: Resolve;
  webRoot?: string;
  /** Accept any client. Only for development on this computer. */
  allowAnyClient: boolean;
  logger?: boolean;
}

export function buildApp({ db, lookup, identity, test, fetcher, resolve, webRoot, allowAnyClient, logger = false }: AppOptions): FastifyInstance {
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

  app.register(routes({ name: 'real', db, lookup, identity, fetcher, resolve }), { prefix: '/api' });
  if (test) app.register(routes({ name: 'test', ...test, fetcher, resolve, copyFrom: db }), { prefix: '/test/api' });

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

type DatabaseName = 'real' | 'test';
const databaseSchema = { type: 'object', required: ['database'], properties: { database: { type: 'string', enum: ['real', 'test'] } } };

/** Everything the page asks for. The real and the test database each have their own copy of these routes. */
function routes({ name, db, lookup, identity, fetcher, resolve, copyFrom }: {
  name: DatabaseName;
  db: Db;
  lookup: LookupService;
  identity?: Identity;
  fetcher?: Fetch;
  resolve?: Resolve;
  copyFrom?: Db;
}) {
  return async (app: FastifyInstance): Promise<void> => {
    app.get('/me', async (request): Promise<Me> => ({ ...currentUser(db, request.headers), version: VERSION }));

    const photos = new PhotoService(db, fetcher);
    const catalog = new CatalogService(db, photos);

    app.get<{ Params: { barcode: string } }>('/scan/:barcode', async (request, reply) => {
      const barcode = normalizeBarcode(request.params.barcode);
      if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
      const existing = catalog.findByBarcode(barcode, currentUser(db, request.headers).id);
      const result: ScanResult = { barcode, existing, lookup: existing ? null : await lookup.lookup(barcode) };
      return result;
    });

    const recent = new RecentService(db, catalog);

    app.get('/recent', async (request) => recent.list(currentUser(db, request.headers).id));

    app.post<{ Body: RecentRequest }>(
      '/recent',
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

    app.get('/stores', async () => catalog.stores());
    app.get('/groups', async () => catalog.groups());

    app.get<{ Querystring: { q?: string } }>('/products', async (request) =>
      catalog.search(String(request.query.q ?? '').slice(0, 100)),
    );

    app.get<{ Params: { id: string } }>('/products/:id', async (request, reply) => {
      const view = catalog.view(request.params.id, currentUser(db, request.headers).id);
      return view ?? reply.code(404).send({ error: 'NOT_FOUND' });
    });

    app.get<{ Params: { id: string } }>('/products/:id/history', async (request, reply) => {
      const history = catalog.history(request.params.id, currentUser(db, request.headers).id);
      return history ?? reply.code(404).send({ error: 'NOT_FOUND' });
    });

    app.get<{ Params: { id: string } }>('/groups/:id', async (request, reply) =>
      catalog.group(request.params.id) ?? reply.code(404).send({ error: 'NOT_FOUND' }),
    );

    const refuse = (reply: FastifyReply, error: unknown) => {
      if (!(error instanceof CatalogError)) throw error;
      return reply.code(error.code === 'INVALID' ? 400 : error.code === 'NOT_FOUND' ? 404 : 409).send({ error: error.code });
    };

    app.put<{ Params: { id: string }; Body: GroupFields }>('/groups/:id', { schema: groupSchema }, async (request, reply) => {
      try {
        return catalog.saveGroup(request.params.id, request.body);
      } catch (error) {
        return refuse(reply, error);
      }
    });

    app.delete<{ Params: { id: string } }>('/groups/:id', async (request, reply) => {
      try {
        catalog.deleteGroup(request.params.id);
        return reply.code(204).send();
      } catch (error) {
        return refuse(reply, error);
      }
    });

    app.get('/conflicts', async () => catalog.conflicts());

    app.post<{ Params: { id: string }; Body: { productId: string } }>(
      '/conflicts/:id',
      { schema: { body: { type: 'object', required: ['productId'], properties: { productId: { type: 'string', maxLength: 64 } } } } },
      async (request, reply) => {
        try {
          catalog.resolveConflict(request.params.id, request.body.productId);
          return catalog.conflicts();
        } catch (error) {
          return refuse(reply, error);
        }
      },
    );

    const sources = new SourceService(db, fetcher, resolve);
    /** Every change answers with the whole list, which is short. */
    const changeSources = (reply: FastifyReply, action: () => void) => {
      try {
        action();
        return sources.list();
      } catch (error) {
        return refuse(reply, error);
      }
    };

    app.get('/sources', async () => sources.list());

    app.put<{ Params: { id: string }; Body: SourceSave }>('/sources/:id', { schema: sourceSchema }, async (request, reply) =>
      changeSources(reply, () => sources.save(request.params.id, request.body)),
    );

    app.patch<{ Params: { id: string }; Body: { isActive?: boolean; needsConfirmation?: boolean; name?: string } }>(
      '/sources/:id',
      { schema: sourceChangeSchema },
      async (request, reply) => changeSources(reply, () => sources.change(request.params.id, request.body)),
    );

    app.delete<{ Params: { id: string } }>('/sources/:id', async (request, reply) =>
      changeSources(reply, () => sources.remove(request.params.id)),
    );

    app.post<{ Body: { ids: string[] } }>(
      '/sources/order',
      { schema: { body: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', maxItems: 200, items: { type: 'string', maxLength: 64 } } } } } },
      async (request, reply) => changeSources(reply, () => sources.order(request.body.ids)),
    );

    app.post<{ Body: SourceTestRequest }>('/sources/test', { schema: sourceTestSchema }, async (request, reply) => {
      const barcode = normalizeBarcode(request.body.barcode);
      if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
      try {
        return await sources.test({ ...request.body, barcode });
      } catch (error) {
        return refuse(reply, error);
      }
    });

    if (identity) {
      const friends = new FriendService(db, identity);
      const answer = async <T>(reply: FastifyReply, action: () => T) => {
        try {
          return action();
        } catch (error) {
          return refuse(reply, error);
        }
      };
      const change = (reply: FastifyReply, action: () => void) =>
        answer(reply, () => {
          action();
          return friends.list();
        });

      app.get('/friends', async () => friends.list());

      app.put<{ Params: { id: string }; Body: { name: string; code: string } }>('/friends/:id', { schema: friendSchema }, (request, reply) =>
        change(reply, () => friends.add(request.params.id, request.body.name, request.body.code)),
      );

      app.patch<{ Params: { id: string }; Body: { isVerified?: boolean; showPrices?: boolean } }>(
        '/friends/:id',
        { schema: friendChangeSchema },
        (request, reply) => change(reply, () => friends.change(request.params.id, request.body)),
      );

      app.delete<{ Params: { id: string } }>('/friends/:id', (request, reply) => change(reply, () => friends.remove(request.params.id)));

      app.get<{ Params: { id: string } }>('/friends/:id/file', (request, reply) =>
        answer(reply, () => {
          const file = friends.exportFor(request.params.id);
          const day = new Date().toISOString().slice(0, 10);
          return reply.header('Content-Disposition', `attachment; filename="pricedeck-${day}.pdshare"`).type('application/octet-stream').send(file);
        }),
      );

      app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

      app.post<{ Body: Buffer }>('/friends/file', { bodyLimit: MAX_FILE_BYTES }, (request, reply) =>
        Buffer.isBuffer(request.body) ? answer(reply, () => friends.receive(request.body)) : reply.code(400).send({ error: 'INVALID' }),
      );
    }

    app.delete<{ Params: { id: string } }>('/prices/:id', async (request, reply) =>
      catalog.voidPrice(request.params.id) ? reply.code(204).send() : reply.code(404).send({ error: 'NOT_FOUND' }),
    );

    app.post<{ Body: SaveRequest }>('/save', { schema: { body: saveSchema } }, async (request, reply) => {
      const body = request.body;
      if (body.product) {
        const barcodes = body.product.barcodes.map(normalizeBarcode);
        if (barcodes.includes(null)) return reply.code(400).send({ error: 'INVALID' });
        body.product.barcodes = [...new Set(barcodes as string[])];
        body.product.claimedBarcodes = body.product.claimedBarcodes?.flatMap((barcode) => normalizeBarcode(barcode) ?? []);
      }
      try {
        const view = catalog.save(body, currentUser(db, request.headers).id);
        copyPhotos();
        return view;
      } catch (error) {
        return refuse(reply, error);
      }
    });

    // Copies are tried at the start, after each save and from time to time, for when there was no internet.
    const copyPhotos = () => void photos.copyFromSources().catch((error) => app.log.error({ err: error }, 'Photo copy failed'));
    const copyTimer = setInterval(copyPhotos, PHOTO_COPY_INTERVAL_MS).unref();
    app.addHook('onReady', async () => copyPhotos());
    app.addHook('onClose', async () => clearInterval(copyTimer));

    app.addContentTypeParser('image/jpeg', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

    app.post<{ Params: { id: string } }>('/photos/:id', { bodyLimit: MAX_PHOTO_BYTES }, async (request, reply) => {
      const photo = readPhoto(request.body);
      if (!photo) return reply.code(400).send({ error: 'INVALID' });
      return { url: photos.add(request.params.id.slice(0, 64), photo, currentUser(db, request.headers).id) };
    });

    app.get<{ Params: { id: string } }>('/photos/:id', async (request, reply) => {
      const photo = photos.get(request.params.id);
      if (!photo) return reply.code(404).send({ error: 'NOT_FOUND' });
      // A new photo gets a new address, so this one never changes.
      return reply.header('Cache-Control', 'private, max-age=31536000, immutable').type(photo.type).send(photo.data);
    });

    const list = new ListService(db, catalog);

    app.get('/list', async () => list.items());

    app.post<{ Body: ListRequest }>('/list', { schema: { body: listSchema } }, async (request) =>
      list.change(request.body, currentUser(db, request.headers).id),
    );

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

    // The name is repeated so a mistaken request never erases the wrong database.
    app.post<{ Body: { database: DatabaseName } }>('/data/reset', { schema: { body: databaseSchema } }, async (request, reply) => {
      if (request.body.database !== name) return reply.code(400).send({ error: 'INVALID' });
      data.reset();
      app.log.info(`The ${name} database was erased`);
      return reply.code(204).send();
    });

    if (copyFrom) {
      app.post('/data/copy', async (_request, reply) => {
        data.copyFrom(copyFrom);
        return reply.code(204).send();
      });
    }

    app.get('/data', async () => data.tables());

    app.get<DataRoute>('/data/:table', { schema: dataSchema }, async (request, reply) =>
      data.page(request.params.table, request.query, request.query.page) ?? reply.code(404).send({ error: 'NOT_FOUND' }),
    );

    app.get<DataRoute>('/data/:table/csv', { schema: dataSchema }, async (request, reply) => {
      const csv = data.csv(request.params.table, request.query);
      if (csv === null) return reply.code(404).send({ error: 'NOT_FOUND' });
      // The table exists, so its name is safe in a header.
      return reply
        .header('Content-Disposition', `attachment; filename="pricedeck-${request.params.table}.csv"`)
        .type('text/csv; charset=utf-8')
        .send(csv);
    });

    app.get('/diagnostics', async (): Promise<DiagnosticEntry[]> => {
      const rows = db
        .prepare('SELECT data FROM documents WHERE collection = ? ORDER BY updated_at DESC')
        .all(DIAGNOSTIC) as { data: string }[];
      return rows.map((row) => JSON.parse(row.data));
    });

    app.post<{ Body: { barcode: string; method: CaptureMethod } }>(
      '/diagnostics',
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

    app.delete('/diagnostics', async (_request, reply) => {
      db.prepare('DELETE FROM documents WHERE collection = ?').run(DIAGNOSTIC);
      return reply.code(204).send();
    });
  };
}

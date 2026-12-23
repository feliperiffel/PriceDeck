import Fastify, { LogController, type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { normalizeBarcode } from '../shared/barcode.ts';
import type { CaptureMethod, DiagnosticEntry, Me } from '../shared/types.ts';
import type { Db } from './db.ts';
import type { LookupService } from './lookup.ts';
import { currentUser } from './users.ts';
import { VERSION } from './version.ts';

/** The only address Home Assistant uses to reach an app through ingress. */
const INGRESS_IP = '172.30.32.2';
const DIAGNOSTIC = 'diagnostic';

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
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  app.get('/api/me', async (request): Promise<Me> => ({ ...currentUser(db, request.headers), version: VERSION }));

  app.get<{ Params: { barcode: string } }>('/api/lookup/:barcode', async (request, reply) => {
    const barcode = normalizeBarcode(request.params.barcode);
    if (!barcode) return reply.code(400).send({ error: 'INVALID_BARCODE' });
    return lookup.lookup(barcode);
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
      const trusted = result.needsConfirmation ? null : result.product;
      const entry: DiagnosticEntry = {
        barcode,
        method: request.body.method,
        name: trusted?.name ?? null,
        quantityText: trusted?.quantityText ?? null,
        complete: result.complete && !result.needsConfirmation,
        sources: result.product?.sources ?? [],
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

  if (webRoot) app.register(fastifyStatic, { root: webRoot, cacheControl: false });

  return app;
}

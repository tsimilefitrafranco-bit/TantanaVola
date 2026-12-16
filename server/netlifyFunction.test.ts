import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Context } from '@netlify/functions';
import { createNetlifyApiHandler } from '../netlify/functions/api.ts';
import type { LedgerBlobBackend, StoredCustomerLedger } from '../server/ledgerRepository.ts';
import type { AuthBlobBackend, PersistedStoreShape } from '../server/store.ts';

function buildRequest(opts: {
  path: string;
  method?: string;
  body?: unknown;
  cookie?: string | null;
  https?: boolean;
}): Request {
  const headers: Record<string, string> = {};
  if (opts.https !== false) {
    headers['x-forwarded-proto'] = 'https';
    headers.origin = 'https://tantanavola.netlify.app';
  }
  if (opts.method && opts.method !== 'GET') {
    headers['x-requested-with'] = 'TantanaVola-App';
  }
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (opts.cookie) {
    headers.cookie = opts.cookie;
  }

  const origin =
    opts.https !== false ? 'https://tantanavola.netlify.app' : 'http://localhost:3000';

  return new Request(`${origin}${opts.path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const dummyContext = {
  ip: '203.0.113.10',
  requestId: 'nf-v2-req-1',
  site: { id: 'site-test-123', name: 'tantanavola', url: 'https://tantanavola.netlify.app' },
} as unknown as Context;

function extractSetCookie(res: Response): string | null {
  const raw = res.headers.get('set-cookie') || '';
  if (!raw) return null;
  const first = raw.split(';')[0]?.trim() || '';
  return first.includes('=') && !first.endsWith('=') ? first : null;
}

test('Netlify Functions v2 persists BOTH auth store and centralized customer ledgers across cold starts', async () => {
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevPass = process.env.ADMIN_PASSWORD;
  const prevSecret = process.env.SESSION_SECRET;
  const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-nf-1-'));
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-nf-2-'));

  let sharedAuthBlob: PersistedStoreShape | null = null;
  const authBlobBackend: AuthBlobBackend = {
    async read() {
      return sharedAuthBlob ? structuredClone(sharedAuthBlob) : null;
    },
    async write(state) {
      sharedAuthBlob = structuredClone(state);
    },
  };

  const sharedLedgers = new Map<string, StoredCustomerLedger>();
  const ledgerBlobBackend: LedgerBlobBackend = {
    async readCustomerLedger(userId) {
      const hit = sharedLedgers.get(userId);
      return hit ? structuredClone(hit) : null;
    },
    async writeCustomerLedger(userId, record) {
      sharedLedgers.set(userId, structuredClone(record));
    },
    async deleteCustomerLedger(userId) {
      sharedLedgers.delete(userId);
    },
    async pingStorage() {
      // OK
    },
  };

  try {
    process.env.ADMIN_EMAIL = 'admin@tantanavola.mg';
    process.env.ADMIN_PASSWORD = 'NetlifyAdminPass!2026';
    process.env.SESSION_SECRET = 'NetlifyTestSessionSecret_0123456789';

    // Container #1
    const handler1 = createNetlifyApiHandler({
      dataDir: tmp1,
      blobBackendOverride: authBlobBackend,
      ledgerBlobBackendOverride: ledgerBlobBackend,
    });

    const healthRes = await handler1(
      buildRequest({ path: '/.netlify/functions/api/health' }),
      dummyContext
    );
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.storage, 'netlify-blobs-strong');
    assert.equal(healthJson.consistency, 'strong');
    assert.equal(healthJson.centralizedLedgers, true);

    const statusRes = await handler1(
      buildRequest({ path: '/.netlify/functions/api/auth/bootstrap-status' }),
      dummyContext
    );
    assert.equal(statusRes.status, 200);
    assert.equal(((await statusRes.json()) as Record<string, unknown>).needsAdminSetup, false);

    // Nonexistent user rejected (401)
    const fakeLogin = await handler1(
      buildRequest({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'intruder@example.com', password: 'WrongPassword!123' },
      }),
      dummyContext
    );
    assert.equal(fakeLogin.status, 401);

    // Valid admin login using server env ADMIN_EMAIL/ADMIN_PASSWORD sets HttpOnly cookie
    const adminLogin = await handler1(
      buildRequest({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'NetlifyAdminPass!2026' },
      }),
      dummyContext
    );
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractSetCookie(adminLogin);
    assert.ok(adminCookie);
    assert.match(adminLogin.headers.get('set-cookie') || '', /HttpOnly/i);
    assert.match(adminLogin.headers.get('set-cookie') || '', /Secure/i);

    // Admin creates Customer A on Container #1
    const createCust = await handler1(
      buildRequest({
        path: '/.netlify/functions/api/admin/customers',
        method: 'POST',
        cookie: adminCookie,
        body: {
          email: 'client-netlify@example.mg',
          fullName: 'Mpanjifa Netlify',
          password: 'ClientPass!2026',
          status: 'active',
        },
      }),
      dummyContext
    );
    assert.equal(createCust.status, 201);

    // Customer logs in on Container #1 and writes a centralized transaction
    const custLogin1 = await handler1(
      buildRequest({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'client-netlify@example.mg', password: 'ClientPass!2026' },
      }),
      dummyContext
    );
    assert.equal(custLogin1.status, 200);
    const custCookie = extractSetCookie(custLogin1);
    assert.ok(custCookie);

    const syncWrite = await handler1(
      buildRequest({
        path: '/api/sync/batch',
        method: 'POST',
        cookie: custCookie,
        body: {
          operations: [
            {
              opId: 'op-nf-inc-1',
              entity: 'incomes',
              action: 'upsert',
              recordId: 'inc-nf-1',
              createdAt: '2026-12-15T10:00:00.000Z',
              updatedAt: '2026-12-15T10:00:00.000Z',
              attempts: 0,
              payload: {
                id: 'inc-nf-1',
                title: 'Karama Netlify',
                source: 'salary',
                amount: 850000,
                status: 'received',
                date: '2026-12-15',
                accountId: 'acc-cash-default',
                createdAt: '2026-12-15T10:00:00.000Z',
                updatedAt: '2026-12-15T10:00:00.000Z',
              },
            },
          ],
        },
      }),
      dummyContext
    );
    assert.equal(syncWrite.status, 200);

    // Container #2 (cold start with empty local tmp2, sharing ONLY blob backends)
    const handler2 = createNetlifyApiHandler({
      dataDir: tmp2,
      blobBackendOverride: authBlobBackend,
      ledgerBlobBackendOverride: ledgerBlobBackend,
    });

    const meRes = await handler2(
      buildRequest({ path: '/.netlify/functions/api/auth/me', cookie: adminCookie }),
      dummyContext
    );
    assert.equal(meRes.status, 200);
    assert.equal(((await meRes.json()) as { user: { role: string } }).user.role, 'admin');

    const custPull2 = await handler2(
      buildRequest({ path: '/api/sync/pull', method: 'POST', cookie: custCookie, body: {} }),
      dummyContext
    );
    assert.equal(custPull2.status, 200);
    const pulled = (await custPull2.json()) as {
      data: { ledger: { incomes: Array<{ amount: number }> } };
    };
    assert.equal(pulled.data.ledger.incomes.length, 1);
    assert.equal(pulled.data.ledger.incomes[0].amount, 850000);
  } finally {
    if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEmail;
    if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevPass;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;

    fs.rmSync(tmp1, { recursive: true, force: true });
    fs.rmSync(tmp2, { recursive: true, force: true });
  }
});

test('Netlify Functions v2 opens both tantanavola-auth and tantanavola-ledgers with strong consistency and fails 503 when Blobs runtime is missing', async () => {
  const prevBlobsCtx = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
  const prevEnvBlobsCtx = process.env.NETLIFY_BLOBS_CONTEXT;
  const prevSiteId = process.env.NETLIFY_SITE_ID;
  const prevAuthToken = process.env.NETLIFY_AUTH_TOKEN;
  const prevBlobsToken = process.env.NETLIFY_BLOBS_TOKEN;
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevPass = process.env.ADMIN_PASSWORD;
  const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-blobs-a-'));
  const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-blobs-b-'));
  const tmpC = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-blobs-c-'));

  const inMemoryBlobs = new Map<string, string>();
  const hits: { edge: number; uncached: number } = { edge: 0, uncached: 0 };

  const makeMockEdgeServer = (channel: 'edge' | 'uncached') =>
    http.createServer((req, res) => {
      hits[channel] += 1;
      const key = req.url || '/';
      if (req.method === 'GET') {
        const stored = inMemoryBlobs.get(key);
        if (!stored) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(stored);
        return;
      }
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          inMemoryBlobs.set(key, Buffer.concat(chunks).toString('utf8'));
          res.statusCode = 200;
          res.setHeader('etag', '"test-etag-1"');
          res.end('');
        });
        return;
      }
      if (req.method === 'DELETE') {
        inMemoryBlobs.delete(key);
        res.statusCode = 200;
        res.end('');
        return;
      }
      res.statusCode = 405;
      res.end();
    });

  const edgeServer = makeMockEdgeServer('edge');
  const uncachedServer = makeMockEdgeServer('uncached');

  await new Promise<void>((resolve) => edgeServer.listen(0, '127.0.0.1', () => resolve()));
  await new Promise<void>((resolve) => uncachedServer.listen(0, '127.0.0.1', () => resolve()));

  const edgePort = (edgeServer.address() as { port: number }).port;
  const uncachedPort = (uncachedServer.address() as { port: number }).port;

  try {
    delete (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
    delete process.env.NETLIFY_BLOBS_CONTEXT;
    delete process.env.NETLIFY_SITE_ID;
    delete process.env.NETLIFY_AUTH_TOKEN;
    delete process.env.NETLIFY_BLOBS_TOKEN;
    process.env.ADMIN_EMAIL = 'admin@tantanavola.mg';
    process.env.ADMIN_PASSWORD = 'NetlifyAdminPass!2026';

    // 1. Missing Blobs environment MUST fail with 503 STORAGE_UNAVAILABLE
    const missingHandler = createNetlifyApiHandler({ dataDir: tmpA });
    const missingHealth = await missingHandler(
      buildRequest({ path: '/api/health' }),
      dummyContext
    );
    assert.equal(missingHealth.status, 503);
    assert.equal(((await missingHealth.json()) as Record<string, unknown>).errorCode, 'STORAGE_UNAVAILABLE');

    // 2. Context without uncachedEdgeURL MUST fail with 503 BlobsConsistencyError
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = Buffer.from(
      JSON.stringify({
        deployID: 'dep-test-1',
        edgeURL: `http://127.0.0.1:${edgePort}`,
        siteID: 'site-test-123',
        token: 'tok-test-123',
      }),
      'utf8'
    ).toString('base64');

    const badConsistencyHandler = createNetlifyApiHandler({ dataDir: tmpB });
    const badHealth = await badConsistencyHandler(
      buildRequest({ path: '/api/health' }),
      dummyContext
    );
    assert.equal(badHealth.status, 503);
    assert.equal(((await badHealth.json()) as Record<string, unknown>).errorName, 'BlobsConsistencyError');

    // 3. Full Functions v2 runtime context handles auth + centralized ledger writes with strong consistency
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = Buffer.from(
      JSON.stringify({
        deployID: 'dep-test-2',
        edgeURL: `http://127.0.0.1:${edgePort}`,
        uncachedEdgeURL: `http://127.0.0.1:${uncachedPort}`,
        siteID: 'site-test-123',
        token: 'tok-test-123',
      }),
      'utf8'
    ).toString('base64');

    const v2Handler = createNetlifyApiHandler({ dataDir: tmpC });
    const okHealth = await v2Handler(
      buildRequest({ path: '/.netlify/functions/api/health' }),
      dummyContext
    );
    assert.equal(okHealth.status, 200);
    const okJson = (await okHealth.json()) as Record<string, unknown>;
    assert.equal(okJson.ok, true);
    assert.equal(okJson.storage, 'netlify-blobs-strong');
    assert.equal(okJson.centralizedLedgers, true);
    assert.ok(hits.uncached >= 3, 'Expected strong-consistency checks across both Blobs stores');

    const loginRes = await v2Handler(
      buildRequest({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'NetlifyAdminPass!2026' },
      }),
      dummyContext
    );
    assert.equal(loginRes.status, 200);
    const adminCookie = extractSetCookie(loginRes);

    const createCust = await v2Handler(
      buildRequest({
        path: '/api/admin/customers',
        method: 'POST',
        cookie: adminCookie,
        body: {
          email: 'blobs-client@example.mg',
          fullName: 'Mpanjifa Blobs',
          password: 'BlobsClient!2026',
          status: 'active',
        },
      }),
      dummyContext
    );
    assert.equal(createCust.status, 201);

    const clientLogin = await v2Handler(
      buildRequest({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'blobs-client@example.mg', password: 'BlobsClient!2026' },
      }),
      dummyContext
    );
    const clientCookie = extractSetCookie(clientLogin);

    const syncRes = await v2Handler(
      buildRequest({
        path: '/api/sync/batch',
        method: 'POST',
        cookie: clientCookie,
        body: {
          operations: [
            {
              opId: 'op-blob-1',
              entity: 'expenses',
              action: 'upsert',
              recordId: 'exp-blob-1',
              createdAt: '2026-12-15T10:00:00.000Z',
              updatedAt: '2026-12-15T10:00:00.000Z',
              attempts: 0,
              payload: {
                id: 'exp-blob-1',
                name: 'Sakafo Blobs',
                category: 'food',
                subcategory: 'Sakafo',
                plannedAmount: 25000,
                actualPaidAmount: 25000,
                dueDate: '2026-12-15',
                priority: 'normal',
                obligation: 'mandatory',
                frequency: 'one_time',
                status: 'paid',
                accountId: 'acc-cash-default',
                createdAt: '2026-12-15T10:00:00.000Z',
                updatedAt: '2026-12-15T10:00:00.000Z',
              },
            },
          ],
        },
      }),
      dummyContext
    );
    assert.equal(syncRes.status, 200);
    assert.ok(
      Array.from(inMemoryBlobs.keys()).some((k) => k.includes('tantanavola-ledgers')),
      'Expected customer ledger blob written to tantanavola-ledgers store'
    );
  } finally {
    await new Promise<void>((resolve) => edgeServer.close(() => resolve()));
    await new Promise<void>((resolve) => uncachedServer.close(() => resolve()));

    if (prevBlobsCtx === undefined) {
      delete (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
    } else {
      (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = prevBlobsCtx;
    }
    if (prevEnvBlobsCtx === undefined) delete process.env.NETLIFY_BLOBS_CONTEXT;
    else process.env.NETLIFY_BLOBS_CONTEXT = prevEnvBlobsCtx;
    if (prevSiteId === undefined) delete process.env.NETLIFY_SITE_ID;
    else process.env.NETLIFY_SITE_ID = prevSiteId;
    if (prevAuthToken === undefined) delete process.env.NETLIFY_AUTH_TOKEN;
    else process.env.NETLIFY_AUTH_TOKEN = prevAuthToken;
    if (prevBlobsToken === undefined) delete process.env.NETLIFY_BLOBS_TOKEN;
    else process.env.NETLIFY_BLOBS_TOKEN = prevBlobsToken;
    if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEmail;
    if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevPass;

    fs.rmSync(tmpA, { recursive: true, force: true });
    fs.rmSync(tmpB, { recursive: true, force: true });
    fs.rmSync(tmpC, { recursive: true, force: true });
  }
});

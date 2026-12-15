import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Context } from '@netlify/functions';
import { createNetlifyApiHandler } from '../netlify/functions/api.ts';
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

test('Netlify Functions v2 api.ts handles /api/* and /.netlify/functions/api/*, reads ADMIN_EMAIL/ADMIN_PASSWORD on server, and persists across cold starts', async () => {
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevPass = process.env.ADMIN_PASSWORD;
  const prevSecret = process.env.SESSION_SECRET;
  const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-nf-1-'));
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-nf-2-'));

  let sharedBlob: PersistedStoreShape | null = null;
  const blobBackend: AuthBlobBackend = {
    async read() {
      return sharedBlob ? structuredClone(sharedBlob) : null;
    },
    async write(state) {
      sharedBlob = structuredClone(state);
    },
  };

  try {
    process.env.ADMIN_EMAIL = 'admin@tantanavola.mg';
    process.env.ADMIN_PASSWORD = 'NetlifyAdminPass!2026';
    process.env.SESSION_SECRET = 'NetlifyTestSessionSecret_0123456789';

    // Container #1
    const handler1 = createNetlifyApiHandler({
      dataDir: tmp1,
      blobBackendOverride: blobBackend,
    });

    // Health check via /.netlify/functions/api/health
    const healthRes = await handler1(
      buildRequest({ path: '/.netlify/functions/api/health' }),
      dummyContext
    );
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.storage, 'netlify-blobs-strong');
    assert.equal(healthJson.consistency, 'strong');

    // Bootstrap status reports needsAdminSetup: false because ADMIN_EMAIL/ADMIN_PASSWORD seeded admin on server
    const statusRes = await handler1(
      buildRequest({ path: '/.netlify/functions/api/auth/bootstrap-status' }),
      dummyContext
    );
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as Record<string, unknown>;
    assert.equal(statusJson.needsAdminSetup, false);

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

    // Wrong admin password rejected (401)
    const badAdminLogin = await handler1(
      buildRequest({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'WrongPassword!123' },
      }),
      dummyContext
    );
    assert.equal(badAdminLogin.status, 401);

    // Valid admin login using server env ADMIN_EMAIL/ADMIN_PASSWORD succeeds & sets HttpOnly cookie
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
    assert.ok(adminCookie, 'Expected Set-Cookie from Netlify function login');
    const rawSetCookie = adminLogin.headers.get('set-cookie') || '';
    assert.match(rawSetCookie, /HttpOnly/i);
    assert.match(rawSetCookie, /Secure/i);

    // Admin creates a customer on Container #1 -> persisted into Netlify Blob backend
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

    // Container #2 (brand new cold-start instance with empty local tmp2, sharing ONLY blobBackend)
    const handler2 = createNetlifyApiHandler({
      dataDir: tmp2,
      blobBackendOverride: blobBackend,
    });

    const meRes = await handler2(
      buildRequest({ path: '/.netlify/functions/api/auth/me', cookie: adminCookie }),
      dummyContext
    );
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { user: { role: string } };
    assert.equal(meJson.user.role, 'admin');

    const custLogin = await handler2(
      buildRequest({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'client-netlify@example.mg', password: 'ClientPass!2026' },
      }),
      dummyContext
    );
    assert.equal(custLogin.status, 200);
    const custJson = (await custLogin.json()) as { user: { fullName: string } };
    assert.equal(custJson.user.fullName, 'Mpanjifa Netlify');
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

test('Netlify Functions v2 uses official @netlify/blobs strong consistency via runtime context (with uncachedEdgeURL) and returns 503 when Blobs environment is missing or lacks uncachedEdgeURL', async () => {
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

  // Mock local Blobs edge + uncachedEdge servers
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

    // 1. Missing Blobs environment MUST fail loudly with 503 STORAGE_UNAVAILABLE (never fake 200 OK)
    const missingHandler = createNetlifyApiHandler({ dataDir: tmpA });
    const missingHealth = await missingHandler(
      buildRequest({ path: '/api/health' }),
      dummyContext
    );
    assert.equal(missingHealth.status, 503);
    const missingJson = (await missingHealth.json()) as Record<string, unknown>;
    assert.equal(missingJson.ok, false);
    assert.equal(missingJson.errorCode, 'STORAGE_UNAVAILABLE');
    assert.equal(missingJson.errorName, 'MissingBlobsEnvironmentError');

    // 2. Context without uncachedEdgeURL MUST fail with 503 BlobsConsistencyError (never silently weaken consistency)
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
    const badJson = (await badHealth.json()) as Record<string, unknown>;
    assert.equal(badJson.ok, false);
    assert.equal(badJson.errorCode, 'STORAGE_UNAVAILABLE');
    assert.equal(badJson.errorName, 'BlobsConsistencyError');

    // 3. Full Functions v2 runtime context (with uncachedEdgeURL) reads & writes strong consistency cleanly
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
    assert.equal(okJson.consistency, 'strong');
    assert.equal(okJson.needsAdminSetup, false);
    assert.ok(hits.uncached >= 2, 'Expected strong-consistency read and initial write to hit uncachedEdgeURL');

    const loginRes = await v2Handler(
      buildRequest({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'NetlifyAdminPass!2026' },
      }),
      dummyContext
    );
    assert.equal(loginRes.status, 200);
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

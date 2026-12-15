import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { HandlerContext, HandlerEvent } from '@netlify/functions';
import { createNetlifyApiHandler } from '../netlify/functions/api.ts';
import type { AuthBlobBackend, PersistedStoreShape } from '../server/store.ts';

function buildEvent(opts: {
  path: string;
  method?: string;
  body?: unknown;
  cookie?: string | null;
  https?: boolean;
}): HandlerEvent {
  const headers: Record<string, string> = {
    host: 'tantanavola.netlify.app',
  };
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

  return {
    rawUrl: `https://tantanavola.netlify.app${opts.path}`,
    rawQuery: '',
    path: opts.path,
    httpMethod: opts.method || 'GET',
    headers,
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : null,
    isBase64Encoded: false,
  };
}

const dummyContext = {
  callbackWaitsForEmptyEventLoop: false,
  functionName: 'api',
  functionVersion: '$LATEST',
  invokedFunctionArn: 'arn:aws:lambda:us-east-1:000:function:api',
  memoryLimitInMB: '1024',
  awsRequestId: 'req-1',
  logGroupName: 'lg',
  logStreamName: 'ls',
  getRemainingTimeInMillis: () => 10000,
  done: () => undefined,
  fail: () => undefined,
  succeed: () => undefined,
} satisfies HandlerContext;

function extractSetCookie(res: {
  headers?: Record<string, unknown>;
  multiValueHeaders?: Record<string, readonly unknown[]>;
}): string | null {
  const multi = res.multiValueHeaders?.['set-cookie'];
  const single = res.headers?.['set-cookie'];
  const raw = Array.isArray(multi) ? String(multi[0] || '') : single ? String(single) : '';
  if (!raw) return null;
  const first = raw.split(';')[0]?.trim() || '';
  return first.includes('=') && !first.endsWith('=') ? first : null;
}

test('Netlify Function api.ts handles /api/* and /.netlify/functions/api/*, reads ADMIN_EMAIL/ADMIN_PASSWORD on server, and persists across cold starts', async () => {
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
      buildEvent({ path: '/.netlify/functions/api/health' }),
      dummyContext
    );
    assert.ok(healthRes);
    assert.equal(healthRes.statusCode, 200);
    assert.equal(JSON.parse(healthRes.body || '{}').ok, true);

    // Bootstrap status reports needsAdminSetup: false because ADMIN_EMAIL/ADMIN_PASSWORD seeded admin on server
    const statusRes = await handler1(
      buildEvent({ path: '/.netlify/functions/api/auth/bootstrap-status' }),
      dummyContext
    );
    assert.ok(statusRes);
    assert.equal(statusRes.statusCode, 200);
    assert.equal(JSON.parse(statusRes.body || '{}').needsAdminSetup, false);

    // Nonexistent user rejected (401)
    const fakeLogin = await handler1(
      buildEvent({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'intruder@example.com', password: 'WrongPassword!123' },
      }),
      dummyContext
    );
    assert.ok(fakeLogin);
    assert.equal(fakeLogin.statusCode, 401);

    // Wrong admin password rejected (401)
    const badAdminLogin = await handler1(
      buildEvent({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'WrongPassword!123' },
      }),
      dummyContext
    );
    assert.ok(badAdminLogin);
    assert.equal(badAdminLogin.statusCode, 401);

    // Valid admin login using server env ADMIN_EMAIL/ADMIN_PASSWORD succeeds & sets HttpOnly cookie
    const adminLogin = await handler1(
      buildEvent({
        path: '/api/auth/login',
        method: 'POST',
        body: { email: 'admin@tantanavola.mg', password: 'NetlifyAdminPass!2026' },
      }),
      dummyContext
    );
    assert.ok(adminLogin);
    assert.equal(adminLogin.statusCode, 200);
    const adminCookie = extractSetCookie(adminLogin);
    assert.ok(adminCookie, 'Expected Set-Cookie from Netlify function login');

    // Admin creates a customer on Container #1 -> persisted into Netlify Blob backend
    const createCust = await handler1(
      buildEvent({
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
    assert.ok(createCust);
    assert.equal(createCust.statusCode, 201);

    // Container #2 (brand new cold-start instance with empty local tmp2, sharing ONLY blobBackend)
    const handler2 = createNetlifyApiHandler({
      dataDir: tmp2,
      blobBackendOverride: blobBackend,
    });

    const meRes = await handler2(
      buildEvent({ path: '/.netlify/functions/api/auth/me', cookie: adminCookie }),
      dummyContext
    );
    assert.ok(meRes);
    assert.equal(meRes.statusCode, 200);
    assert.equal(JSON.parse(meRes.body || '{}').user.role, 'admin');

    const custLogin = await handler2(
      buildEvent({
        path: '/.netlify/functions/api/auth/login',
        method: 'POST',
        body: { email: 'client-netlify@example.mg', password: 'ClientPass!2026' },
      }),
      dummyContext
    );
    assert.ok(custLogin);
    assert.equal(custLogin.statusCode, 200);
    assert.equal(JSON.parse(custLogin.body || '{}').user.fullName, 'Mpanjifa Netlify');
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

import { getStore } from '@netlify/blobs';
import type { Context } from '@netlify/functions';
import { ApiRuntimeContext, handleApiRequest, normalizeApiPath } from '../../server/apiHandler.ts';
import {
  type AuthBlobBackend,
  type PersistedStoreShape,
  ServerAuthStore,
  StorageUnavailableError,
} from '../../server/store.ts';

const BLOB_STORE_NAME = 'tantanavola-auth';
const BLOB_STORE_KEY = 'auth-store-v1';

export interface CreateNetlifyApiOptions {
  dataDir?: string;
  adminSetupKey?: string;
  blobBackendOverride?: AuthBlobBackend | null;
}

export type NetlifyV2Handler = (req: Request, context: Context) => Promise<Response>;

function collectNormalizedHeaders(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    if (value) {
      out[key.toLowerCase()] = value;
    }
  });
  try {
    const parsedUrl = new URL(req.url);
    if (parsedUrl.protocol === 'https:' && !out['x-forwarded-proto']) {
      out['x-forwarded-proto'] = 'https';
    }
    if (parsedUrl.host && !out.host) {
      out.host = parsedUrl.host;
    }
  } catch {
    // Ignore invalid URL strings
  }
  return out;
}

function extractRequestPathname(rawUrl: string): string {
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return '/api';
  }
}

export function createNetlifyApiHandler(
  options: CreateNetlifyApiOptions = {}
): NetlifyV2Handler {
  let activeBlobBackend: AuthBlobBackend | null = options.blobBackendOverride ?? null;
  let activeBlobInitError: Error | null = null;

  const store = new ServerAuthStore({
    dataDir: options.dataDir,
    adminSetupKey: options.adminSetupKey,
    serverless: true,
    requireDurableBlob: options.blobBackendOverride === undefined,
    getBlobBackend: () => {
      if (activeBlobInitError) {
        throw activeBlobInitError;
      }
      return activeBlobBackend;
    },
  });
  const runtimeCtx = new ApiRuntimeContext();

  return async (req: Request, context: Context): Promise<Response> => {
    if (options.blobBackendOverride === undefined) {
      activeBlobBackend = null;
      activeBlobInitError = null;
      try {
        const hasRuntimeBlobsContext = Boolean(
          (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext ||
            process.env.NETLIFY_BLOBS_CONTEXT
        );
        const siteID = process.env.NETLIFY_SITE_ID?.trim();
        const token =
          process.env.NETLIFY_AUTH_TOKEN?.trim() || process.env.NETLIFY_BLOBS_TOKEN?.trim();

        // Netlify Functions v2 injects the full Blobs environment context (including edgeURL
        // and uncachedEdgeURL) automatically into the runtime so consistency: 'strong' works
        // natively without connectLambda or manual URL configuration.
        const blobStore =
          !hasRuntimeBlobsContext && siteID && token
            ? getStore({ name: BLOB_STORE_NAME, consistency: 'strong', siteID, token })
            : getStore({ name: BLOB_STORE_NAME, consistency: 'strong' });

        activeBlobBackend = {
          async read(): Promise<PersistedStoreShape | null> {
            const data = await blobStore.get(BLOB_STORE_KEY, { type: 'json' });
            return (data as PersistedStoreShape | null) ?? null;
          },
          async write(state: PersistedStoreShape): Promise<void> {
            await blobStore.setJSON(BLOB_STORE_KEY, state);
          },
        };
      } catch (err) {
        activeBlobBackend = null;
        activeBlobInitError =
          err instanceof Error
            ? err
            : new StorageUnavailableError('Failed to initialize Netlify Blobs store.', err);
      }
    }

    const headers = collectNormalizedHeaders(req);
    const method = (req.method || 'GET').toUpperCase();
    const bodyText =
      method === 'GET' || method === 'HEAD' ? '' : await req.text().catch(() => '');
    const ip =
      context?.ip ||
      headers['x-nf-client-connection-ip'] ||
      headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      'unknown';

    const result = await handleApiRequest(
      {
        method,
        path: normalizeApiPath(extractRequestPathname(req.url)),
        headers,
        bodyText,
        ip,
      },
      store,
      runtimeCtx
    );

    const responseHeaders = new Headers(result.headers);
    const cookies = result.multiValueHeaders?.['set-cookie'];
    if (cookies) {
      for (const cookie of cookies) {
        responseHeaders.append('Set-Cookie', cookie);
      }
    }

    return new Response(result.statusCode === 204 ? null : result.body, {
      status: result.statusCode,
      headers: responseHeaders,
    });
  };
}

export default createNetlifyApiHandler();

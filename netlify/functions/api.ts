import 'dotenv/config';
import { connectLambda, getStore } from '@netlify/blobs';
import type { Handler, HandlerContext, HandlerEvent, HandlerResponse } from '@netlify/functions';
import serverless from 'serverless-http';
import { createServerApp } from '../../server/app.ts';
import type { AuthBlobBackend, PersistedStoreShape } from '../../server/store.ts';

const BLOB_STORE_NAME = 'tantanavola-auth';
const BLOB_STORE_KEY = 'auth-store-v1';

function normalizeNetlifyApiPath(rawPath: string | undefined): string {
  const path = rawPath || '/api';
  if (path === '/.netlify/functions/api' || path === '/.netlify/functions/api/') {
    return '/api';
  }
  if (path.startsWith('/.netlify/functions/api/')) {
    return `/api/${path.slice('/.netlify/functions/api/'.length)}`;
  }
  if (path === '/api' || path.startsWith('/api/')) {
    return path;
  }
  return path.startsWith('/') ? `/api${path}` : `/api/${path}`;
}

export interface CreateNetlifyApiOptions {
  dataDir?: string;
  adminSetupKey?: string;
  blobBackendOverride?: AuthBlobBackend | null;
}

export function createNetlifyApiHandler(options: CreateNetlifyApiOptions = {}): Handler {
  let activeBlobBackend: AuthBlobBackend | null = options.blobBackendOverride ?? null;

  const { app } = createServerApp({
    dataDir: options.dataDir,
    adminSetupKey: options.adminSetupKey,
    serverless: true,
    getBlobBackend: () => activeBlobBackend,
  });

  const wrappedApp = serverless(app);

  return async (
    event: HandlerEvent,
    context: HandlerContext
  ): Promise<HandlerResponse> => {
    if (options.blobBackendOverride === undefined) {
      activeBlobBackend = null;
      try {
        const lambdaEvent = event as HandlerEvent & { blobs?: string };
        const hasLambdaBlobs = Boolean(lambdaEvent.blobs);
        const siteID = process.env.NETLIFY_SITE_ID?.trim();
        const token = process.env.NETLIFY_AUTH_TOKEN?.trim() || process.env.NETLIFY_BLOBS_TOKEN?.trim();

        if (hasLambdaBlobs) {
          connectLambda(lambdaEvent as unknown as Parameters<typeof connectLambda>[0]);
        }

        if (hasLambdaBlobs || globalThis.netlifyBlobsContext || (siteID && token)) {
          const store =
            siteID && token && !hasLambdaBlobs && !globalThis.netlifyBlobsContext
              ? getStore({ name: BLOB_STORE_NAME, consistency: 'strong', siteID, token })
              : getStore({ name: BLOB_STORE_NAME, consistency: 'strong' });

          activeBlobBackend = {
            async read(): Promise<PersistedStoreShape | null> {
              try {
                const data = await store.get(BLOB_STORE_KEY, { type: 'json' });
                return (data as PersistedStoreShape | null) ?? null;
              } catch {
                return null;
              }
            },
            async write(state: PersistedStoreShape): Promise<void> {
              await store.setJSON(BLOB_STORE_KEY, state);
            },
          };
        }
      } catch {
        // Fallback to writable /tmp directory + env admin when Netlify Blobs context is absent
        activeBlobBackend = null;
      }
    }

    const normalizedPath = normalizeNetlifyApiPath(event.path);
    const normalizedEvent: HandlerEvent = {
      ...event,
      path: normalizedPath,
    };

    const result = (await wrappedApp(normalizedEvent, context)) as HandlerResponse;
    return result;
  };
}

export const handler: Handler = createNetlifyApiHandler();

import { connectLambda, getStore } from '@netlify/blobs';
import type { Handler, HandlerContext, HandlerEvent, HandlerResponse } from '@netlify/functions';
import { ApiRuntimeContext, handleApiRequest, normalizeApiPath } from '../../server/apiHandler.ts';
import { type AuthBlobBackend, type PersistedStoreShape, ServerAuthStore } from '../../server/store.ts';

const BLOB_STORE_NAME = 'tantanavola-auth';
const BLOB_STORE_KEY = 'auth-store-v1';

export interface CreateNetlifyApiOptions {
  dataDir?: string;
  adminSetupKey?: string;
  blobBackendOverride?: AuthBlobBackend | null;
}

function collectNormalizedHeaders(event: HandlerEvent): Record<string, string> {
  const out: Record<string, string> = {};
  if (event.headers) {
    for (const [k, v] of Object.entries(event.headers)) {
      if (typeof v === 'string' && v) {
        out[k.toLowerCase()] = v;
      }
    }
  }
  if (event.multiValueHeaders) {
    for (const [k, v] of Object.entries(event.multiValueHeaders)) {
      if (Array.isArray(v) && v.length > 0) {
        const lower = k.toLowerCase();
        if (!out[lower]) {
          out[lower] = v.join('; ');
        }
      }
    }
  }
  return out;
}

function decodeEventBody(event: HandlerEvent): string {
  if (!event.body) return '';
  if (event.isBase64Encoded) {
    return Buffer.from(event.body, 'base64').toString('utf8');
  }
  return event.body;
}

export type NetlifySyncHandler = (
  event: HandlerEvent,
  context: HandlerContext
) => Promise<HandlerResponse>;

export function createNetlifyApiHandler(options: CreateNetlifyApiOptions = {}): NetlifySyncHandler {
  let activeBlobBackend: AuthBlobBackend | null = options.blobBackendOverride ?? null;

  const store = new ServerAuthStore({
    dataDir: options.dataDir,
    adminSetupKey: options.adminSetupKey,
    serverless: true,
    getBlobBackend: () => activeBlobBackend,
  });
  const runtimeCtx = new ApiRuntimeContext();

  return async (
    event: HandlerEvent,
    _context: HandlerContext
  ): Promise<HandlerResponse> => {
    if (options.blobBackendOverride === undefined) {
      activeBlobBackend = null;
      try {
        const lambdaEvent = event as HandlerEvent & { blobs?: string };
        const hasLambdaBlobs = Boolean(lambdaEvent.blobs);
        const siteID = process.env.NETLIFY_SITE_ID?.trim();
        const token =
          process.env.NETLIFY_AUTH_TOKEN?.trim() || process.env.NETLIFY_BLOBS_TOKEN?.trim();

        if (hasLambdaBlobs) {
          connectLambda(lambdaEvent as unknown as Parameters<typeof connectLambda>[0]);
        }

        if (hasLambdaBlobs || globalThis.netlifyBlobsContext || (siteID && token)) {
          const blobStore =
            siteID && token && !hasLambdaBlobs && !globalThis.netlifyBlobsContext
              ? getStore({ name: BLOB_STORE_NAME, consistency: 'strong', siteID, token })
              : getStore({ name: BLOB_STORE_NAME, consistency: 'strong' });

          activeBlobBackend = {
            async read(): Promise<PersistedStoreShape | null> {
              try {
                const data = await blobStore.get(BLOB_STORE_KEY, { type: 'json' });
                return (data as PersistedStoreShape | null) ?? null;
              } catch (err) {
                console.error(
                  '[TantanaVola Blobs] Read error:',
                  err instanceof Error ? err.message : err
                );
                throw err;
              }
            },
            async write(state: PersistedStoreShape): Promise<void> {
              await blobStore.setJSON(BLOB_STORE_KEY, state);
            },
          };
        }
      } catch (err) {
        console.warn(
          '[TantanaVola Blobs] Falling back to serverless temp store:',
          err instanceof Error ? err.message : err
        );
        activeBlobBackend = null;
      }
    }

    const headers = collectNormalizedHeaders(event);
    const bodyText = decodeEventBody(event);
    const ip =
      headers['x-nf-client-connection-ip'] ||
      headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      'unknown';

    const result = await handleApiRequest(
      {
        method: event.httpMethod || 'GET',
        path: normalizeApiPath(event.path),
        headers,
        bodyText,
        ip,
      },
      store,
      runtimeCtx
    );

    const outHeaders: Record<string, string> = { ...result.headers };
    const cookies = result.multiValueHeaders?.['set-cookie'];
    if (cookies && cookies.length === 1) {
      outHeaders['set-cookie'] = cookies[0];
    }

    return {
      statusCode: result.statusCode,
      headers: outHeaders,
      multiValueHeaders: result.multiValueHeaders,
      body: result.body,
      isBase64Encoded: false,
    };
  };
}

const defaultNetlifyHandler: NetlifySyncHandler = createNetlifyApiHandler();

export const handler: Handler = async (
  event: HandlerEvent,
  context: HandlerContext
): Promise<HandlerResponse> => {
  return defaultNetlifyHandler(event, context);
};

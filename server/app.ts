import express, { type Request, type Response } from 'express';
import { ApiRuntimeContext, handleApiRequest, normalizeApiPath } from './apiHandler.ts';
import { CentralizedLedgerRepository } from './ledgerRepository.ts';
import { type AuthBlobBackend, ServerAuthStore } from './store.ts';

export interface CreateAppOptions {
  dataDir?: string;
  adminSetupKey?: string;
  serverless?: boolean;
  getBlobBackend?: () => AuthBlobBackend | null;
}

export function createServerApp(options?: CreateAppOptions): {
  app: express.Express;
  store: ServerAuthStore;
  ledgerRepo: CentralizedLedgerRepository;
} {
  const store = new ServerAuthStore({
    dataDir: options?.dataDir,
    adminSetupKey: options?.adminSetupKey,
    serverless: options?.serverless,
    getBlobBackend: options?.getBlobBackend,
  });
  const ledgerRepo = new CentralizedLedgerRepository({
    dataDir: store.getDataDir(),
  });
  const runtimeCtx = new ApiRuntimeContext();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  const dispatchToApiHandler = async (req: Request, res: Response) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers[k] = v;
      else if (Array.isArray(v)) headers[k] = v.join(', ');
    }
    if (!headers['x-forwarded-proto'] && (req.secure || req.protocol === 'https')) {
      headers['x-forwarded-proto'] = 'https';
    }

    const result = await handleApiRequest(
      {
        method: req.method,
        path: normalizeApiPath(req.originalUrl || req.url),
        headers,
        parsedBody: req.body,
        ip: req.ip,
      },
      store,
      runtimeCtx,
      ledgerRepo
    );

    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
    if (result.multiValueHeaders?.['set-cookie']?.length) {
      res.setHeader('Set-Cookie', result.multiValueHeaders['set-cookie']);
    }
    res.status(result.statusCode).send(result.body);
  };

  app.all('/api', dispatchToApiHandler);
  app.all('/api/*', dispatchToApiHandler);
  app.all('/.netlify/functions/api', dispatchToApiHandler);
  app.all('/.netlify/functions/api/*', dispatchToApiHandler);

  return { app, store, ledgerRepo };
}

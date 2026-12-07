import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { attachAuth, authCookieParser, createAuthRouter, getSessionSecret } from './auth';
import { startScheduledJobs } from './cron';
import { purgeOldActivity } from './activity';
import { bootstrapAdmin, initDb } from './db';
import { loadShiftConfig } from './shiftConfig';
import { createApiRouter } from './routes/api';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

export function createApp() {
  const app = express();
  // Number of reverse proxies in front of the app (NPM = 1). Decides req.ip, which the
  // per-user IP allowlist and the login rate limit rely on. Override with TRUST_PROXY.
  const trustProxy = process.env.TRUST_PROXY ?? '1';
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  // Routes that carry a base64 PDF have their own larger JSON parser.
  const jsonParser = express.json({ limit: '1mb' });
  const ownParser = (p: string) => p === '/api/email/send-report' || /^\/api\/reports\/[^/]+\/email$/.test(p);
  app.use((req, res, next) => (ownParser(req.path) ? next() : jsonParser(req, res, next)));
  app.use(authCookieParser);
  app.use(attachAuth);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api', createApiRouter());

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const msg = err instanceof Error ? err.message : 'Lỗi máy chủ nội bộ.';
      res.status(400).json({ error: msg });
      return;
    }
    next(err);
  });

  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const port = Number(process.env.PORT || 3001);

if (process.env.NODE_ENV !== 'test') {
  if (process.env.NODE_ENV === 'production') {
    getSessionSecret(); // fail fast on a missing/weak SESSION_SECRET
  }
  const db = initDb();
  bootstrapAdmin(db);
  loadShiftConfig();
  purgeOldActivity();
  startScheduledJobs();
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

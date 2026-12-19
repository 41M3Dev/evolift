import { existsSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Config } from './config.ts';
import type { Db } from './db/knex.ts';
import { csrfGuard, requireAuth } from './middleware/auth.ts';
import { errorHandler, notFound } from './middleware/errors.ts';
import { authRouter } from './routes/auth.ts';
import { resourcesRouter } from './routes/resources.ts';
import { syncRouter } from './routes/sync.ts';

export function createApp(db: Db, config: Config): Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          // Les bibliothèques de graphiques positionnent les éléments avec des attributs style inline.
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'font-src': ["'self'"],
          'connect-src': ["'self'"],
          'worker-src': ["'self'"],
          'manifest-src': ["'self'"],
          'object-src': ["'none'"],
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': null,
        },
      },
      // HSTS n'a de sens que si l'app est réellement servie en HTTPS.
      strictTransportSecurity: config.cookieSecure,
    }),
  );
  app.use(compression());

  // ---- API ----
  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  if (config.rateLimit) {
    api.use(
      rateLimit({
        windowMs: 60 * 1000,
        limit: 600,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: 'Trop de requêtes, ralentissez.' },
      }),
    );
  }
  // Les photos de progression transitent en data URL dans les lots de synchro, d'où la limite généreuse.
  api.use(express.json({ limit: '12mb' }));
  api.use(cookieParser());
  api.use(csrfGuard(config));

  api.get('/health', async (_req, res) => {
    await db.raw('select 1');
    res.json({ status: 'ok' });
  });
  api.use('/auth', authRouter(db, config));
  api.use('/sync', requireAuth(db, config), syncRouter(db));
  api.use('/v1', requireAuth(db, config), resourcesRouter(db));
  api.use(notFound);
  app.use('/api', api);

  // ---- Frontend compilé (production) ----
  const staticDir = config.staticDir;
  if (staticDir && existsSync(path.join(staticDir, 'index.html'))) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders: (res, filePath) => {
          // Les bundles hachés ne changent jamais ; la structure, le service worker et le manifeste doivent être revalidés.
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

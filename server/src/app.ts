import { existsSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import db from './config/database.ts';
import config from './config/env.ts';
import csrf from './middlewares/csrf.ts';
import { errorHandler, notFound } from './middlewares/errors.ts';
import limiter from './middlewares/limiter.ts';
import authRoutes from './routes/auth.ts';
import catalogRoutes from './routes/catalog.ts';
import resourceRoutes from './routes/resources.ts';
import syncRoutes from './routes/sync.ts';

const app = express();

app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

// Sécurité headers HTTP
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
app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/api', limiter(600, 1, 'Trop de requêtes, ralentissez.'));
// Les photos de progression transitent en data URL dans les lots de synchro, d'où la limite généreuse.
app.use('/api', express.json({ limit: '12mb' }), cookieParser(), csrf);

app.get('/api/health', async (_req, res) => {
    await db.raw('select 1');
    return res.status(200).json({ status: 'ok' });
});
app.use('/api/auth', authRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/v1', resourceRoutes);
app.use('/api', notFound);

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

export default app;

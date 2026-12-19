import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db/knex.ts';
import { migrationSource } from './db/migrations/index.ts';
import { purgeExpiredSessions } from './services/sessions.ts';

const config = loadConfig();
// Servir le frontend compilé quand il existe à côté du serveur (déploiement en un seul processus).
const defaultStatic = path.resolve(import.meta.dirname, '../../client/dist');
if (!config.staticDir && config.env === 'production' && existsSync(defaultStatic)) {
  config.staticDir = defaultStatic;
}

const db = createDb(config.databaseUrl);

// Appliquer les migrations en attente au démarrage permet de déployer en une seule commande.
const [, applied] = await db.migrate.latest({ migrationSource });
if (applied.length) console.log(`Migrations appliquées : ${applied.join(', ')}`);

const app = createApp(db, config);
const server = app.listen(config.port, () => {
  console.log(`KORVYXA API prête sur http://localhost:${config.port} (${config.env})`);
});

const purgeTimer = setInterval(() => void purgeExpiredSessions(db).catch(() => {}), 6 * 60 * 60 * 1000);
purgeTimer.unref();

async function shutdown(): Promise<void> {
  clearInterval(purgeTimer);
  server.close();
  await db.destroy();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

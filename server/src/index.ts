import app from './app.ts';
import db from './config/database.ts';
import config from './config/env.ts';
import { migrationSource } from './db/migrations/index.ts';
import SessionModel from './models/SessionModel.ts';
import { importCatalog } from './services/catalog.ts';

// Appliquer les migrations en attente au démarrage permet de déployer en une seule commande.
const [, applied] = await db.migrate.latest({ migrationSource });
if (applied.length) console.log(`Migrations appliquées : ${applied.join(', ')}`);

const catalogSize = await importCatalog();
console.log(`Catalogue d'exercices à jour : ${catalogSize} exercices`);

const server = app.listen(config.port, () => {
    console.log(`KORVYXA API prête sur http://localhost:${config.port} (${config.env})`);
});

// Nettoyage des sessions expirées toutes les 6 heures.
const purgeTimer = setInterval(() => void SessionModel.deleteExpired().catch(() => {}), 6 * 60 * 60 * 1000);
purgeTimer.unref();

const shutdown = async () => {
    clearInterval(purgeTimer);
    server.close();
    await db.destroy();
    process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

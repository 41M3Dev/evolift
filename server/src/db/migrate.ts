// CLI : `node src/db/migrate.ts` (dernière version) ou `node src/db/migrate.ts rollback`.
import db from '../config/database.ts';
import { migrationSource } from './migrations/index.ts';

try {
  const command = process.argv[2] ?? 'latest';
  if (command === 'rollback') {
    const [batch, names] = await db.migrate.rollback({ migrationSource });
    console.log(names.length ? `Batch ${batch} annulé : ${names.join(', ')}` : 'Rien à annuler.');
  } else {
    const [batch, names] = await db.migrate.latest({ migrationSource });
    console.log(names.length ? `Batch ${batch} appliqué : ${names.join(', ')}` : 'Base de données déjà à jour.');
  }
} finally {
  await db.destroy();
}

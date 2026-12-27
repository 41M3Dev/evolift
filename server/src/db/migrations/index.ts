import type { Knex } from 'knex';
import * as m001 from './001_init.ts';
import * as m002 from './002_exercise_catalog.ts';

interface MigrationModule {
  up(knex: Knex): Promise<void>;
  down(knex: Knex): Promise<void>;
}

// Les migrations sont importées statiquement pour s'exécuter de la même façon sous Node pur (type stripping)
// en développement, en test et en production, sans dépendre du chargeur de fichiers de Knex.
const MIGRATIONS: Array<{ name: string; module: MigrationModule }> = [
  { name: '001_init', module: m001 },
  { name: '002_exercise_catalog', module: m002 },
];

export const migrationSource: Knex.MigrationSource<{ name: string; module: MigrationModule }> = {
  getMigrations: async () => MIGRATIONS,
  getMigrationName: (migration) => migration.name,
  getMigration: async (migration) => migration.module,
};

import type { Knex } from 'knex';
import { EQUIPMENT, MUSCLE_GROUPS, TRACKING_MODES } from '@korvyxa/shared';

const oneOf = (column: string, values: readonly string[]) =>
  `${column} in (${values.map((v) => `'${v}'`).join(', ')})`;

/** Catalogue commun à tous les comptes, en lecture seule : hors du registre de synchronisation. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('exercise_catalog', (t) => {
    // Identifiant d'origine de free-exercise-db (ex. « Barbell_Squat »).
    t.text('id').primary();
    t.text('name_en').notNullable();
    t.text('name_fr').nullable();
    t.text('muscle_group').notNullable();
    t.jsonb('primary_muscles').notNullable().defaultTo('[]');
    t.jsonb('secondary_muscles').notNullable().defaultTo('[]');
    t.text('equipment').notNullable();
    t.text('tracking_mode').notNullable();
    t.text('category').notNullable();
    t.text('level').notNullable();
    t.jsonb('instructions').notNullable().defaultTo('[]');
    t.check(oneOf('muscle_group', MUSCLE_GROUPS));
    t.check(oneOf('equipment', EQUIPMENT));
    t.check(oneOf('tracking_mode', TRACKING_MODES));
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('exercise_catalog');
}

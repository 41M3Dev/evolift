import type { Knex } from 'knex';
import {
  CARDIO_TYPES,
  EQUIPMENT,
  EVENT_KINDS,
  EVENT_STATUSES,
  GOAL_STATUSES,
  GOAL_TYPES,
  MEALS,
  MUSCLE_GROUPS,
  PERIOD_KEYS,
  PHOTO_POSES,
  TRACKING_MODES,
  WORKOUT_CATEGORIES,
  WORKOUT_STATUSES,
} from '@korvyxa/shared';

type Table = Knex.CreateTableBuilder;

/**
 * Crée une table appartenant à un utilisateur avec les métadonnées de synchro communes à toutes les tables :
 * pierre tombale de suppression logique, version pour la concurrence optimiste et séquence globale de modifications.
 * `unique (user_id, id)` permet aux enfants de référencer leur parent avec une clé étrangère composite,
 * pour qu'une ligne ne puisse jamais pointer vers les données d'un autre utilisateur.
 */
async function syncTable(knex: Knex, name: string, define: (t: Table) => void): Promise<void> {
  await knex.schema.createTable(name, (t) => {
    t.uuid('id').primary();
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    define(t);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('deleted_at', { useTz: true }).nullable();
    t.integer('version').notNullable().defaultTo(1);
    t.bigInteger('server_seq').notNullable().defaultTo(knex.raw("nextval('sync_seq')"));
    t.unique(['user_id', 'id']);
    t.index(['user_id', 'server_seq']);
  });
}

/** Clé étrangère composite vers une ligne parente appartenant au même utilisateur. */
function parent(t: Table, column: string, parentTable: string, nullable = false): void {
  const col = t.uuid(column);
  if (!nullable) col.notNullable();
  t.foreign(['user_id', column]).references(['user_id', 'id']).inTable(parentTable);
  t.index(['user_id', column]);
}

const oneOf = (column: string, values: readonly string[]) =>
  `${column} in (${values.map((v) => `'${v}'`).join(', ')})`;
const between = (column: string, min: number, max: number) =>
  `${column} is null or (${column} >= ${min} and ${column} <= ${max})`;
const nonNegative = (column: string) => `${column} is null or ${column} >= 0`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw('create sequence sync_seq as bigint');

  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.text('email').notNullable().unique();
    t.text('password_hash').notNullable();
    t.text('display_name').notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.check('email = lower(email)', [], 'users_email_lowercase');
  });

  await knex.schema.createTable('sessions', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    // SHA-256 du jeton du cookie : une fuite de la base n'expose pas de jetons de session utilisables.
    t.text('token_hash').notNullable().unique();
    t.text('user_agent').notNullable().defaultTo('');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.index(['user_id']);
    t.index(['expires_at']);
  });

  await syncTable(knex, 'settings', (t) => {
    t.jsonb('nutrition_targets').notNullable().defaultTo('{}');
    t.jsonb('dashboard_widgets').notNullable().defaultTo('[]');
    t.text('dashboard_period').notNullable().defaultTo('30d');
    t.jsonb('custom_measurements').notNullable().defaultTo('[]');
    t.jsonb('custom_cardio_types').notNullable().defaultTo('[]');
    t.integer('rest_timer_sec').notNullable().defaultTo(90);
    t.unique(['user_id'], { indexName: 'settings_one_per_user' });
    t.check(oneOf('dashboard_period', PERIOD_KEYS));
    t.check('rest_timer_sec >= 0');
  });

  await syncTable(knex, 'body_measurements', (t) => {
    t.date('date').notNullable();
    t.double('weight_kg');
    t.double('body_fat_pct');
    t.double('muscle_pct');
    t.double('water_pct');
    t.double('waist_cm');
    t.double('chest_cm');
    t.double('arm_cm');
    t.double('thigh_cm');
    t.double('hips_cm');
    t.jsonb('custom').notNullable().defaultTo('{}');
    t.text('note').notNullable().defaultTo('');
    t.index(['user_id', 'date']);
    t.check('weight_kg is null or weight_kg > 0');
    t.check(between('body_fat_pct', 0, 100));
    t.check(between('muscle_pct', 0, 100));
    t.check(between('water_pct', 0, 100));
    for (const c of ['waist_cm', 'chest_cm', 'arm_cm', 'thigh_cm', 'hips_cm']) t.check(nonNegative(c));
  });

  await syncTable(knex, 'progress_photos', (t) => {
    t.date('date').notNullable();
    t.text('pose').notNullable().defaultTo('front');
    t.text('note').notNullable().defaultTo('');
    t.text('image_data').notNullable();
    t.integer('width').notNullable();
    t.integer('height').notNullable();
    t.index(['user_id', 'date']);
    t.check(oneOf('pose', PHOTO_POSES));
  });

  await syncTable(knex, 'exercises', (t) => {
    t.text('name').notNullable();
    t.text('muscle_group').notNullable();
    t.text('equipment').notNullable().defaultTo('other');
    t.text('tracking_mode').notNullable().defaultTo('weight_reps');
    t.text('notes').notNullable().defaultTo('');
    t.boolean('is_custom').notNullable().defaultTo(true);
    t.boolean('archived').notNullable().defaultTo(false);
    t.check(oneOf('muscle_group', MUSCLE_GROUPS));
    t.check(oneOf('equipment', EQUIPMENT));
    t.check(oneOf('tracking_mode', TRACKING_MODES));
  });

  await syncTable(knex, 'programs', (t) => {
    t.text('name').notNullable();
    t.text('description').notNullable().defaultTo('');
    t.boolean('is_active').notNullable().defaultTo(false);
  });

  await syncTable(knex, 'workout_templates', (t) => {
    parent(t, 'program_id', 'programs', true);
    t.text('name').notNullable();
    t.text('category').notNullable().defaultTo('custom');
    t.text('notes').notNullable().defaultTo('');
    t.integer('position').notNullable().defaultTo(0);
    t.check(oneOf('category', WORKOUT_CATEGORIES));
  });

  await syncTable(knex, 'template_exercises', (t) => {
    parent(t, 'template_id', 'workout_templates');
    parent(t, 'exercise_id', 'exercises');
    t.integer('position').notNullable().defaultTo(0);
    t.integer('target_sets').notNullable().defaultTo(3);
    t.text('target_reps').notNullable().defaultTo('');
    t.double('target_weight_kg');
    t.integer('target_duration_sec');
    t.integer('rest_sec');
    t.text('notes').notNullable().defaultTo('');
    t.check('target_sets >= 1');
    t.check(nonNegative('target_weight_kg'));
    t.check(nonNegative('target_duration_sec'));
    t.check(nonNegative('rest_sec'));
  });

  await syncTable(knex, 'workouts', (t) => {
    parent(t, 'template_id', 'workout_templates', true);
    t.text('name').notNullable();
    t.text('category').notNullable().defaultTo('custom');
    t.date('date').notNullable();
    t.timestamp('started_at', { useTz: true });
    t.timestamp('ended_at', { useTz: true });
    t.double('duration_min');
    t.text('status').notNullable().defaultTo('completed');
    t.double('rpe');
    t.text('notes').notNullable().defaultTo('');
    t.index(['user_id', 'date']);
    t.check(oneOf('category', WORKOUT_CATEGORIES));
    t.check(oneOf('status', WORKOUT_STATUSES));
    t.check(nonNegative('duration_min'));
    t.check(between('rpe', 1, 10));
  });

  await syncTable(knex, 'workout_exercises', (t) => {
    parent(t, 'workout_id', 'workouts');
    parent(t, 'exercise_id', 'exercises');
    t.integer('position').notNullable().defaultTo(0);
    t.integer('rest_sec');
    t.double('rpe');
    t.text('notes').notNullable().defaultTo('');
    t.check(nonNegative('rest_sec'));
    t.check(between('rpe', 1, 10));
  });

  await syncTable(knex, 'workout_sets', (t) => {
    parent(t, 'workout_exercise_id', 'workout_exercises');
    t.integer('position').notNullable().defaultTo(0);
    t.integer('reps');
    t.double('weight_kg');
    t.integer('duration_sec');
    t.double('distance_m');
    t.double('rpe');
    t.boolean('is_warmup').notNullable().defaultTo(false);
    t.boolean('completed').notNullable().defaultTo(true);
    t.text('note').notNullable().defaultTo('');
    for (const c of ['reps', 'weight_kg', 'duration_sec', 'distance_m']) t.check(nonNegative(c));
    t.check(between('rpe', 1, 10));
  });

  await syncTable(knex, 'events', (t) => {
    t.text('name').notNullable();
    t.text('kind').notNullable().defaultTo('other');
    t.date('event_date').notNullable();
    t.date('prep_start_date');
    t.double('distance_km');
    t.integer('target_time_sec');
    t.integer('result_time_sec');
    t.text('location').notNullable().defaultTo('');
    t.text('status').notNullable().defaultTo('upcoming');
    t.text('notes').notNullable().defaultTo('');
    t.check(oneOf('kind', EVENT_KINDS));
    t.check(oneOf('status', EVENT_STATUSES));
    for (const c of ['distance_km', 'target_time_sec', 'result_time_sec']) t.check(nonNegative(c));
  });

  await syncTable(knex, 'event_milestones', (t) => {
    parent(t, 'event_id', 'events');
    t.text('title').notNullable();
    t.date('due_date');
    t.boolean('done').notNullable().defaultTo(false);
    t.integer('position').notNullable().defaultTo(0);
  });

  await syncTable(knex, 'cardio_activities', (t) => {
    t.text('type').notNullable();
    t.text('custom_label').notNullable().defaultTo('');
    t.date('date').notNullable();
    t.double('distance_km');
    t.integer('duration_sec').notNullable();
    t.integer('avg_hr');
    t.integer('max_hr');
    t.double('calories');
    t.double('elevation_m');
    t.double('rpe');
    parent(t, 'event_id', 'events', true);
    t.text('notes').notNullable().defaultTo('');
    t.index(['user_id', 'date']);
    t.check(oneOf('type', CARDIO_TYPES));
    t.check('duration_sec > 0');
    for (const c of ['distance_km', 'avg_hr', 'max_hr', 'calories', 'elevation_m']) t.check(nonNegative(c));
    t.check(between('rpe', 1, 10));
  });

  await syncTable(knex, 'foods', (t) => {
    t.text('name').notNullable();
    t.text('serving_label').notNullable().defaultTo('1 portion');
    t.double('calories').notNullable().defaultTo(0);
    t.double('protein_g').notNullable().defaultTo(0);
    t.double('carbs_g').notNullable().defaultTo(0);
    t.double('fat_g').notNullable().defaultTo(0);
    t.double('fiber_g').notNullable().defaultTo(0);
    t.boolean('favorite').notNullable().defaultTo(false);
    for (const c of ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']) t.check(`${c} >= 0`);
  });

  await syncTable(knex, 'meal_entries', (t) => {
    t.date('date').notNullable();
    t.text('meal').notNullable();
    t.text('name').notNullable();
    parent(t, 'food_id', 'foods', true);
    t.double('quantity').notNullable().defaultTo(1);
    t.double('calories').notNullable().defaultTo(0);
    t.double('protein_g').notNullable().defaultTo(0);
    t.double('carbs_g').notNullable().defaultTo(0);
    t.double('fat_g').notNullable().defaultTo(0);
    t.double('fiber_g').notNullable().defaultTo(0);
    t.index(['user_id', 'date']);
    t.check(oneOf('meal', MEALS));
    for (const c of ['quantity', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']) t.check(`${c} >= 0`);
  });

  await syncTable(knex, 'water_logs', (t) => {
    t.date('date').notNullable();
    t.integer('amount_ml').notNullable();
    t.index(['user_id', 'date']);
    t.check('amount_ml > 0');
  });

  await syncTable(knex, 'recovery_logs', (t) => {
    t.date('date').notNullable();
    t.integer('sleep_min');
    t.integer('sleep_quality');
    t.integer('fatigue');
    t.integer('energy');
    t.integer('soreness');
    t.integer('recovery');
    t.integer('resting_hr');
    t.text('note').notNullable().defaultTo('');
    t.index(['user_id', 'date']);
    t.check(between('sleep_min', 0, 1440));
    for (const c of ['sleep_quality', 'fatigue', 'energy', 'soreness', 'recovery']) t.check(between(c, 1, 5));
    t.check(nonNegative('resting_hr'));
  });

  await syncTable(knex, 'goals', (t) => {
    t.text('type').notNullable();
    t.text('title').notNullable();
    t.text('metric').notNullable().defaultTo('');
    parent(t, 'exercise_id', 'exercises', true);
    t.double('start_value').notNullable();
    t.double('target_value').notNullable();
    t.text('unit').notNullable().defaultTo('');
    t.date('start_date').notNullable();
    t.date('target_date');
    t.text('status').notNullable().defaultTo('active');
    t.text('notes').notNullable().defaultTo('');
    t.check(oneOf('type', GOAL_TYPES));
    t.check(oneOf('status', GOAL_STATUSES));
  });

  await syncTable(knex, 'goal_checkins', (t) => {
    parent(t, 'goal_id', 'goals');
    t.date('date').notNullable();
    t.double('value').notNullable();
    t.text('note').notNullable().defaultTo('');
  });
}

export async function down(knex: Knex): Promise<void> {
  const tables = [
    'goal_checkins',
    'goals',
    'recovery_logs',
    'water_logs',
    'meal_entries',
    'foods',
    'cardio_activities',
    'event_milestones',
    'events',
    'workout_sets',
    'workout_exercises',
    'workouts',
    'template_exercises',
    'workout_templates',
    'programs',
    'exercises',
    'progress_photos',
    'body_measurements',
    'settings',
    'sessions',
    'users',
  ];
  for (const table of tables) await knex.schema.dropTableIfExists(table);
  await knex.raw('drop sequence if exists sync_seq');
}

// Source unique de vérité pour chaque table appartenant à l'utilisateur (« synchronisée ») :
// les schémas Zod valident les données côté client (formulaires, imports) comme côté serveur (API),
// et le registre pilote le moteur de synchro générique, les ressources REST et les règles de cascade.
import { z } from 'zod';
import {
  CARDIO_TYPES,
  DASHBOARD_WIDGETS,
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
} from './enums.ts';

// ---------- Utilitaires de champs ----------

export const zId = z.uuid();
/** Jour calendaire dans le fuseau local de l'utilisateur, par ex. « 2026-11-16 ». */
export const zDate = z.iso.date();
export const zDateTime = z.iso.datetime({ offset: true });

const text = (max: number) => z.string().trim().max(max);
const name = (max = 120) => z.string().trim().min(1, 'Champ requis').max(max);
const notes = text(5000).default('');
const num = (min: number, max: number) => z.number().min(min).max(max);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const optNum = (min: number, max: number) => num(min, max).nullable().default(null);
const optInt = (min: number, max: number) => int(min, max).nullable().default(null);
const optId = zId.nullable().default(null);
const optDate = zDate.nullable().default(null);
const score5 = optInt(1, 5);
const rpe = optNum(1, 10);

// ---------- Schémas des tables (champs de données uniquement ; id/horodatages/version sont des métadonnées de synchro) ----------

export const nutritionTargetsSchema = z.strictObject({
  calories: optNum(0, 20000),
  proteinG: optNum(0, 2000),
  carbsG: optNum(0, 3000),
  fatG: optNum(0, 2000),
  fiberG: optNum(0, 500),
  waterMl: optNum(0, 20000),
});

export const customMeasurementSchema = z.strictObject({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: name(60),
  unit: text(12).default('cm'),
});

export const settingsSchema = z.strictObject({
  nutritionTargets: nutritionTargetsSchema.default({
    calories: null,
    proteinG: null,
    carbsG: null,
    fatG: null,
    fiberG: null,
    waterMl: null,
  }),
  dashboardWidgets: z.array(z.enum(DASHBOARD_WIDGETS)).max(20).default([...DASHBOARD_WIDGETS]),
  dashboardPeriod: z.enum(PERIOD_KEYS).default('30d'),
  customMeasurements: z.array(customMeasurementSchema).max(30).default([]),
  customCardioTypes: z.array(name(40)).max(30).default([]),
  restTimerSec: int(0, 3600).default(90),
});

export const bodyMeasurementSchema = z.strictObject({
  date: zDate,
  weightKg: optNum(20, 400),
  bodyFatPct: optNum(1, 75),
  musclePct: optNum(5, 95),
  waterPct: optNum(10, 90),
  waistCm: optNum(20, 300),
  chestCm: optNum(20, 300),
  armCm: optNum(5, 150),
  thighCm: optNum(10, 200),
  hipsCm: optNum(20, 300),
  custom: z.record(z.string().regex(/^[a-z0-9_]{1,40}$/), num(0, 100000)).default({}),
  note: notes,
});

export const progressPhotoSchema = z.strictObject({
  date: zDate,
  pose: z.enum(PHOTO_POSES).default('front'),
  note: notes,
  // Data URL JPEG/WebP/PNG, redimensionnée côté client avant l'enregistrement.
  imageData: z
    .string()
    .max(4_000_000, 'Image trop volumineuse')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Format image invalide'),
  width: int(1, 10000),
  height: int(1, 10000),
});

export const exerciseSchema = z.strictObject({
  name: name(),
  muscleGroup: z.enum(MUSCLE_GROUPS),
  equipment: z.enum(EQUIPMENT).default('other'),
  trackingMode: z.enum(TRACKING_MODES).default('weight_reps'),
  notes,
  isCustom: z.boolean().default(true),
  archived: z.boolean().default(false),
});

export const programSchema = z.strictObject({
  name: name(),
  description: notes,
  isActive: z.boolean().default(false),
});

export const workoutTemplateSchema = z.strictObject({
  programId: optId,
  name: name(),
  category: z.enum(WORKOUT_CATEGORIES).default('custom'),
  notes,
  position: int(0, 100000).default(0),
});

export const templateExerciseSchema = z.strictObject({
  templateId: zId,
  exerciseId: zId,
  position: int(0, 100000).default(0),
  targetSets: int(1, 50).default(3),
  targetReps: text(20).default(''),
  targetWeightKg: optNum(0, 2000),
  targetDurationSec: optInt(0, 86400),
  restSec: optInt(0, 3600),
  notes,
});

export const workoutSchema = z.strictObject({
  templateId: optId,
  name: name(),
  category: z.enum(WORKOUT_CATEGORIES).default('custom'),
  date: zDate,
  startedAt: zDateTime.nullable().default(null),
  endedAt: zDateTime.nullable().default(null),
  durationMin: optNum(0, 1440),
  status: z.enum(WORKOUT_STATUSES).default('completed'),
  rpe,
  notes,
});

export const workoutExerciseSchema = z.strictObject({
  workoutId: zId,
  exerciseId: zId,
  position: int(0, 100000).default(0),
  restSec: optInt(0, 3600),
  rpe,
  notes,
});

export const workoutSetSchema = z.strictObject({
  workoutExerciseId: zId,
  position: int(0, 100000).default(0),
  reps: optInt(0, 10000),
  weightKg: optNum(0, 2000),
  durationSec: optInt(0, 86400),
  distanceM: optNum(0, 1_000_000),
  rpe,
  isWarmup: z.boolean().default(false),
  completed: z.boolean().default(true),
  note: text(500).default(''),
});

export const eventSchema = z.strictObject({
  name: name(),
  kind: z.enum(EVENT_KINDS).default('other'),
  eventDate: zDate,
  prepStartDate: optDate,
  distanceKm: optNum(0, 10000),
  targetTimeSec: optInt(0, 1_000_000),
  resultTimeSec: optInt(0, 1_000_000),
  location: text(200).default(''),
  status: z.enum(EVENT_STATUSES).default('upcoming'),
  notes,
});

export const eventMilestoneSchema = z.strictObject({
  eventId: zId,
  title: name(200),
  dueDate: optDate,
  done: z.boolean().default(false),
  position: int(0, 100000).default(0),
});

export const cardioActivitySchema = z.strictObject({
  type: z.enum(CARDIO_TYPES),
  customLabel: text(40).default(''),
  date: zDate,
  distanceKm: optNum(0, 10000),
  durationSec: int(1, 1_000_000),
  avgHr: optInt(20, 260),
  maxHr: optInt(20, 260),
  calories: optNum(0, 50000),
  elevationM: optNum(0, 30000),
  rpe,
  eventId: optId,
  notes,
});

export const foodSchema = z.strictObject({
  name: name(),
  servingLabel: text(60).default('1 portion'),
  calories: num(0, 20000).default(0),
  proteinG: num(0, 2000).default(0),
  carbsG: num(0, 3000).default(0),
  fatG: num(0, 2000).default(0),
  fiberG: num(0, 500).default(0),
  favorite: z.boolean().default(false),
});

export const mealEntrySchema = z.strictObject({
  date: zDate,
  meal: z.enum(MEALS),
  name: name(),
  foodId: optId,
  quantity: num(0, 1000).default(1),
  // Totaux de l'entrée (déjà multipliés par la quantité).
  calories: num(0, 50000).default(0),
  proteinG: num(0, 5000).default(0),
  carbsG: num(0, 5000).default(0),
  fatG: num(0, 5000).default(0),
  fiberG: num(0, 1000).default(0),
});

export const waterLogSchema = z.strictObject({
  date: zDate,
  amountMl: int(1, 10000),
});

export const recoveryLogSchema = z.strictObject({
  date: zDate,
  sleepMin: optInt(0, 1440),
  sleepQuality: score5,
  fatigue: score5,
  energy: score5,
  soreness: score5,
  recovery: score5,
  restingHr: optInt(20, 200),
  note: notes,
});

export const goalSchema = z.strictObject({
  type: z.enum(GOAL_TYPES),
  title: name(160),
  // Sous-métrique, selon le type (par ex. « bodyFatPct », « run », « calories »).
  metric: text(60).default(''),
  exerciseId: optId,
  startValue: num(-1_000_000, 1_000_000),
  targetValue: num(-1_000_000, 1_000_000),
  unit: text(20).default(''),
  startDate: zDate,
  targetDate: optDate,
  status: z.enum(GOAL_STATUSES).default('active'),
  notes,
});

export const goalCheckinSchema = z.strictObject({
  goalId: zId,
  date: zDate,
  value: num(-1_000_000, 1_000_000),
  note: text(500).default(''),
});

// ---------- Registre ----------

// L'ordre compte : les parents passent avant leurs enfants (ordre de push, création des clés étrangères, restauration).
export const TABLE_NAMES = [
  'settings',
  'body_measurements',
  'progress_photos',
  'exercises',
  'programs',
  'workout_templates',
  'template_exercises',
  'workouts',
  'workout_exercises',
  'workout_sets',
  'events',
  'event_milestones',
  'cardio_activities',
  'foods',
  'meal_entries',
  'water_logs',
  'recovery_logs',
  'goals',
  'goal_checkins',
] as const;
export type TableName = (typeof TABLE_NAMES)[number];

export type OnDelete = 'cascade' | 'set_null' | 'restrict';

export interface ParentRef {
  /** Champ camelCase contenant l'id du parent. */
  field: string;
  /** Nom de la table parente. */
  table: TableName;
  onDelete: OnDelete;
}

export interface TableDef<S extends z.ZodType = z.ZodType> {
  schema: S;
  parents: ParentRef[];
  /** Libellé français utilisé dans le gestionnaire de données et les écrans de conflit. */
  label: string;
  /** Champs stockés en timestamptz (comparés par instant, pas par chaîne). */
  datetimeFields?: string[];
  /** Une ligne par utilisateur, créée par le serveur à l'inscription. */
  singleton?: boolean;
}

export const TABLES = {
  settings: { schema: settingsSchema, parents: [], label: 'Réglages', singleton: true },
  body_measurements: { schema: bodyMeasurementSchema, parents: [], label: 'Mesures corporelles' },
  progress_photos: { schema: progressPhotoSchema, parents: [], label: 'Photos de progression' },
  exercises: { schema: exerciseSchema, parents: [], label: 'Exercices' },
  programs: { schema: programSchema, parents: [], label: 'Programmes' },
  workout_templates: {
    schema: workoutTemplateSchema,
    parents: [{ field: 'programId', table: 'programs', onDelete: 'set_null' }],
    label: 'Séances types',
  },
  template_exercises: {
    schema: templateExerciseSchema,
    parents: [
      { field: 'templateId', table: 'workout_templates', onDelete: 'cascade' },
      { field: 'exerciseId', table: 'exercises', onDelete: 'cascade' },
    ],
    label: 'Exercices des séances types',
  },
  workouts: {
    schema: workoutSchema,
    parents: [{ field: 'templateId', table: 'workout_templates', onDelete: 'set_null' }],
    label: 'Séances',
    datetimeFields: ['startedAt', 'endedAt'],
  },
  workout_exercises: {
    schema: workoutExerciseSchema,
    parents: [
      { field: 'workoutId', table: 'workouts', onDelete: 'cascade' },
      { field: 'exerciseId', table: 'exercises', onDelete: 'restrict' },
    ],
    label: 'Exercices réalisés',
  },
  workout_sets: {
    schema: workoutSetSchema,
    parents: [{ field: 'workoutExerciseId', table: 'workout_exercises', onDelete: 'cascade' }],
    label: 'Séries',
  },
  events: { schema: eventSchema, parents: [], label: 'Événements' },
  event_milestones: {
    schema: eventMilestoneSchema,
    parents: [{ field: 'eventId', table: 'events', onDelete: 'cascade' }],
    label: 'Étapes de préparation',
  },
  cardio_activities: {
    schema: cardioActivitySchema,
    parents: [{ field: 'eventId', table: 'events', onDelete: 'set_null' }],
    label: 'Activités cardio',
  },
  foods: { schema: foodSchema, parents: [], label: 'Aliments' },
  meal_entries: {
    schema: mealEntrySchema,
    parents: [{ field: 'foodId', table: 'foods', onDelete: 'set_null' }],
    label: 'Repas',
  },
  water_logs: { schema: waterLogSchema, parents: [], label: 'Hydratation' },
  recovery_logs: { schema: recoveryLogSchema, parents: [], label: 'Sommeil et récupération' },
  goals: {
    schema: goalSchema,
    parents: [{ field: 'exerciseId', table: 'exercises', onDelete: 'set_null' }],
    label: 'Objectifs',
  },
  goal_checkins: {
    schema: goalCheckinSchema,
    parents: [{ field: 'goalId', table: 'goals', onDelete: 'cascade' }],
    label: "Suivi d'objectifs",
  },
} as const satisfies Record<TableName, TableDef>;

export function isTableName(value: unknown): value is TableName {
  return typeof value === 'string' && (TABLE_NAMES as readonly string[]).includes(value);
}

export function tableDef(table: TableName): TableDef {
  return TABLES[table];
}

/** Champs de données d'une table (type d'entrée accepté par la sortie du schéma). */
export type TableData<T extends TableName> = z.output<(typeof TABLES)[T]['schema']>;

/** Métadonnées de synchro portées par chaque ligne envoyée par le serveur. */
export interface RowMeta {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  serverSeq: number;
}

export type ServerRow<T extends TableName = TableName> = TableData<T> & RowMeta;

/** Enfants qui référencent `table`, avec la règle à appliquer quand une ligne parente est supprimée. */
export function childRefs(table: TableName): Array<ParentRef & { child: TableName }> {
  const out: Array<ParentRef & { child: TableName }> = [];
  for (const child of TABLE_NAMES) {
    for (const ref of tableDef(child).parents) {
      if (ref.table === table) out.push({ ...ref, child });
    }
  }
  return out;
}

// ---------- Protocole de synchro ----------

export const mutationSchema = z.strictObject({
  table: z.string().refine(isTableName, 'Table inconnue'),
  op: z.enum(['upsert', 'delete']),
  id: zId,
  /** Données de la ligne pour les upserts (validées par le schéma de la table). */
  data: z.record(z.string(), z.unknown()).optional(),
  /** Dernière version serveur vue par le client (0 = le client pense que la ligne est nouvelle). */
  baseVersion: z.number().int().min(0),
  /** Écraser la ligne serveur même si sa version a changé (résolution explicite de conflit). */
  force: z.boolean().optional(),
  createdAt: zDateTime.optional(),
  updatedAt: zDateTime.optional(),
});

export interface Mutation {
  table: TableName;
  op: 'upsert' | 'delete';
  id: string;
  data?: Record<string, unknown>;
  baseVersion: number;
  force?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const pushSchema = z.strictObject({
  mutations: z.array(mutationSchema).min(1).max(500),
});

export type MutationResult =
  | { status: 'applied'; table: TableName; id: string; row: ServerRow | null }
  | { status: 'conflict'; table: TableName; id: string; row: ServerRow | null }
  | { status: 'rejected'; table: TableName; id: string; error: string };

export interface PushResponse {
  results: MutationResult[];
}

export interface PullResponse {
  changes: Array<{ table: TableName; row: ServerRow }>;
  cursor: number;
  hasMore: boolean;
}

// ---------- Authentification ----------

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Adresse e-mail invalide').max(254));
export const passwordSchema = z
  .string()
  .min(10, 'Le mot de passe doit contenir au moins 10 caractères')
  .max(200, 'Mot de passe trop long');

export const registerSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1, 'Champ requis').max(60),
});

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const updateProfileSchema = z.strictObject({
  displayName: z.string().trim().min(1, 'Champ requis').max(60),
});

export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(200),
});

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

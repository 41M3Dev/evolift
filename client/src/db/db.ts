// Base de données locale (IndexedDB via Dexie). C'est la source de vérité de l'UI : chaque écran
// y lit et chaque modification y est d'abord écrite, puis synchronisée quand le réseau le permet.
import Dexie, { type Table } from 'dexie';
import type { ServerRow, TableData, TableName } from '@korvyxa/shared';

/** Une ligne telle que stockée sur l'appareil. `_v` est la dernière version serveur vue (0 = jamais synchronisée). */
export type LocalRow<T extends TableName> = TableData<T> & {
  id: string;
  createdAt: string;
  updatedAt: string;
  _v: number;
};

export type AnyRow = { id: string; createdAt: string; updatedAt: string; _v: number } & Record<string, unknown>;

/** Une modification locale en attente. Une entrée par ligne : les modifications suivantes sont fusionnées dans la même entrée. */
export interface OutboxEntry {
  /** `${table}:${id}` */
  key: string;
  table: TableName;
  id: string;
  op: 'upsert' | 'delete';
  /** Version serveur sur laquelle se base la modification locale. */
  baseVersion: number;
  /** Incrémenté à chaque modification locale, pour qu'une réponse de push sache si la ligne a bougé entre-temps. */
  rev: number;
  /** Défini quand l'utilisateur a choisi de garder la version locale lors d'un conflit. */
  force?: boolean;
  /** Dernier rejet du serveur ; l'entrée n'est pas retentée tant que la ligne ne change pas à nouveau. */
  error?: string;
  queuedAt: string;
}

/** Une modification refusée par le serveur parce que la ligne a été modifiée ailleurs entre-temps. */
export interface ConflictRecord {
  key: string;
  table: TableName;
  id: string;
  /** Ce que l'appareil a tenté de faire. */
  op: 'upsert' | 'delete';
  /** Ligne serveur actuelle (null si elle n'existe plus). */
  server: ServerRow | null;
  detectedAt: string;
}

export interface MetaEntry {
  key: string;
  value: unknown;
}

const STORES: Record<TableName, string> = {
  settings: 'id',
  body_measurements: 'id, date',
  progress_photos: 'id, date',
  exercises: 'id, name, muscleGroup',
  programs: 'id',
  workout_templates: 'id, programId',
  template_exercises: 'id, templateId, exerciseId',
  workouts: 'id, date, templateId, status',
  workout_exercises: 'id, workoutId, exerciseId',
  workout_sets: 'id, workoutExerciseId',
  events: 'id, eventDate',
  event_milestones: 'id, eventId',
  cardio_activities: 'id, date, type, eventId',
  foods: 'id, name',
  meal_entries: 'id, date, foodId',
  water_logs: 'id, date',
  recovery_logs: 'id, date',
  goals: 'id, exerciseId',
  goal_checkins: 'id, goalId',
};

export class KorvyxaDb extends Dexie {
  outbox!: Table<OutboxEntry, string>;
  conflicts!: Table<ConflictRecord, string>;
  meta!: Table<MetaEntry, string>;

  constructor(userId: string) {
    // Une base par compte : se connecter avec un autre compte n'expose jamais les données d'un autre utilisateur.
    super(`korvyxa-${userId}`);
    this.version(1).stores({
      ...STORES,
      outbox: 'key, table',
      conflicts: 'key, table',
      meta: 'key',
    });
  }

  rows<T extends TableName>(table: T): Table<LocalRow<T>, string> {
    return this.table(table);
  }

  anyRows(table: TableName): Table<AnyRow, string> {
    return this.table(table);
  }

  async getMeta<V>(key: string, fallback: V): Promise<V> {
    const entry = await this.meta.get(key);
    return entry ? (entry.value as V) : fallback;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }
}

let current: KorvyxaDb | null = null;

export function openDb(userId: string): KorvyxaDb {
  if (current && current.name === `korvyxa-${userId}`) return current;
  current?.close();
  current = new KorvyxaDb(userId);
  return current;
}

/** La base de l'utilisateur connecté. Lève une erreur si appelée avant la connexion. */
export function db(): KorvyxaDb {
  if (!current) throw new Error('Base locale non initialisée.');
  return current;
}

export function hasDb(): boolean {
  return current !== null;
}

export async function deleteLocalDb(): Promise<void> {
  if (!current) return;
  const instance = current;
  current = null;
  instance.close();
  await Dexie.delete(instance.name);
}

export const outboxKey = (table: TableName, id: string) => `${table}:${id}`;

const META_FIELDS = new Set(['id', 'createdAt', 'updatedAt', '_v']);

/** Champs de données d'une ligne locale, tels qu'envoyés au serveur. */
export function rowData(row: AnyRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (!META_FIELDS.has(key)) out[key] = value;
  return out;
}

/** Convertit une ligne serveur dans sa forme locale. */
export function fromServer(row: ServerRow): AnyRow {
  const { version, serverSeq: _seq, deletedAt: _deleted, ...rest } = row as ServerRow & Record<string, unknown>;
  return { ...rest, _v: version } as AnyRow;
}

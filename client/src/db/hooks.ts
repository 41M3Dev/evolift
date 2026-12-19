// Chemin de lecture : requêtes live sur IndexedDB. Les composants se redessinent quand les lignes sous-jacentes changent,
// que la modification vienne de l'utilisateur ou d'une synchro.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useSyncExternalStore } from 'react';
import { settingsSchema, type TableData, type TableName } from '@korvyxa/shared';
import { useAuth } from '../auth/AuthContext.tsx';
import { buildTrainingIndex, type TrainingIndex } from '../domain/training.ts';
import type { SyncStatus } from '../sync/engine.ts';
import { db, type ConflictRecord, type LocalRow, type OutboxEntry } from './db.ts';
import { patchRow } from './repo.ts';

/** Toutes les lignes d'une table ; `undefined` pendant la première lecture. */
export function useRows<T extends TableName>(table: T): LocalRow<T>[] | undefined {
  return useLiveQuery(() => db().rows(table).toArray(), [table]);
}

export function useRow<T extends TableName>(table: T, id: string | undefined): LocalRow<T> | null | undefined {
  return useLiveQuery(async () => (id ? ((await db().rows(table).get(id)) ?? null) : null), [table, id]);
}

/** Lignes dont le champ indexé est égal à une valeur. */
export function useRowsWhere<T extends TableName>(table: T, field: string, value: string | undefined): LocalRow<T>[] | undefined {
  return useLiveQuery(
    async () => (value ? db().rows(table).where(field).equals(value).toArray() : []),
    [table, field, value],
  );
}

const DEFAULT_SETTINGS = settingsSchema.parse({});
export type Settings = TableData<'settings'>;

/** La ligne de réglages de l'utilisateur (valeurs par défaut tant que la première synchro ne l'a pas livrée). */
export function useSettings(): { settings: Settings; update: (patch: Partial<Settings>) => Promise<void>; ready: boolean } {
  const rows = useRows('settings');
  const row = rows?.[0];
  return useMemo(
    () => ({
      settings: row ?? DEFAULT_SETTINGS,
      ready: Boolean(row),
      update: async (patch: Partial<Settings>) => {
        if (row) await patchRow('settings', row.id, patch);
      },
    }),
    [row],
  );
}

/** Vue jointe et indexée de toutes les lignes de musculation. */
export function useTraining(): TrainingIndex | undefined {
  const workouts = useRows('workouts');
  const workoutExercises = useRows('workout_exercises');
  const sets = useRows('workout_sets');
  const exercises = useRows('exercises');
  return useMemo(() => {
    if (!workouts || !workoutExercises || !sets || !exercises) return undefined;
    return buildTrainingIndex({ workouts, workoutExercises, sets, exercises });
  }, [workouts, workoutExercises, sets, exercises]);
}

const IDLE: SyncStatus = { state: 'idle', lastSyncAt: null, error: null, initialised: false };
const noopSubscribe = () => () => {};

export interface SyncView extends SyncStatus {
  pending: number;
  rejected: OutboxEntry[];
  conflicts: ConflictRecord[];
  online: boolean;
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** Tout ce dont l'UI a besoin pour afficher l'état de synchro. */
export function useSync(): SyncView {
  const { engine } = useAuth();
  const status = useSyncExternalStore(engine?.subscribe ?? noopSubscribe, engine?.getStatus ?? (() => IDLE));
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const outbox = useLiveQuery(() => (engine ? db().outbox.toArray() : []), [engine]) ?? [];
  const conflicts = useLiveQuery(() => (engine ? db().conflicts.toArray() : []), [engine]) ?? [];
  return useMemo(
    () => ({
      ...status,
      pending: outbox.filter((e) => !e.error).length,
      rejected: outbox.filter((e) => e.error),
      conflicts,
      online,
    }),
    [status, outbox, conflicts, online],
  );
}

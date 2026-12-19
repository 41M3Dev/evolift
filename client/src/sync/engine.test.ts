import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Mutation, MutationResult, PullResponse, ServerRow, TableName } from '@korvyxa/shared';
import { KorvyxaDb, deleteLocalDb, openDb } from '../db/db.ts';
import { patchRow, removeRow, saveRow } from '../db/repo.ts';
import { NetworkError } from './api.ts';
import { SyncEngine, orderOutbox } from './engine.ts';

/** Serveur minimal en mémoire avec les mêmes règles de versionnage que la vraie API. */
class FakeServer {
  rows = new Map<string, { table: TableName; row: ServerRow }>();
  seq = 0;
  online = true;
  pushes = 0;

  edit(table: TableName, id: string, patch: Record<string, unknown>) {
    const current = this.rows.get(`${table}:${id}`)!;
    this.seq += 1;
    current.row = { ...current.row, ...patch, version: current.row.version + 1, serverSeq: this.seq } as ServerRow;
  }

  transport = async <T,>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> => {
    if (!this.online) throw new NetworkError();
    if (path === '/sync/push') {
      this.pushes += 1;
      const { mutations } = options.body as { mutations: Mutation[] };
      const results: MutationResult[] = mutations.map((m) => {
        const key = `${m.table}:${m.id}`;
        const existing = this.rows.get(key);
        if (existing && !m.force && existing.row.version !== m.baseVersion) {
          return { status: 'conflict', table: m.table, id: m.id, row: existing.row };
        }
        this.seq += 1;
        const now = new Date().toISOString();
        const row = {
          ...(existing?.row ?? { createdAt: now }),
          ...(m.data ?? {}),
          id: m.id,
          updatedAt: now,
          deletedAt: m.op === 'delete' ? now : null,
          version: (existing?.row.version ?? 0) + 1,
          serverSeq: this.seq,
        } as ServerRow;
        this.rows.set(key, { table: m.table, row });
        return { status: 'applied', table: m.table, id: m.id, row };
      });
      return { results } as T;
    }
    if (path.startsWith('/sync/pull')) {
      const since = Number(new URL(`http://x${path}`).searchParams.get('since'));
      const changes = [...this.rows.values()].filter((r) => r.row.serverSeq > since).sort((a, b) => a.row.serverSeq - b.row.serverSeq);
      const response: PullResponse = { changes, cursor: changes.length ? changes[changes.length - 1]!.row.serverSeq : since, hasMore: false };
      return response as T;
    }
    throw new Error(`Route inattendue ${path}`);
  };
}

let database: KorvyxaDb;
let server: FakeServer;
let engine: SyncEngine;

beforeEach(() => {
  database = openDb(`test-${Math.random().toString(36).slice(2)}`);
  server = new FakeServer();
  engine = new SyncEngine(database, server.transport as never);
});

afterEach(async () => {
  engine.stop();
  await deleteLocalDb();
});

const weigh = (weightKg: number, id?: string) => saveRow('body_measurements', { ...(id ? { id } : {}), date: '2026-01-10', weightKg });

describe('moteur de synchronisation', () => {
  it('enregistre hors ligne, met en file d’attente puis envoie au retour du réseau', async () => {
    server.online = false;
    const row = await weigh(82);
    await engine.syncNow();
    expect(engine.getStatus().state).toBe('offline');
    expect(await database.outbox.count()).toBe(1);
    expect((await database.rows('body_measurements').get(row.id))!.weightKg).toBe(82);

    server.online = true;
    await engine.syncNow();
    expect(engine.getStatus().state).toBe('idle');
    expect(await database.outbox.count()).toBe(0);
    expect(server.rows.get(`body_measurements:${row.id}`)!.row).toMatchObject({ weightKg: 82, version: 1 });
    expect((await database.rows('body_measurements').get(row.id))!._v).toBe(1);
  });

  it('regroupe plusieurs modifications hors ligne d’une même ligne en un seul envoi', async () => {
    server.online = false;
    const row = await weigh(82);
    await patchRow('body_measurements', row.id, { weightKg: 81.5 });
    await patchRow('body_measurements', row.id, { weightKg: 81 });
    expect(await database.outbox.count()).toBe(1);
    server.online = true;
    await engine.syncNow();
    expect(server.pushes).toBe(1);
    expect(server.rows.get(`body_measurements:${row.id}`)!.row).toMatchObject({ weightKg: 81, version: 1 });
  });

  it('récupère les modifications faites sur un autre appareil', async () => {
    const row = await weigh(82);
    await engine.syncNow();
    server.edit('body_measurements', row.id, { weightKg: 79 });
    await engine.syncNow();
    const local = (await database.rows('body_measurements').get(row.id))!;
    expect(local.weightKg).toBe(79);
    expect(local._v).toBe(2);
  });

  it('ne laisse pas un pull écraser une modification locale non envoyée', async () => {
    const row = await weigh(82);
    await engine.syncNow();
    server.online = false;
    await patchRow('body_measurements', row.id, { weightKg: 80 });
    server.edit('body_measurements', row.id, { weightKg: 79 });
    server.online = true;
    await engine.syncNow();
    // Les deux côtés ont changé : l'appareil garde sa valeur et un conflit est levé, rien n'est perdu.
    expect((await database.rows('body_measurements').get(row.id))!.weightKg).toBe(80);
    const conflicts = await database.conflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect((conflicts[0]!.server as unknown as { weightKg: number }).weightKg).toBe(79);
  });

  it('résout un conflit en gardant la version de l’appareil', async () => {
    const row = await weigh(82);
    await engine.syncNow();
    await patchRow('body_measurements', row.id, { weightKg: 80 });
    server.edit('body_measurements', row.id, { weightKg: 79 });
    await engine.syncNow();
    const [conflict] = await database.conflicts.toArray();
    await engine.resolveConflict(conflict!.key, 'local');
    await engine.syncNow();
    expect(await database.conflicts.count()).toBe(0);
    expect(server.rows.get(`body_measurements:${row.id}`)!.row).toMatchObject({ weightKg: 80, version: 3 });
  });

  it('résout un conflit en gardant la version du serveur', async () => {
    const row = await weigh(82);
    await engine.syncNow();
    await patchRow('body_measurements', row.id, { weightKg: 80 });
    server.edit('body_measurements', row.id, { weightKg: 79 });
    await engine.syncNow();
    const [conflict] = await database.conflicts.toArray();
    await engine.resolveConflict(conflict!.key, 'server');
    expect((await database.rows('body_measurements').get(row.id))!.weightKg).toBe(79);
    expect(await database.outbox.count()).toBe(0);
  });

  it('propage les suppressions dans les deux sens, avec la cascade locale', async () => {
    const workout = await saveRow('workouts', { name: 'Haut', date: '2026-01-10' });
    const exercise = await saveRow('exercises', { name: 'Curl', muscleGroup: 'biceps' });
    const item = await saveRow('workout_exercises', { workoutId: workout.id, exerciseId: exercise.id });
    await saveRow('workout_sets', { workoutExerciseId: item.id, reps: 10, weightKg: 12 });
    await engine.syncNow();

    // Supprimé ailleurs : la pierre tombale supprime la séance et ses enfants sur cet appareil.
    server.edit('workouts', workout.id, { deletedAt: new Date().toISOString() });
    await engine.syncNow();
    expect(await database.rows('workouts').count()).toBe(0);
    expect(await database.rows('workout_exercises').count()).toBe(0);
    expect(await database.rows('workout_sets').count()).toBe(0);
    expect(await database.rows('exercises').count()).toBe(1);

    // Supprimé ici : mis en file comme suppression puis envoyé.
    await removeRow('exercises', exercise.id);
    await engine.syncNow();
    expect(server.rows.get(`exercises:${exercise.id}`)!.row.deletedAt).not.toBeNull();
  });

  it('refuse localement de supprimer un exercice encore utilisé', async () => {
    const workout = await saveRow('workouts', { name: 'Haut', date: '2026-01-10' });
    const exercise = await saveRow('exercises', { name: 'Curl', muscleGroup: 'biceps' });
    await saveRow('workout_exercises', { workoutId: workout.id, exerciseId: exercise.id });
    await expect(removeRow('exercises', exercise.id)).rejects.toThrow(/encore utilisé/);
  });

  it('valide les données avant tout enregistrement local', async () => {
    await expect(saveRow('body_measurements', { date: '2026-01-10', weightKg: -3 })).rejects.toThrow();
    await expect(saveRow('cardio_activities', { type: 'run', date: 'hier', durationSec: 60 } as never)).rejects.toThrow();
    expect(await database.outbox.count()).toBe(0);
  });

  it('envoie les parents avant les enfants et les suppressions d’enfants en premier', () => {
    const e = (table: TableName, op: 'upsert' | 'delete') => ({ key: `${table}:${op}`, table, id: table, op, baseVersion: 0, rev: 1, queuedAt: '2026-01-01' });
    const ordered = orderOutbox([e('workout_sets', 'upsert'), e('workouts', 'delete'), e('workouts', 'upsert'), e('workout_sets', 'delete')]);
    expect(ordered.map((x) => x.key)).toEqual(['workouts:upsert', 'workout_sets:upsert', 'workout_sets:delete', 'workouts:delete']);
  });
});

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { MutationResult, PullResponse } from '@korvyxa/shared';
import { registerUser, reset, setup, uuid, type Agent, type TestContext } from './helpers.ts';

let ctx: TestContext;
before(async () => {
  ctx = await setup();
});
beforeEach(() => reset(ctx.db));
after(() => ctx.db.destroy());

type M = { table: string; op: 'upsert' | 'delete'; id: string; data?: unknown; baseVersion: number; force?: boolean };

async function push(agent: Agent, mutations: M[]): Promise<MutationResult[]> {
  const res = await agent.post('/api/sync/push').send({ mutations });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.results;
}

async function pull(agent: Agent, since = 0, limit = 1000): Promise<PullResponse> {
  const res = await agent.get(`/api/sync/pull?since=${since}&limit=${limit}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function exerciseId(agent: Agent): Promise<string> {
  const res = await agent.get('/api/v1/exercises?limit=1');
  return res.body.items[0].id;
}

const weight = (id: string, weightKg: number, baseVersion = 0, extra: Partial<M> = {}): M => ({
  table: 'body_measurements',
  op: 'upsert',
  id,
  data: { date: '2026-11-10', weightKg },
  baseVersion,
  ...extra,
});

describe('synchronisation', () => {
  it('applique une création puis la renvoie au pull avec ses métadonnées', async () => {
    const { agent } = await registerUser(ctx.app);
    const start = (await pull(agent)).cursor;
    const id = uuid();

    const [result] = await push(agent, [weight(id, 81.2)]);
    assert.equal(result!.status, 'applied');
    assert.equal(result!.status === 'applied' && result!.row?.version, 1);

    const delta = await pull(agent, start);
    assert.equal(delta.changes.length, 1);
    const change = delta.changes[0]!;
    assert.equal(change.table, 'body_measurements');
    const row = change.row as unknown as Record<string, unknown>;
    assert.equal(row.id, id);
    assert.equal(row.weightKg, 81.2);
    assert.equal(row.date, '2026-11-10');
    assert.equal(row.bodyFatPct, null);
    assert.equal(row.deletedAt, null);
    assert.equal(row.userId, undefined);
    assert.ok(delta.cursor > start);
    assert.equal((await pull(agent, delta.cursor)).changes.length, 0);
  });

  it('le premier pull contient les réglages et la bibliothèque d’exercices', async () => {
    const { agent } = await registerUser(ctx.app);
    const first = await pull(agent);
    const tables = new Set(first.changes.map((c) => c.table));
    assert.ok(tables.has('settings'));
    assert.ok(tables.has('exercises'));
    assert.equal(first.hasMore, false);
  });

  it('détecte un conflit de version et laisse la ligne serveur intacte', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    await push(agent, [weight(id, 80)]);
    // L'appareil A met à jour depuis la version 1.
    const [a] = await push(agent, [weight(id, 79.5, 1)]);
    assert.equal(a!.status, 'applied');
    // L'appareil B croit encore que la ligne est en version 1.
    const [b] = await push(agent, [weight(id, 78, 1)]);
    assert.equal(b!.status, 'conflict');
    assert.equal(b!.status === 'conflict' && (b!.row as unknown as { weightKg: number }).weightKg, 79.5);
    assert.equal(b!.status === 'conflict' && b!.row?.version, 2);

    const stored = await ctx.db('body_measurements').where({ id }).first();
    assert.equal(stored.weightKg, 79.5);
  });

  it('résout un conflit en forçant la version locale', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    await push(agent, [weight(id, 80)]);
    await push(agent, [weight(id, 79.5, 1)]);
    const [forced] = await push(agent, [weight(id, 78, 1, { force: true })]);
    assert.equal(forced!.status, 'applied');
    assert.equal(forced!.status === 'applied' && forced!.row?.version, 3);
    assert.equal((await ctx.db('body_measurements').where({ id }).first()).weightKg, 78);
  });

  it('rejoue sans conflit un envoi déjà appliqué (réponse perdue)', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    await push(agent, [weight(id, 80)]);
    const [retry] = await push(agent, [weight(id, 80)]);
    assert.equal(retry!.status, 'applied');
    assert.equal(retry!.status === 'applied' && retry!.row?.version, 1);
  });

  it('signale un conflit quand une suppression vise une ligne modifiée ailleurs', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    await push(agent, [weight(id, 80)]);
    await push(agent, [weight(id, 79, 1)]);
    const [stale] = await push(agent, [{ table: 'body_measurements', op: 'delete', id, baseVersion: 1 }]);
    assert.equal(stale!.status, 'conflict');
    const [ok] = await push(agent, [{ table: 'body_measurements', op: 'delete', id, baseVersion: 2 }]);
    assert.equal(ok!.status, 'applied');
    // Supprimer à nouveau, ou supprimer quelque chose d'inconnu, est une opération sans effet et sans danger.
    const [again, unknown] = await push(agent, [
      { table: 'body_measurements', op: 'delete', id, baseVersion: 3 },
      { table: 'body_measurements', op: 'delete', id: uuid(), baseVersion: 0 },
    ]);
    assert.equal(again!.status, 'applied');
    assert.equal(unknown!.status, 'applied');
  });

  it('accepte une séance complète dans le désordre et supprime en cascade', async () => {
    const { agent } = await registerUser(ctx.app);
    const exId = await exerciseId(agent);
    const workoutId = uuid();
    const weId = uuid();
    const setIds = [uuid(), uuid()];

    // Enfants volontairement listés avant leurs parents : le serveur les remet en ordre.
    const results = await push(agent, [
      { table: 'workout_sets', op: 'upsert', id: setIds[0]!, data: { workoutExerciseId: weId, position: 0, reps: 8, weightKg: 60 }, baseVersion: 0 },
      { table: 'workout_sets', op: 'upsert', id: setIds[1]!, data: { workoutExerciseId: weId, position: 1, reps: 7, weightKg: 60 }, baseVersion: 0 },
      { table: 'workout_exercises', op: 'upsert', id: weId, data: { workoutId, exerciseId: exId }, baseVersion: 0 },
      { table: 'workouts', op: 'upsert', id: workoutId, data: { name: 'Haut du corps', category: 'upper', date: '2026-11-12', startedAt: '2026-11-12T18:00:00+01:00' }, baseVersion: 0 },
    ]);
    assert.deepEqual(results.map((r) => r.status), ['applied', 'applied', 'applied', 'applied']);

    const cursor = (await pull(agent)).cursor;
    const [deleted] = await push(agent, [{ table: 'workouts', op: 'delete', id: workoutId, baseVersion: 1 }]);
    assert.equal(deleted!.status, 'applied');

    const delta = await pull(agent, cursor);
    const tombstones = delta.changes.filter((c) => c.row.deletedAt !== null);
    assert.equal(tombstones.length, 4);
    assert.deepEqual(
      new Set(tombstones.map((c) => c.row.id)),
      new Set([workoutId, weId, ...setIds]),
    );
    // L'exercice de la bibliothèque n'est pas touché.
    assert.equal((await ctx.db('exercises').where({ id: exId }).first()).deletedAt, null);
  });

  it('empêche de supprimer un exercice utilisé, et détache les références facultatives', async () => {
    const { agent } = await registerUser(ctx.app);
    const exId = await exerciseId(agent);
    const workoutId = uuid();
    const templateId = uuid();
    await push(agent, [
      { table: 'workout_templates', op: 'upsert', id: templateId, data: { name: 'Modèle A' }, baseVersion: 0 },
      { table: 'workouts', op: 'upsert', id: workoutId, data: { name: 'Séance', date: '2026-11-12', templateId }, baseVersion: 0 },
      { table: 'workout_exercises', op: 'upsert', id: uuid(), data: { workoutId, exerciseId: exId }, baseVersion: 0 },
    ]);

    const [restricted] = await push(agent, [{ table: 'exercises', op: 'delete', id: exId, baseVersion: 1 }]);
    assert.equal(restricted!.status, 'rejected');
    assert.equal((await ctx.db('exercises').where({ id: exId }).first()).deletedAt, null);

    const [template] = await push(agent, [{ table: 'workout_templates', op: 'delete', id: templateId, baseVersion: 1 }]);
    assert.equal(template!.status, 'applied');
    const workout = await ctx.db('workouts').where({ id: workoutId }).first();
    assert.equal(workout.templateId, null);
    assert.equal(workout.deletedAt, null);
    assert.equal(workout.version, 2);
  });

  it('rejette les données invalides sans bloquer le reste du lot', async () => {
    const { agent } = await registerUser(ctx.app);
    const good = uuid();
    const results = await push(agent, [
      weight(uuid(), -5),
      { table: 'body_measurements', op: 'upsert', id: uuid(), data: { date: '2026-11-10', weightKg: 80, hack: true }, baseVersion: 0 },
      { table: 'cardio_activities', op: 'upsert', id: uuid(), data: { type: 'teleportation', date: '2026-11-10', durationSec: 60 }, baseVersion: 0 },
      { table: 'workout_sets', op: 'upsert', id: uuid(), data: { workoutExerciseId: uuid(), reps: 5 }, baseVersion: 0 },
      weight(good, 80),
    ]);
    assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected', 'rejected', 'rejected', 'applied']);
    assert.equal((await ctx.db('body_measurements')).length, 1);
  });

  it('refuse les tables inconnues et les charges mal formées', async () => {
    const { agent } = await registerUser(ctx.app);
    const bad = await agent.post('/api/sync/push').send({
      mutations: [{ table: 'users', op: 'upsert', id: uuid(), data: { email: 'x@y.z' }, baseVersion: 0 }],
    });
    assert.equal(bad.status, 400);
    const injection = await agent.post('/api/sync/push').send({
      mutations: [{ table: 'workouts; drop table users', op: 'delete', id: uuid(), baseVersion: 0 }],
    });
    assert.equal(injection.status, 400);
    assert.equal((await agent.post('/api/sync/push').send({ mutations: [] })).status, 400);
  });

  it('isole strictement les données de chaque utilisateur', async () => {
    const alice = await registerUser(ctx.app);
    const bob = await registerUser(ctx.app);
    const id = uuid();
    await push(alice.agent, [weight(id, 80)]);
    const aliceExercise = await exerciseId(alice.agent);

    // Bob ne peut pas voir les lignes d'Alice…
    const bobPull = await pull(bob.agent);
    assert.ok(!bobPull.changes.some((c) => c.row.id === id));
    assert.equal((await bob.agent.get(`/api/v1/body_measurements/${id}`)).status, 404);

    // …ni les écraser ou les supprimer, même avec `force`…
    const [overwrite] = await push(bob.agent, [weight(id, 10 + 30, 1, { force: true })]);
    assert.equal(overwrite!.status, 'rejected');
    const [remove] = await push(bob.agent, [{ table: 'body_measurements', op: 'delete', id, baseVersion: 1, force: true }]);
    assert.equal(remove!.status, 'applied'); // sans effet : la ligne n'existe pas pour Bob
    const stored = await ctx.db('body_measurements').where({ id }).first();
    assert.equal(stored.weightKg, 80);
    assert.equal(stored.deletedAt, null);
    assert.equal(stored.userId, alice.user.id);

    // …ni rattacher ses propres lignes à l'exercice d'Alice.
    const workoutId = uuid();
    const results = await push(bob.agent, [
      { table: 'workouts', op: 'upsert', id: workoutId, data: { name: 'Séance', date: '2026-11-12' }, baseVersion: 0 },
      { table: 'workout_exercises', op: 'upsert', id: uuid(), data: { workoutId, exerciseId: aliceExercise }, baseVersion: 0 },
    ]);
    assert.deepEqual(results.map((r) => r.status), ['applied', 'rejected']);
  });

  it('pagine le pull sans perdre de modifications', async () => {
    const { agent } = await registerUser(ctx.app);
    const start = (await pull(agent)).cursor;
    const ids = Array.from({ length: 25 }, () => uuid());
    await push(agent, ids.map((id, i) => weight(id, 70 + i)));
    await push(agent, ids.slice(0, 5).map((id, i) => ({ table: 'water_logs', op: 'upsert' as const, id: uuid(), data: { date: '2026-11-10', amountMl: 250 + i }, baseVersion: 0 })));

    const seen: string[] = [];
    let cursor = start;
    let pages = 0;
    for (;;) {
      const page = await pull(agent, cursor, 7);
      assert.ok(page.changes.length <= 7);
      seen.push(...page.changes.map((c) => c.row.id));
      cursor = page.cursor;
      pages += 1;
      if (!page.hasMore) break;
      assert.ok(pages < 20, 'pagination sans fin');
    }
    assert.equal(seen.length, 30);
    assert.equal(new Set(seen).size, 30);
    assert.ok(pages >= 5);
  });

  it('conserve les réglages comme enregistrement unique et gère les champs JSON', async () => {
    const { agent } = await registerUser(ctx.app);
    const settings = (await agent.get('/api/v1/settings')).body.items[0];
    const [updated] = await push(agent, [
      {
        table: 'settings',
        op: 'upsert',
        id: settings.id,
        data: {
          nutritionTargets: { calories: 2200, proteinG: 160, carbsG: null, fatG: null, fiberG: 30, waterMl: 2500 },
          dashboardWidgets: ['weight', 'training'],
          customMeasurements: [{ key: 'cou', label: 'Tour de cou', unit: 'cm' }],
        },
        baseVersion: settings.version,
      },
    ]);
    assert.equal(updated!.status, 'applied');
    const row = (updated as unknown as { row: Record<string, unknown> }).row;
    assert.deepEqual(row.dashboardWidgets, ['weight', 'training']);
    assert.deepEqual((row.nutritionTargets as { calories: number }).calories, 2200);

    const [second] = await push(agent, [{ table: 'settings', op: 'upsert', id: uuid(), data: {}, baseVersion: 0 }]);
    assert.equal(second!.status, 'rejected');
    const [removal] = await push(agent, [{ table: 'settings', op: 'delete', id: settings.id, baseVersion: 2 }]);
    assert.equal(removal!.status, 'rejected');
  });

  it("remplace la référence vers un parent supprimé au lieu d'échouer", async () => {
    const { agent } = await registerUser(ctx.app);
    const foodId = uuid();
    await push(agent, [{ table: 'foods', op: 'upsert', id: foodId, data: { name: 'Skyr', calories: 60 }, baseVersion: 0 }]);
    await push(agent, [{ table: 'foods', op: 'delete', id: foodId, baseVersion: 1 }]);
    // Un autre appareil, toujours hors ligne, a saisi un repas avec cet aliment.
    const [meal] = await push(agent, [
      { table: 'meal_entries', op: 'upsert', id: uuid(), data: { date: '2026-11-10', meal: 'snack', name: 'Skyr', foodId, calories: 60 }, baseVersion: 0 },
    ]);
    assert.equal(meal!.status, 'applied');
    assert.equal((meal as unknown as { row: { foodId: string | null } }).row.foodId, null);
  });
});

describe('API REST', () => {
  it('crée, lit, liste, met à jour et supprime une ressource', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    const created = await agent
      .put(`/api/v1/cardio_activities/${id}`)
      .send({ data: { type: 'run', date: '2026-11-05', distanceKm: 5, durationSec: 1620 } });
    assert.equal(created.status, 200);
    assert.equal(created.body.version, 1);

    await agent.put(`/api/v1/cardio_activities/${uuid()}`).send({ data: { type: 'bike', date: '2026-10-01', durationSec: 3600 } });

    assert.equal((await agent.get(`/api/v1/cardio_activities/${id}`)).body.distanceKm, 5);
    assert.equal((await agent.get('/api/v1/cardio_activities')).body.items.length, 2);
    const filtered = await agent.get('/api/v1/cardio_activities?from=2026-11-01&to=2026-11-30');
    assert.equal(filtered.body.items.length, 1);

    const stale = await agent
      .put(`/api/v1/cardio_activities/${id}`)
      .send({ data: { type: 'run', date: '2026-11-05', distanceKm: 6, durationSec: 1900 }, baseVersion: 0 });
    assert.equal(stale.status, 409);
    const updated = await agent
      .put(`/api/v1/cardio_activities/${id}`)
      .send({ data: { type: 'run', date: '2026-11-05', distanceKm: 6, durationSec: 1900 }, baseVersion: 1 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.version, 2);

    const invalid = await agent.put(`/api/v1/cardio_activities/${uuid()}`).send({ data: { type: 'run', date: 'hier', durationSec: 10 } });
    assert.equal(invalid.status, 422);

    assert.equal((await agent.delete(`/api/v1/cardio_activities/${id}`)).status, 204);
    assert.equal((await agent.get(`/api/v1/cardio_activities/${id}`)).status, 404);
    assert.equal((await agent.get('/api/v1/cardio_activities')).body.items.length, 1);
  });

  it('répond 404 pour une table inconnue et 400 pour un identifiant invalide', async () => {
    const { agent } = await registerUser(ctx.app);
    assert.equal((await agent.get('/api/v1/users')).status, 404);
    assert.equal((await agent.get('/api/v1/sessions')).status, 404);
    assert.equal((await agent.get('/api/v1/workouts/pas-un-uuid')).status, 400);
    assert.equal((await agent.get('/api/health')).status, 200);
  });
});

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { client, registerUser, reset, setup, type TestContext } from './helpers.ts';

let ctx: TestContext;
// Chargé après helpers.ts, qui vise la base de test avant toute connexion.
let catalog: typeof import('../src/services/catalog.ts');
before(async () => {
  ctx = await setup();
  catalog = await import('../src/services/catalog.ts');
});
beforeEach(async () => {
  await reset(ctx.db);
  await ctx.db('exercise_catalog').del();
  await catalog.importCatalog();
});
after(() => ctx.db.destroy());

describe("catalogue d'exercices", () => {
  it('importe tout le fichier, se rejoue sans doublon et ne remplit name_fr que s\'il est vide', async () => {
    const count = async () => Number((await ctx.db('exercise_catalog').count({ n: '*' }))[0].n);
    const total = await count();
    assert.ok(total > 800);

    assert.equal(await ctx.db('exercise_catalog').whereNull('nameFr').first(), undefined);

    const emptied = 'Barbell_Deadlift';
    const { nameFr } = await ctx.db('exercise_catalog').where({ id: emptied }).first();
    await ctx.db('exercise_catalog').where({ id: emptied }).update({ nameFr: null });

    const id = 'Barbell_Squat';
    await ctx.db('exercise_catalog').where({ id }).update({ nameFr: 'Mon squat', nameEn: 'Ancien nom', level: 'expert' });
    assert.equal(await catalog.importCatalog(), total);

    assert.equal(await count(), total);
    const row = await ctx.db('exercise_catalog').where({ id }).first();
    assert.equal(row.nameFr, 'Mon squat');
    assert.equal(row.nameEn, 'Barbell Squat');
    assert.equal(row.level, 'beginner');
    assert.equal((await ctx.db('exercise_catalog').where({ id: emptied }).first()).nameFr, nameFr);
  });

  it('traduit muscles, équipements et modes de suivi vers les énumérations', () => {
    const base = {
      id: 'x', name: 'X', force: 'push', level: 'beginner', equipment: 'barbell',
      primaryMuscles: ['chest'], secondaryMuscles: [], instructions: [], category: 'strength',
    };
    const muscles = {
      abdominals: 'abs', quadriceps: 'quads', lats: 'back', 'middle back': 'back', 'lower back': 'back', traps: 'back',
      abductors: 'glutes', adductors: 'quads', neck: 'full_body', chest: 'chest', calves: 'calves',
    };
    for (const [from, to] of Object.entries(muscles)) {
      assert.equal(catalog.toCatalogRow({ ...base, primaryMuscles: [from, 'chest'] }).muscleGroup, to, from);
    }
    const equipment = {
      'body only': 'bodyweight', kettlebells: 'kettlebell', bands: 'band', 'e-z curl bar': 'barbell', barbell: 'barbell',
      dumbbell: 'dumbbell', cable: 'cable', machine: 'machine', 'foam roll': 'other',
    };
    for (const [from, to] of Object.entries(equipment)) {
      assert.equal(catalog.toCatalogRow({ ...base, equipment: from }).equipment, to, from);
    }
    assert.equal(catalog.toCatalogRow({ ...base, equipment: null }).equipment, 'other');

    const mode = (changes: object) => catalog.toCatalogRow({ ...base, ...changes }).trackingMode;
    assert.equal(mode({}), 'weight_reps');
    assert.equal(mode({ equipment: 'body only' }), 'reps');
    assert.equal(mode({ equipment: 'body only', force: 'static' }), 'duration');
    assert.equal(mode({ category: 'stretching' }), 'duration');
    assert.equal(mode({ category: 'cardio' }), 'duration');
  });

  it('filtre par nom, muscle et équipement, avec total et pagination', async () => {
    const { agent } = await registerUser(ctx.app);
    await ctx.db('exercise_catalog').where({ id: 'Barbell_Squat' }).update({ nameFr: 'Flexion témoin à la barre' });
    const list = async (query: string) => {
      const res = await agent.get(`/api/catalog?${query}`);
      assert.equal(res.status, 200, query);
      return res.body as { items: Array<Record<string, any>>; total: number; limit: number; offset: number };
    };

    const all = await list('q=&muscle=&equipment=&limit=1000');
    assert.equal(all.items.length, all.total);

    const french = await list(`q=${encodeURIComponent('FLEXION témoin à la')}`);
    assert.deepEqual(french.items.map((i) => i.id), ['Barbell_Squat']);
    assert.deepEqual(french.items[0].primaryMuscles, ['quadriceps']);
    const english = await list('q=barbell%20squat&limit=1000');
    assert.ok(english.items.some((i) => i.id === 'Barbell_Squat'));
    assert.equal((await list('q=%25')).total, all.items.filter((i) => i.nameEn.includes('%')).length);

    const filtered = await list('muscle=chest&equipment=dumbbell&limit=1000');
    const expected = all.items.filter((i) => i.muscleGroup === 'chest' && i.equipment === 'dumbbell');
    assert.ok(expected.length > 0);
    assert.equal(filtered.total, expected.length);
    assert.deepEqual(filtered.items.map((i) => i.id), expected.map((i) => i.id));

    // La recherche (OU entre les deux noms) reste combinée aux autres filtres.
    assert.equal((await list('q=barbell%20squat&muscle=chest')).total, 0);

    const page = await list('limit=5&offset=5');
    assert.equal(page.total, all.total);
    assert.deepEqual(page.items.map((i) => i.id), all.items.slice(5, 10).map((i) => i.id));
  });

  it('lit un exercice, répond 404 si inconnu et 400 si les paramètres sont invalides', async () => {
    const { agent } = await registerUser(ctx.app);
    const found = await agent.get('/api/catalog/Barbell_Squat');
    assert.equal(found.status, 200);
    assert.equal(found.body.nameEn, 'Barbell Squat');
    assert.equal(found.body.nameFr, 'Squat à la barre');
    assert.ok(Array.isArray(found.body.instructions));

    assert.equal((await agent.get('/api/catalog/Inconnu')).status, 404);
    for (const path of ['?limit=1001', '?limit=0', '?offset=-1', '?muscle=nez', '?equipment=chaise', '?q=%00', '/a%00']) {
      assert.equal((await agent.get(`/api/catalog${path}`)).status, 400, path);
    }
  });

  it('exige une session et reste hors de la synchronisation, en lecture seule', async () => {
    assert.equal((await client(ctx.app).get('/api/catalog')).status, 401);
    assert.equal((await client(ctx.app).get('/api/catalog/Barbell_Squat')).status, 401);

    const { agent } = await registerUser(ctx.app);
    assert.equal((await agent.get('/api/v1/exercise_catalog')).status, 404);
    assert.equal((await agent.put('/api/catalog/Barbell_Squat').send({})).status, 404);
    assert.equal((await agent.delete('/api/catalog/Barbell_Squat')).status, 404);
  });
});

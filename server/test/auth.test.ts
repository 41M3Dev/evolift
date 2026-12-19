import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { DEFAULT_EXERCISES } from '@korvyxa/shared';
import { client, registerUser, reset, setup, uuid, type TestContext } from './helpers.ts';

let ctx: TestContext;
before(async () => {
  ctx = await setup();
});
beforeEach(() => reset(ctx.db));
after(() => ctx.db.destroy());

describe('authentification', () => {
  it('crée un compte, ouvre une session et prépare les données de départ', async () => {
    const { agent, user, email } = await registerUser(ctx.app);
    assert.equal(user.email, email);

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.id, user.id);
    assert.equal(me.body.user.passwordHash, undefined);

    const settings = await ctx.db('settings').where({ userId: user.id });
    assert.equal(settings.length, 1);
    const exercises = await ctx.db('exercises').where({ userId: user.id });
    assert.equal(exercises.length, DEFAULT_EXERCISES.length);
  });

  it('pose un cookie httpOnly et ne stocke ni mot de passe ni jeton en clair', async () => {
    const password = 'correct-horse-battery';
    const res = await client(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'cookie@example.test', password, displayName: 'C' });
    const cookie = String(res.headers['set-cookie']);
    assert.match(cookie, /korvyxa_session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const token = /korvyxa_session=([^;]+)/.exec(cookie)![1]!;
    const user = await ctx.db('users').where({ email: 'cookie@example.test' }).first();
    assert.ok(user.passwordHash.startsWith('scrypt$'));
    assert.ok(!user.passwordHash.includes(password));
    const session = await ctx.db('sessions').where({ userId: user.id }).first();
    assert.notEqual(session.tokenHash, token);
  });

  it('refuse un e-mail déjà utilisé, un mot de passe trop court et des champs inconnus', async () => {
    const { email } = await registerUser(ctx.app);
    const duplicate = await client(ctx.app)
      .post('/api/auth/register')
      .send({ email: email.toUpperCase(), password: 'correct-horse-battery', displayName: 'X' });
    assert.equal(duplicate.status, 409);

    const weak = await client(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'weak@example.test', password: 'court', displayName: 'X' });
    assert.equal(weak.status, 400);

    const extra = await client(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'extra@example.test', password: 'correct-horse-battery', displayName: 'X', isAdmin: true });
    assert.equal(extra.status, 400);
  });

  it('connecte avec les bons identifiants et répond de façon identique sinon', async () => {
    const { email, password } = await registerUser(ctx.app);
    const ok = await client(ctx.app).post('/api/auth/login').send({ email, password });
    assert.equal(ok.status, 200);

    const wrongPassword = await client(ctx.app).post('/api/auth/login').send({ email, password: 'mauvais-mot-de-passe' });
    const unknownUser = await client(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'inconnu@example.test', password: 'mauvais-mot-de-passe' });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.deepEqual(wrongPassword.body, unknownUser.body);
  });

  it('protège les routes privées et invalide la session à la déconnexion', async () => {
    for (const path of ['/api/auth/me', '/api/sync/pull', '/api/v1/workouts', '/api/auth/export']) {
      const res = await client(ctx.app).get(path);
      assert.equal(res.status, 401, path);
    }
    const { agent } = await registerUser(ctx.app);
    assert.equal((await agent.get('/api/sync/pull')).status, 200);
    assert.equal((await agent.post('/api/auth/logout')).status, 204);
    assert.equal((await agent.get('/api/sync/pull')).status, 401);
  });

  it('rejette une session expirée', async () => {
    const { agent, user } = await registerUser(ctx.app);
    await ctx.db('sessions').where({ userId: user.id }).update({ expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await agent.get('/api/auth/me')).status, 401);
    assert.equal((await ctx.db('sessions').where({ userId: user.id })).length, 0);
  });

  it('bloque les requêtes de modification sans en-tête anti-CSRF ou depuis une autre origine', async () => {
    const agent = client(ctx.app);
    const registered = await agent
      .post('/api/auth/register')
      .send({ email: 'csrf@example.test', password: 'correct-horse-battery', displayName: 'C' });
    const cookies = (registered.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]!).join('; ');

    const noHeader = await request(ctx.app).post('/api/auth/logout').set('Cookie', cookies);
    assert.equal(noHeader.status, 403);

    const foreignOrigin = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookies)
      .set('X-Requested-With', 'korvyxa')
      .set('Origin', 'https://evil.example');
    assert.equal(foreignOrigin.status, 403);

    assert.equal((await agent.get('/api/auth/me')).status, 200);
  });

  it('change le mot de passe et ferme les autres sessions', async () => {
    const { agent, email, password } = await registerUser(ctx.app);
    const other = client(ctx.app);
    await other.post('/api/auth/login').send({ email, password });

    const wrong = await agent.post('/api/auth/password').send({ currentPassword: 'faux', newPassword: 'nouveau-mot-de-passe-1' });
    assert.equal(wrong.status, 403);

    const changed = await agent
      .post('/api/auth/password')
      .send({ currentPassword: password, newPassword: 'nouveau-mot-de-passe-1' });
    assert.equal(changed.status, 204);
    assert.equal((await agent.get('/api/auth/me')).status, 200);
    assert.equal((await other.get('/api/auth/me')).status, 401);

    assert.equal((await client(ctx.app).post('/api/auth/login').send({ email, password })).status, 401);
    assert.equal(
      (await client(ctx.app).post('/api/auth/login').send({ email, password: 'nouveau-mot-de-passe-1' })).status,
      200,
    );
  });

  it('liste et révoque les sessions', async () => {
    const { agent, email, password } = await registerUser(ctx.app);
    const other = client(ctx.app);
    await other.post('/api/auth/login').send({ email, password });

    const list = await agent.get('/api/auth/sessions');
    assert.equal(list.body.sessions.length, 2);
    const target = list.body.sessions.find((s: { current: boolean }) => !s.current);
    assert.equal((await agent.delete(`/api/auth/sessions/${target.id}`)).status, 204);
    assert.equal((await other.get('/api/auth/me')).status, 401);
  });

  it('exporte les données du compte', async () => {
    const { agent } = await registerUser(ctx.app);
    const id = uuid();
    await agent.put(`/api/v1/body_measurements/${id}`).send({ data: { date: '2026-11-01', weightKg: 82.4 } });
    const res = await agent.get('/api/auth/export');
    assert.equal(res.status, 200);
    assert.equal(res.body.app, 'korvyxa');
    assert.equal(res.body.tables.body_measurements.length, 1);
    assert.equal(res.body.tables.body_measurements[0].weightKg, 82.4);
    assert.equal(res.body.tables.body_measurements[0].userId, undefined);
  });

  it('supprime le compte et toutes les données associées', async () => {
    const { agent, user, password } = await registerUser(ctx.app);
    const keeper = await registerUser(ctx.app);
    await agent.put(`/api/v1/body_measurements/${uuid()}`).send({ data: { date: '2026-11-01', weightKg: 80 } });

    assert.equal((await agent.delete('/api/auth/account').send({ password: 'faux' })).status, 403);
    assert.equal((await agent.delete('/api/auth/account').send({ password })).status, 204);

    for (const table of ['users', 'sessions', 'settings', 'exercises', 'body_measurements']) {
      const column = table === 'users' ? 'id' : 'userId';
      assert.equal((await ctx.db(table).where({ [column]: user.id })).length, 0, table);
    }
    assert.equal((await agent.get('/api/auth/me')).status, 401);
    // L'autre compte n'est pas touché.
    assert.equal((await keeper.agent.get('/api/auth/me')).status, 200);
    assert.equal((await ctx.db('exercises').where({ userId: keeper.user.id })).length, DEFAULT_EXERCISES.length);
  });

  it("refuse l'inscription quand elle est désactivée", async () => {
    const closed = await setup({ allowRegistration: false });
    try {
      const res = await client(closed.app)
        .post('/api/auth/register')
        .send({ email: 'ferme@example.test', password: 'correct-horse-battery', displayName: 'X' });
      assert.equal(res.status, 403);
    } finally {
      await closed.db.destroy();
    }
  });
});

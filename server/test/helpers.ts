// Harnais de tests d'intégration : une base PostgreSQL dédiée `<database>_test`, migrée une fois,
// vidée entre les tests. Rien ici ne touche à la base de développement.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { createDb, type Db } from '../src/db/knex.ts';
import { migrationSource } from '../src/db/migrations/index.ts';

export interface TestContext {
  db: Db;
  app: Express;
  config: Config;
}

function testDatabaseUrl(): { admin: string; test: string; name: string } {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL est requis pour les tests.');
  const url = new URL(base);
  const name = `${url.pathname.replace(/^\//, '')}_test`;
  const test = new URL(base);
  test.pathname = `/${name}`;
  return { admin: base, test: test.toString(), name };
}

export async function setup(overrides: Partial<Config> = {}): Promise<TestContext> {
  const urls = testDatabaseUrl();
  const admin = createDb(urls.admin, 1);
  try {
    const exists = await admin.raw('select 1 from pg_database where datname = ?', [urls.name]);
    if (exists.rows.length === 0) await admin.raw(`create database "${urls.name}"`);
  } finally {
    await admin.destroy();
  }
  const config: Config = {
    ...loadConfig({ ...process.env, NODE_ENV: 'test', DATABASE_URL: urls.test }),
    ...overrides,
  };
  const db = createDb(urls.test, 5);
  await db.migrate.latest({ migrationSource });
  return { db, app: createApp(db, config), config };
}

export async function reset(db: Db): Promise<void> {
  await db.raw('truncate table users cascade');
}

export type Agent = ReturnType<typeof request.agent>;

/** Un client façon navigateur : conserve les cookies et envoie l'en-tête anti-CSRF. */
export function client(app: Express): Agent {
  const agent = request.agent(app);
  agent.set('X-Requested-With', 'korvyxa');
  return agent;
}

let counter = 0;
export async function registerUser(app: Express, password = 'correct-horse-battery') {
  counter += 1;
  const email = `athlete${counter}-${randomUUID().slice(0, 8)}@example.test`;
  const agent = client(app);
  const res = await agent.post('/api/auth/register').send({ email, password, displayName: 'Testeur' });
  if (res.status !== 201) throw new Error(`Inscription de test échouée : ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, email, password, user: res.body.user as { id: string; email: string } };
}

export const uuid = () => randomUUID();

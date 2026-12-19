// Démarre le serveur de production pour les tests de bout en bout sur une base dédiée (`<db>_e2e`),
// en servant le frontend compilé. Utilisé par playwright.config.ts.
import { spawn } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';

const base = process.env.DATABASE_URL;
if (!base) throw new Error('DATABASE_URL est requis (voir .env.example).');
const url = new URL(base);
const name = `${url.pathname.slice(1)}_e2e`;

const admin = new pg.Client({ connectionString: base });
await admin.connect();
// Repartir d'une base vide à chaque exécution pour que les tests ne dépendent jamais de restes.
await admin.query(`drop database if exists "${name}" with (force)`);
await admin.query(`create database "${name}"`);
await admin.end();

url.pathname = `/${name}`;
const root = path.resolve(import.meta.dirname, '..');
const child = spawn(process.execPath, ['src/index.ts'], {
  cwd: path.join(root, 'server'),
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'development',
    PORT: process.env.E2E_PORT ?? '4100',
    DATABASE_URL: url.toString(),
    STATIC_DIR: path.join(root, 'client/dist'),
    COOKIE_SECURE: 'false',
    ALLOW_REGISTRATION: 'true',
  },
});
const stop = () => child.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));

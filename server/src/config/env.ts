// Configuration d'exécution, lue une seule fois depuis l'environnement.
import { existsSync } from 'node:fs';
import path from 'node:path';

/** Frontend compilé, servi par le même processus en production. */
const DEFAULT_STATIC_DIR = path.resolve(import.meta.dirname, '../../../client/dist');

function bool(value: string | undefined, fallback: boolean): boolean {
    if (value === undefined || value === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
    const n = Number.parseInt(value ?? '', 10);
    return Number.isFinite(n) ? n : fallback;
}

export interface Config {
    env: 'development' | 'production' | 'test';
    port: number;
    databaseUrl: string;
    clientOrigin: string;
    sessionTtlDays: number;
    trustProxy: boolean;
    allowRegistration: boolean;
    /** N'envoyer le cookie de session qu'en HTTPS (par défaut : activé en production). */
    cookieSecure: boolean;
    /** Désactivé en test pour que les suites ne soient pas limitées en débit. */
    rateLimit: boolean;
    /** Répertoire du frontend compilé, servi en production. */
    staticDir: string | null;
}

function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const nodeEnv = env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development';
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
        throw new Error('DATABASE_URL est requis (voir .env.example).');
    }
    return {
        env: nodeEnv,
        port: int(env.PORT, 4000),
        databaseUrl,
        clientOrigin: env.CLIENT_ORIGIN ?? 'http://localhost:5173',
        sessionTtlDays: int(env.SESSION_TTL_DAYS, 30),
        trustProxy: bool(env.TRUST_PROXY, false),
        allowRegistration: bool(env.ALLOW_REGISTRATION, true),
        cookieSecure: bool(env.COOKIE_SECURE, nodeEnv === 'production'),
        rateLimit: nodeEnv !== 'test',
        staticDir: env.STATIC_DIR || (nodeEnv === 'production' && existsSync(DEFAULT_STATIC_DIR) ? DEFAULT_STATIC_DIR : null),
    };
}

const config = loadConfig();

export default config;

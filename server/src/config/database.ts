import knex, { type Knex } from 'knex';
import pg from 'pg';
import config from './env.ts';

// Garder les colonnes DATE en chaînes « YYYY-MM-DD » (sans décalage de fuseau) et les bigint en nombres
// (les valeurs de séquence de synchro restent très en dessous de Number.MAX_SAFE_INTEGER).
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

const toSnake = (value: string) => value.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toCamel = (value: string) => value.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function camelizeRow(row: unknown): unknown {
    if (row === null || typeof row !== 'object' || Array.isArray(row) || row instanceof Date) return row;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) out[toCamel(key)] = value;
    return out;
}

/** Instance Knex convertissant camelCase (code) <-> snake_case (base) pour les identifiants de premier niveau. */
export function createDb(connectionString: string, poolMax = 10): Knex {
    return knex({
        client: 'pg',
        connection: connectionString,
        pool: { min: 0, max: poolMax },
        wrapIdentifier: (value, origImpl) => origImpl(value === '*' ? value : toSnake(value)),
        postProcessResponse: (result) => {
            if (Array.isArray(result)) return result.map(camelizeRow);
            if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown[] }).rows)) {
                const r = result as { rows: unknown[] };
                r.rows = r.rows.map(camelizeRow);
                return r;
            }
            return camelizeRow(result);
        },
    });
}

export type Db = Knex;

/** Connexion partagée par tous les models. */
const db = createDb(config.databaseUrl);

export default db;

// Moteur de synchro générique basé sur le registre de tables partagé.
//
// Chaque ligne porte une `version` (concurrence optimiste) et un `server_seq` tiré d'une
// séquence globale. Les clients poussent leurs mutations avec la dernière version vue et récupèrent chaque ligne
// dont le `server_seq` est supérieur à leur curseur. Les suppressions sont logiques (pierres tombales) pour
// se propager aux autres appareils comme n'importe quelle autre modification.
import type { Knex } from 'knex';
import {
  TABLE_NAMES,
  childRefs,
  tableDef,
  type Mutation,
  type MutationResult,
  type PullResponse,
  type ServerRow,
  type TableName,
} from '@korvyxa/shared';
import type { Db } from '../db/knex.ts';

/** Colonnes jsonb : node-postgres a besoin qu'elles soient sérialisées explicitement (sinon les tableaux deviendraient des tableaux PG). */
const JSON_FIELDS: Partial<Record<TableName, string[]>> = {
  settings: ['nutritionTargets', 'dashboardWidgets', 'customMeasurements', 'customCardioTypes'],
  body_measurements: ['custom'],
};

/** Colonnes lourdes vidées quand une ligne est supprimée (la pierre tombale n'a besoin que de son id). */
const CLEAR_ON_DELETE: Partial<Record<TableName, Record<string, unknown>>> = {
  progress_photos: { imageData: '' },
};

/** Tailles de page maximales par table pour les pulls ; les photos sont lourdes, elles transitent donc par petits lots. */
const PULL_CAP: Partial<Record<TableName, number>> = { progress_photos: 4 };

const TABLE_RANK = new Map(TABLE_NAMES.map((name, index) => [name, index]));

type DbRow = Record<string, unknown> & {
  id: string;
  userId: string;
  version: number;
  serverSeq: number;
  deletedAt: Date | null;
};

function toDb(table: TableName, data: Record<string, unknown>): Record<string, unknown> {
  const jsonFields = JSON_FIELDS[table];
  if (!jsonFields) return data;
  const out = { ...data };
  for (const field of jsonFields) if (field in out) out[field] = JSON.stringify(out[field]);
  return out;
}

/** Ligne telle qu'envoyée aux clients : propriétaire retiré, horodatages en chaînes ISO. */
export function toWire(row: Record<string, unknown>): ServerRow {
  const { userId: _userId, ...rest } = row;
  for (const [key, value] of Object.entries(rest)) {
    if (value instanceof Date) rest[key] = value.toISOString();
  }
  return rest as unknown as ServerRow;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
}

/** Vrai quand la ligne stockée contient déjà exactement ces données (rend les pushs retentés idempotents). */
function sameData(table: TableName, row: DbRow, data: Record<string, unknown>): boolean {
  const datetimeFields = tableDef(table).datetimeFields ?? [];
  for (const [key, value] of Object.entries(data)) {
    const current = row[key];
    if (datetimeFields.includes(key)) {
      const a = current ? new Date(current as string | Date).getTime() : null;
      const b = value ? new Date(value as string).getTime() : null;
      if (a !== b) return false;
    } else if (stable(current) !== stable(value)) {
      return false;
    }
  }
  return true;
}

const nextSeq = (trx: Knex) => trx.raw("nextval('sync_seq')");

function clientTime(value: string | undefined, now: Date): Date {
  if (!value) return now;
  const date = new Date(value);
  // Une horloge d'appareil réglée dans le futur ne doit pas pousser des horodatages en avance sur le serveur.
  return Number.isNaN(date.getTime()) || date.getTime() > now.getTime() ? now : date;
}

class Rejection extends Error {}

async function softDelete(trx: Knex, userId: string, table: TableName, id: string, now: Date): Promise<DbRow> {
  const [row] = await trx(table)
    .where({ id, userId })
    .update({
      ...CLEAR_ON_DELETE[table],
      deletedAt: now,
      updatedAt: now,
      version: trx.raw('version + 1'),
      serverSeq: nextSeq(trx),
    })
    .returning('*');

  for (const ref of childRefs(table)) {
    if (ref.onDelete === 'cascade') {
      const children: Array<{ id: string }> = await trx(ref.child)
        .where({ userId, [ref.field]: id })
        .whereNull('deletedAt')
        .select('id');
      for (const child of children) await softDelete(trx, userId, ref.child, child.id, now);
    } else if (ref.onDelete === 'set_null') {
      await trx(ref.child)
        .where({ userId, [ref.field]: id })
        .whereNull('deletedAt')
        .update({
          [ref.field]: null,
          updatedAt: now,
          version: trx.raw('version + 1'),
          serverSeq: nextSeq(trx),
        });
    }
  }
  return row as DbRow;
}

async function applyUpsert(trx: Knex, userId: string, m: Mutation, now: Date): Promise<MutationResult> {
  const def = tableDef(m.table);
  const parsed = def.schema.safeParse(m.data ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Rejection(`Données invalides (${issue?.path.join('.') || 'racine'}) : ${issue?.message ?? ''}`);
  }
  const data = { ...(parsed.data as Record<string, unknown>) };

  // Les parents doivent exister, appartenir à l'utilisateur (clé étrangère composite) et ne pas être supprimés.
  for (const ref of def.parents) {
    const parentId = data[ref.field];
    if (parentId == null) continue;
    const parentRow = await trx(ref.table).where({ id: parentId, userId }).first('id', 'deletedAt');
    if (parentRow && !parentRow.deletedAt) continue;
    if (ref.onDelete === 'set_null') data[ref.field] = null;
    else throw new Rejection("L'élément parent n'existe plus.");
  }

  const existing: DbRow | undefined = await trx(m.table).where({ id: m.id }).forUpdate().first();
  if (existing && existing.userId !== userId) throw new Rejection('Identifiant indisponible.');

  if (!existing) {
    if (def.singleton) {
      const other = await trx(m.table).where({ userId }).first('id');
      if (other) throw new Rejection('Cet enregistrement unique existe déjà.');
    }
    const [row] = await trx(m.table)
      .insert({
        ...toDb(m.table, data),
        id: m.id,
        userId,
        createdAt: clientTime(m.createdAt, now),
        updatedAt: clientTime(m.updatedAt, now),
      })
      .returning('*');
    return { status: 'applied', table: m.table, id: m.id, row: toWire(row) };
  }

  if (!existing.deletedAt && sameData(m.table, existing, data)) {
    return { status: 'applied', table: m.table, id: m.id, row: toWire(existing) };
  }
  if (!m.force && existing.version !== m.baseVersion) {
    return { status: 'conflict', table: m.table, id: m.id, row: toWire(existing) };
  }
  const [row] = await trx(m.table)
    .where({ id: m.id, userId })
    .update({
      ...toDb(m.table, data),
      updatedAt: clientTime(m.updatedAt, now),
      deletedAt: null,
      version: existing.version + 1,
      serverSeq: nextSeq(trx),
    })
    .returning('*');
  return { status: 'applied', table: m.table, id: m.id, row: toWire(row) };
}

async function applyDelete(trx: Knex, userId: string, m: Mutation, now: Date): Promise<MutationResult> {
  const existing: DbRow | undefined = await trx(m.table).where({ id: m.id, userId }).forUpdate().first();
  if (!existing) return { status: 'applied', table: m.table, id: m.id, row: null };
  if (existing.deletedAt) return { status: 'applied', table: m.table, id: m.id, row: toWire(existing) };
  if (!m.force && existing.version !== m.baseVersion) {
    return { status: 'conflict', table: m.table, id: m.id, row: toWire(existing) };
  }
  if (tableDef(m.table).singleton) throw new Rejection('Cet enregistrement ne peut pas être supprimé.');
  for (const ref of childRefs(m.table)) {
    if (ref.onDelete !== 'restrict') continue;
    const used = await trx(ref.child).where({ userId, [ref.field]: m.id }).whereNull('deletedAt').first('id');
    if (used) throw new Rejection('Suppression impossible : cet élément est encore utilisé.');
  }
  const row = await softDelete(trx, userId, m.table, m.id, now);
  return { status: 'applied', table: m.table, id: m.id, row: toWire(row) };
}

/**
 * Applique un lot de mutations pour un utilisateur. Chaque mutation s'exécute dans son propre savepoint, pour qu'une
 * mutation rejetée n'annule pas les autres. Les upserts sont appliqués parents d'abord, puis les suppressions
 * enfants d'abord ; les résultats reviennent dans l'ordre d'envoi du client.
 */
export async function applyMutations(db: Db, userId: string, mutations: Mutation[]): Promise<MutationResult[]> {
  const order = mutations
    .map((mutation, index) => ({ mutation, index }))
    .sort((a, b) => {
      const opA = a.mutation.op === 'upsert' ? 0 : 1;
      const opB = b.mutation.op === 'upsert' ? 0 : 1;
      if (opA !== opB) return opA - opB;
      const rank = TABLE_RANK.get(a.mutation.table)! - TABLE_RANK.get(b.mutation.table)!;
      if (rank !== 0) return opA === 0 ? rank : -rank;
      return a.index - b.index;
    });

  const results = new Array<MutationResult>(mutations.length);
  await db.transaction(async (trx) => {
    // Sérialiser les écritures par utilisateur pour que les pulls ne voient jamais de trou dans `server_seq`.
    await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [userId]);
    const now = new Date();
    for (const { mutation, index } of order) {
      try {
        results[index] = await trx.transaction((savepoint) =>
          mutation.op === 'upsert'
            ? applyUpsert(savepoint, userId, mutation, now)
            : applyDelete(savepoint, userId, mutation, now),
        );
      } catch (error) {
        const message =
          error instanceof Rejection
            ? error.message
            : (error as { code?: string }).code === '23503'
              ? 'Référence invalide vers un autre élément.'
              : (error as { code?: string }).code === '23514'
                ? 'Valeur hors limites.'
                : null;
        if (message === null) throw error;
        results[index] = { status: 'rejected', table: mutation.table, id: mutation.id, error: message };
      }
    }
  });
  return results;
}

/** Renvoie les modifications de l'utilisateur après `since`, dans l'ordre de séquence, une page à la fois. */
export async function pullChanges(db: Db, userId: string, since: number, limit: number): Promise<PullResponse> {
  return db.transaction(async (trx) => {
    await trx.raw('select pg_advisory_xact_lock_shared(hashtextextended(?, 0))', [userId]);

    const collected: Array<{ table: TableName; row: DbRow }> = [];
    // Plus haute séquence qu'on peut renvoyer sans risque : une table tronquée masque tout ce qui suit sa limite.
    let horizon = Number.POSITIVE_INFINITY;
    for (const table of TABLE_NAMES) {
      const cap = Math.min(limit, PULL_CAP[table] ?? limit);
      const rows: DbRow[] = await trx(table)
        .where({ userId })
        .where('serverSeq', '>', since)
        .orderBy('serverSeq')
        .limit(cap + 1);
      if (rows.length > cap) {
        rows.length = cap;
        horizon = Math.min(horizon, rows[cap - 1]!.serverSeq);
      }
      for (const row of rows) collected.push({ table, row });
    }

    let page = collected.filter((c) => c.row.serverSeq <= horizon).sort((a, b) => a.row.serverSeq - b.row.serverSeq);
    let hasMore = Number.isFinite(horizon);
    if (page.length > limit) {
      page = page.slice(0, limit);
      hasMore = true;
    }
    return {
      changes: page.map(({ table, row }) => ({ table, row: toWire(row) })),
      cursor: page.length ? page[page.length - 1]!.row.serverSeq : since,
      hasMore,
    };
  });
}

/** Tout ce que possède l'utilisateur, directement depuis la base (portabilité des données). */
export async function exportUserData(db: Db, userId: string): Promise<Record<TableName, ServerRow[]>> {
  const out = {} as Record<TableName, ServerRow[]>;
  for (const table of TABLE_NAMES) {
    const rows = await db(table).where({ userId }).whereNull('deletedAt').orderBy('createdAt');
    out[table] = rows.map(toWire);
  }
  return out;
}

// Chemin d'écriture de la base locale. Chaque mutation valide avec le schéma partagé, met à jour
// IndexedDB et enregistre la modification dans l'outbox, le tout dans une seule transaction.
import type { z } from 'zod';
import { TABLES, TABLE_NAMES, childRefs, tableDef, type TableName } from '@korvyxa/shared';
import { newId } from '../lib/id.ts';
import { db, outboxKey, type AnyRow, type KorvyxaDb, type LocalRow } from './db.ts';

type InputOf<T extends TableName> = z.input<(typeof TABLES)[T]['schema']>;

let onChange: () => void = () => {};
/** Le moteur de synchro s'enregistre ici pour être prévenu quand il y a quelque chose à pousser. */
export function setChangeListener(listener: () => void): void {
  onChange = listener;
}

/** Fusionne une modification locale dans l'entrée d'outbox de la ligne. Doit s'exécuter dans une transaction. */
async function queue(database: KorvyxaDb, table: TableName, id: string, op: 'upsert' | 'delete', baseVersion: number) {
  const key = outboxKey(table, id);
  const existing = await database.outbox.get(key);
  if (existing) {
    await database.outbox.put({ ...existing, op, rev: existing.rev + 1, error: undefined });
  } else {
    await database.outbox.put({ key, table, id, op, baseVersion, rev: 1, queuedAt: new Date().toISOString() });
  }
}

/** Valide et renvoie la forme stockée sans toucher à la base. */
export function validate<T extends TableName>(table: T, input: InputOf<T>): z.output<(typeof TABLES)[T]['schema']> {
  return tableDef(table).schema.parse(input) as z.output<(typeof TABLES)[T]['schema']>;
}

async function saveInTx<T extends TableName>(
  database: KorvyxaDb,
  table: T,
  input: InputOf<T> & { id?: string },
): Promise<LocalRow<T>> {
  const { id: givenId, ...rest } = input as Record<string, unknown> & { id?: string };
  // Retirer les métadonnées de synchro au cas où une ligne locale complète aurait été repassée.
  delete rest.createdAt;
  delete rest.updatedAt;
  delete rest._v;
  const data = tableDef(table).schema.parse(rest) as Record<string, unknown>;
  const id = givenId ?? newId();
  const existing = await database.anyRows(table).get(id);
  const now = new Date().toISOString();
  const row = { ...data, id, createdAt: existing?.createdAt ?? now, updatedAt: now, _v: existing?._v ?? 0 } as AnyRow;
  await database.anyRows(table).put(row);
  await queue(database, table, id, 'upsert', existing?._v ?? 0);
  return row as unknown as LocalRow<T>;
}

/** Crée ou remplace une ligne. Lève une ZodError si les données sont invalides. */
export async function saveRow<T extends TableName>(table: T, input: InputOf<T> & { id?: string }): Promise<LocalRow<T>> {
  const database = db();
  const row = await database.transaction('rw', [database.table(table), database.outbox], () =>
    saveInTx(database, table, input),
  );
  onChange();
  return row;
}

/** Applique une modification partielle à une ligne existante. */
export async function patchRow<T extends TableName>(table: T, id: string, patch: Partial<InputOf<T>>): Promise<void> {
  const database = db();
  await database.transaction('rw', [database.table(table), database.outbox], async () => {
    const existing = await database.anyRows(table).get(id);
    if (!existing) return;
    await saveInTx(database, table, { ...existing, ...patch } as unknown as InputOf<T> & { id: string });
  });
  onChange();
}

export type Batch = Array<{ [T in TableName]: { table: T; row: InputOf<T> & { id?: string } } }[TableName]>;

/** Enregistre plusieurs lignes de façon atomique (une séance avec ses exercices et séries, un import…). */
export async function saveMany(batch: Batch): Promise<void> {
  if (batch.length === 0) return;
  const database = db();
  const tables = [...new Set(batch.map((b) => b.table))].map((t) => database.table(t));
  await database.transaction('rw', [...tables, database.outbox], async () => {
    for (const item of batch) await saveInTx(database, item.table, item.row as never);
  });
  onChange();
}

/**
 * Supprime de l'appareil une ligne et tout ce qui en dépend, sans rien mettre en file d'attente.
 * Reproduit les règles du serveur : les enfants `cascade` sont supprimés, les références `set_null` vidées.
 * Doit s'exécuter dans une transaction couvrant toutes les tables.
 */
export async function deleteLocalCascade(database: KorvyxaDb, table: TableName, id: string): Promise<void> {
  for (const ref of childRefs(table)) {
    const children = await database.anyRows(ref.child).where(ref.field).equals(id).toArray();
    if (ref.onDelete === 'cascade') {
      for (const child of children) {
        await deleteLocalCascade(database, ref.child, child.id);
        await database.outbox.delete(outboxKey(ref.child, child.id));
        await database.conflicts.delete(outboxKey(ref.child, child.id));
      }
    } else if (ref.onDelete === 'set_null') {
      for (const child of children) await database.anyRows(ref.child).put({ ...child, [ref.field]: null });
    }
  }
  await database.anyRows(table).delete(id);
}

export class RestrictedDeleteError extends Error {}

/** Supprime une ligne (et ses dépendances) localement et met la suppression en file pour le serveur. */
export async function removeRow(table: TableName, id: string): Promise<void> {
  const database = db();
  await database.transaction('rw', database.tables, async () => {
    const existing = await database.anyRows(table).get(id);
    if (!existing) return;
    for (const ref of childRefs(table)) {
      if (ref.onDelete !== 'restrict') continue;
      const used = await database.anyRows(ref.child).where(ref.field).equals(id).count();
      if (used > 0) throw new RestrictedDeleteError('Cet élément est encore utilisé et ne peut pas être supprimé.');
    }
    await deleteLocalCascade(database, table, id);
    await queue(database, table, id, 'delete', existing._v);
  });
  onChange();
}

/** Nombre de lignes par table, pour le gestionnaire de données. */
export async function countRows(): Promise<Record<TableName, number>> {
  const database = db();
  const out = {} as Record<TableName, number>;
  for (const table of TABLE_NAMES) out[table] = await database.table(table).count();
  return out;
}

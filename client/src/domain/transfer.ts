// Portabilité des données : sauvegardes JSON complètes, exports et imports CSV par table.
// Les imports ne font jamais confiance au fichier : chaque ligne est validée avec le schéma partagé, et les lignes
// reçoivent de nouveaux identifiants si nécessaire pour qu'une sauvegarde puisse être restaurée dans n'importe quel compte.
import { TABLES, TABLE_NAMES, isTableName, tableDef, type TableName } from '@korvyxa/shared';
import type { AnyRow } from '../db/db.ts';
import { parseCsv, toCsv } from '../lib/csv.ts';
import { newId, uuidV5 } from '../lib/id.ts';

export const BACKUP_FORMAT = 1;

export interface Backup {
  app: 'korvyxa';
  formatVersion: number;
  exportedAt: string;
  tables: Partial<Record<TableName, Array<Record<string, unknown>>>>;
}

const META = new Set(['_v']);

/** Retire les champs propres à l'appareil des lignes locales. */
export function exportRows(rows: AnyRow[]): Array<Record<string, unknown>> {
  return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !META.has(k))));
}

export function buildBackup(data: Partial<Record<TableName, AnyRow[]>>, now = new Date()): Backup {
  const tables: Backup['tables'] = {};
  for (const table of TABLE_NAMES) tables[table] = exportRows(data[table] ?? []);
  return { app: 'korvyxa', formatVersion: BACKUP_FORMAT, exportedAt: now.toISOString(), tables };
}

/** Colonnes d'une table, dans un ordre stable : id, champs de données, horodatages. */
export function tableColumns(table: TableName): string[] {
  const shape = (tableDef(table).schema as unknown as { shape: Record<string, unknown> }).shape;
  return ['id', ...Object.keys(shape), 'createdAt', 'updatedAt'];
}

export function tableToCsv(table: TableName, rows: AnyRow[]): string {
  return toCsv(tableColumns(table), exportRows(rows));
}

// ---------- Import ----------

export class ImportError extends Error {}

export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('Fichier JSON illisible.');
  }
  const backup = data as Partial<Backup>;
  if (!backup || typeof backup !== 'object' || backup.app !== 'korvyxa' || typeof backup.tables !== 'object' || backup.tables === null) {
    throw new ImportError('Ce fichier n’est pas une sauvegarde KORVYXA.');
  }
  if (typeof backup.formatVersion !== 'number' || backup.formatVersion > BACKUP_FORMAT) {
    throw new ImportError('Format de sauvegarde non pris en charge par cette version de l’application.');
  }
  for (const key of Object.keys(backup.tables)) {
    if (!isTableName(key)) throw new ImportError(`Table inconnue dans la sauvegarde : ${key}`);
    if (!Array.isArray((backup.tables as Record<string, unknown>)[key])) throw new ImportError(`Données invalides pour ${key}.`);
  }
  return backup as Backup;
}

export interface ImportPlan {
  /** Lignes à écrire, parents en premier, avec données validées et identifiants définitifs. */
  rows: Array<{ table: TableName; row: Record<string, unknown> & { id: string } }>;
  /** Champs de réglages à fusionner dans la ligne de réglages existante. */
  settings: Record<string, unknown> | null;
  /** Lignes ignorées car invalides, avec la raison. */
  skipped: Array<{ table: TableName; reason: string }>;
  counts: Partial<Record<TableName, number>>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Transforme une sauvegarde en lignes prêtes à être enregistrées.
 *
 * - Les lignes qui existent déjà sur cet appareil gardent leur identifiant : elles sont mises à jour sur place
 *   (restauration de sa propre sauvegarde).
 * - Les autres reçoivent un identifiant dérivé de façon déterministe (UUID v5) de `scope` (le compte), de la table et
 *   de l'identifiant d'origine : réimporter le même fichier redonne les mêmes identifiants, donc met à jour au lieu
 *   de dupliquer, et deux comptes qui importent le même fichier n'entrent jamais en collision (les identifiants sont
 *   uniques sur tout le serveur). Une ligne sans identifiant valide (CSV sans colonne id) reçoit un identifiant aléatoire.
 * - Les références entre lignes suivent les nouveaux identifiants ; une référence vers une ligne absente de la
 *   sauvegarde est vidée si elle est facultative, sinon la ligne est ignorée.
 */
export async function planImport(
  backup: Backup,
  existingIds: (table: TableName) => Set<string>,
  scope = 'local',
): Promise<ImportPlan> {
  const plan: ImportPlan = { rows: [], settings: null, skipped: [], counts: {} };
  const idMap = new Map<string, string>();
  const kept = new Map<TableName, Set<string>>();

  // Première passe : fixer l'id définitif de chaque ligne pour que les références puissent être réécrites dans n'importe quel ordre.
  for (const table of TABLE_NAMES) {
    if (table === 'settings') continue;
    const existing = existingIds(table);
    const ids = new Set<string>();
    for (const raw of backup.tables[table] ?? []) {
      const id = typeof raw.id === 'string' && UUID.test(raw.id) ? raw.id.toLowerCase() : null;
      // Sans Web Crypto (page servie en HTTP hors localhost), repli sur un identifiant aléatoire.
      const finalId = id ? (existing.has(id) ? id : ((await uuidV5(`${scope}:${table}:${id}`)) ?? newId())) : newId();
      if (id) idMap.set(`${table}:${id}`, finalId);
      ids.add(finalId);
    }
    kept.set(table, ids);
  }

  const imported = new Map<TableName, Set<string>>();
  for (const table of TABLE_NAMES) {
    const def = TABLES[table];
    const rows = backup.tables[table] ?? [];
    if (table === 'settings') {
      const first = rows[0];
      if (first) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...data } = first;
        const parsed = def.schema.safeParse(data);
        if (parsed.success) plan.settings = parsed.data as Record<string, unknown>;
        else plan.skipped.push({ table, reason: parsed.error.issues[0]?.message ?? 'invalide' });
      }
      continue;
    }
    const done = new Set<string>();
    for (const raw of rows) {
      const { id: rawId, createdAt: _c, updatedAt: _u, ...data } = raw;
      const finalId = typeof rawId === 'string' ? idMap.get(`${table}:${rawId.toLowerCase()}`) : undefined;
      let skip: string | null = null;
      for (const ref of def.parents) {
        const value = data[ref.field];
        if (value == null) continue;
        const mapped = idMap.get(`${ref.table}:${String(value).toLowerCase()}`);
        const parentImported = mapped && imported.get(ref.table)?.has(mapped);
        if (parentImported) data[ref.field] = mapped;
        else if (ref.onDelete === 'set_null') data[ref.field] = null;
        else if (typeof value === 'string' && existingIds(ref.table).has(value)) data[ref.field] = value;
        else {
          skip = `référence manquante (${ref.field})`;
          break;
        }
      }
      if (skip) {
        plan.skipped.push({ table, reason: skip });
        continue;
      }
      const parsed = def.schema.safeParse(data);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        plan.skipped.push({ table, reason: `${issue?.path.join('.') || 'ligne'} : ${issue?.message ?? 'invalide'}` });
        continue;
      }
      const id = finalId ?? newId();
      done.add(id);
      plan.rows.push({ table, row: { ...(parsed.data as Record<string, unknown>), id } });
      plan.counts[table] = (plan.counts[table] ?? 0) + 1;
    }
    imported.set(table, done);
  }
  return plan;
}

// ---------- Import CSV (tables plates uniquement) ----------

/** Tables importables depuis un fichier CSV : aucune référence obligatoire vers une autre ligne. */
export const CSV_IMPORTABLE: TableName[] = ['body_measurements', 'cardio_activities', 'recovery_logs', 'meal_entries', 'water_logs', 'foods', 'exercises'];

type FieldSchema = { safeParse: (value: unknown) => { success: boolean } };

/** Valeurs typées candidates pour une cellule CSV, de la plus spécifique à la moins spécifique. */
function candidates(value: string): unknown[] {
  const out: unknown[] = [];
  const n = Number(value.replace(/\s/g, '').replace(',', '.'));
  if (value.trim() !== '' && Number.isFinite(n)) out.push(n);
  if (value === 'true' || value === 'false') out.push(value === 'true');
  if (/^[[{]/.test(value)) {
    try {
      out.push(JSON.parse(value));
    } catch {
      // Pas du JSON : on passe au candidat chaîne.
    }
  }
  // Annule la protection contre l'injection de formules ajoutée à l'export.
  out.push(/^'[=+\-@]/.test(value) ? value.slice(1) : value);
  return out;
}

/**
 * Convertit un texte CSV en lignes au format sauvegarde pour une table. Chaque cellule prend la première
 * interprétation typée acceptée par le schéma de son champ, donc « 10 » est un nombre pour une colonne de poids mais reste
 * du texte pour une colonne de nom. Les cellules vides sont omises (les valeurs par défaut du schéma s'appliquent).
 */
export function csvToRows(table: TableName, text: string): Array<Record<string, unknown>> {
  const shape = (tableDef(table).schema as unknown as { shape: Record<string, FieldSchema> }).shape;
  return parseCsv(text).map((record) => {
    const row: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(record)) {
      const value = raw.trim();
      if (value === '') continue;
      if (key === 'id') {
        row.id = value;
        continue;
      }
      const field = shape[key];
      if (!field) continue;
      const options = candidates(value);
      row[key] = options.find((candidate) => field.safeParse(candidate).success) ?? options[options.length - 1];
    }
    return row;
  });
}

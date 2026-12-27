import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { zipSync, strToU8 } from 'fflate';
import { CloudOff, Download, FileJson, FileSpreadsheet, RefreshCw, ShieldAlert, ShieldCheck, TriangleAlert, Upload } from 'lucide-react';
import {
  EQUIPMENT,
  EQUIPMENT_LABELS,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  TABLES,
  TABLE_NAMES,
  TRACKING_MODES,
  TRACKING_MODE_LABELS,
  type TableName,
} from '@korvyxa/shared';
import { useAuth } from '../../auth/AuthContext.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, Empty, KeyValue, Page, useTabParam } from '../../components/ui.tsx';
import { db, rowData, type AnyRow, type ConflictRecord } from '../../db/db.ts';
import { useSync, useSettings } from '../../db/hooks.ts';
import { saveMany, type Batch } from '../../db/repo.ts';
import { CSV_IMPORTABLE, ImportError, buildBackup, csvToRows, parseBackup, planImport, tableToCsv, type Backup, type ImportPlan } from '../../domain/transfer.ts';
import {
  analyseLiftoff,
  matchExercises,
  planLiftoff,
  readLiftoff,
  suggestUnit,
  weightExamples,
  type ExerciseDetails,
  type LiftoffRow,
  type WeightUnit,
} from '../../domain/liftoff.ts';
import { formatDateTime, today } from '../../lib/dates.ts';
import { downloadFile } from '../../lib/csv.ts';
import { formatNumber } from '../../lib/format.ts';
import { ensurePersistentStorage, isStoragePersisted } from '../../lib/storage.ts';

const TABS = [
  { value: 'export', label: 'Exporter' },
  { value: 'import', label: 'Importer' },
  { value: 'sync', label: 'Synchronisation' },
];

async function readAll(): Promise<Record<TableName, AnyRow[]>> {
  const out = {} as Record<TableName, AnyRow[]>;
  for (const table of TABLE_NAMES) out[table] = await db().anyRows(table).toArray();
  return out;
}

/** État du stockage persistant de l'appareil : lecture seule, la demande est faite au démarrage de l'app. */
function StorageStatus() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    // Attendre la demande faite au démarrage, puis lire l'état sans redemander.
    void ensurePersistentStorage()
      .then(() => isStoragePersisted())
      .then((value) => alive && setPersisted(value));
    return () => {
      alive = false;
    };
  }, []);
  if (persisted === null) return null;
  return persisted ? (
    <div className="banner" role="status">
      <ShieldCheck size={18} aria-hidden />
      <span>
        <strong>Stockage protégé</strong> : le navigateur ne supprimera pas les données de cet appareil pour libérer de l’espace.
      </span>
    </div>
  ) : (
    <div className="banner warn" role="status">
      <ShieldAlert size={18} aria-hidden />
      <span>
        <strong>Stockage non protégé</strong> : le navigateur peut effacer les données de cet appareil s’il manque d’espace.
        Exportez régulièrement une sauvegarde JSON.
      </span>
    </div>
  );
}

function ExportTab() {
  const toast = useToast();
  const counts = useLiveQuery(async () => {
    const out = {} as Record<TableName, number>;
    for (const t of TABLE_NAMES) out[t] = await db().table(t).count();
    return out;
  }, []);
  const [busy, setBusy] = useState(false);

  const run = async (kind: 'json' | 'zip' | TableName) => {
    setBusy(true);
    try {
      const data = await readAll();
      const stamp = today();
      if (kind === 'json') {
        downloadFile(`korvyxa-sauvegarde-${stamp}.json`, JSON.stringify(buildBackup(data), null, 2), 'application/json');
      } else if (kind === 'zip') {
        const files: Record<string, Uint8Array> = {};
        for (const t of TABLE_NAMES) if (data[t].length) files[`${t}.csv`] = strToU8(tableToCsv(t, data[t]));
        downloadFile(`korvyxa-csv-${stamp}.zip`, zipSync(files) as BlobPart, 'application/zip');
      } else {
        downloadFile(`korvyxa-${kind}-${stamp}.csv`, tableToCsv(kind, data[kind]), 'text/csv;charset=utf-8');
      }
      toast('Export prêt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <StorageStatus />
      <p className="secondary small">
        Vos données vous appartiennent. Les exports sont générés sur cet appareil, y compris hors ligne, à partir de la copie
        locale (modifications non encore synchronisées comprises).
      </p>
      <div className="grid two">
        <button type="button" className="btn subtle" disabled={busy} onClick={() => void run('json')}>
          <FileJson size={18} aria-hidden /> Sauvegarde JSON complète
        </button>
        <button type="button" className="btn subtle" disabled={busy} onClick={() => void run('zip')}>
          <FileSpreadsheet size={18} aria-hidden /> Toutes les tables en CSV (.zip)
        </button>
      </div>
      <Card title="Export par table (CSV)" subtitle="Séparateur « ; » et virgule décimale : s’ouvre directement dans Excel ou LibreOffice." flush>
        <div className="list">
          {TABLE_NAMES.map((t) => (
            <div key={t} className="list-item">
              <span className="list-item-main">
                <span className="list-item-title">{TABLES[t].label}</span>
                <span className="list-item-sub">{counts ? `${formatNumber(counts[t], 0)} ligne(s)` : '…'}</span>
              </span>
              <button type="button" className="btn ghost icon sm" disabled={busy || !counts?.[t]} aria-label={`Exporter ${TABLES[t].label} en CSV`} onClick={() => void run(t)}>
                <Download size={18} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      </Card>
      <p className="small muted">
        La sauvegarde JSON contient aussi vos photos de progression. Conservez-la dans un endroit sûr : elle contient des
        données personnelles de santé.
      </p>
    </div>
  );
}

function PlanSummary({ plan }: { plan: ImportPlan }) {
  const total = plan.rows.length;
  return (
    <div className="stack tight">
      <p>
        <strong>{formatNumber(total, 0)}</strong> ligne(s) prête(s) à importer
        {plan.settings ? ' + réglages' : ''}.
      </p>
      {Object.entries(plan.counts).map(([t, n]) => (
        <KeyValue key={t} label={TABLES[t as TableName].label}>
          {n}
        </KeyValue>
      ))}
      {plan.skipped.length > 0 && (
        <div className="banner warn">
          <TriangleAlert size={16} aria-hidden />
          <span>
            {plan.skipped.length} ligne(s) ignorée(s) car invalides. Exemple : {TABLES[plan.skipped[0]!.table].label} —{' '}
            {plan.skipped[0]!.reason}
          </span>
        </div>
      )}
    </div>
  );
}

async function readExistingIds(): Promise<(table: TableName) => Set<string>> {
  const ids = new Map<TableName, Set<string>>();
  for (const t of TABLE_NAMES) ids.set(t, new Set((await db().anyRows(t).toCollection().primaryKeys()) as string[]));
  return (t) => ids.get(t)!;
}

async function savePlan(plan: ImportPlan): Promise<void> {
  const batch = plan.rows as unknown as Batch;
  for (let i = 0; i < batch.length; i += 500) await saveMany(batch.slice(i, i + 500));
}

const UNITS: Array<{ value: WeightUnit; label: string }> = [
  { value: 'lb', label: 'Livres (lb)' },
  { value: 'kg', label: 'Kilos (kg)' },
];

const DETAIL_FIELDS = [
  { field: 'muscleGroup', label: 'Groupe musculaire', values: MUSCLE_GROUPS, labels: MUSCLE_GROUP_LABELS },
  { field: 'equipment', label: 'Matériel', values: EQUIPMENT, labels: EQUIPMENT_LABELS },
  { field: 'trackingMode', label: 'Type de suivi', values: TRACKING_MODES, labels: TRACKING_MODE_LABELS },
] as const;

function LiftoffPreview({ rows, onClose }: { rows: LiftoffRow[]; onClose: () => void }) {
  const { user } = useAuth();
  const scope = user?.id ?? 'local';
  const toast = useToast();
  const confirm = useConfirm();
  const [unit, setUnit] = useState<WeightUnit>(() => suggestUnit(rows));
  const [details, setDetails] = useState<Record<string, ExerciseDetails>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const data = useMemo(() => analyseLiftoff(rows, unit), [rows, unit]);
  const examples = useMemo(() => weightExamples(rows, unit), [rows, unit]);
  const matches = useLiveQuery(
    async () => matchExercises(data.exercises, await db().anyRows('exercises').toArray(), scope),
    [data, scope],
  );

  const created = matches ? data.exercises.filter((e) => !matches.has(e.key)) : [];
  const reused = matches ? data.exercises.filter((e) => matches.has(e.key)) : [];

  const apply = async () => {
    if (!matches) return;
    const ok = await confirm({
      title: 'Importer ces séances ?',
      message: 'Les séances déjà importées depuis Liftoff seront remplacées par celles du fichier ; les autres seront ajoutées. Pensez à exporter une sauvegarde avant.',
      confirmLabel: 'Importer',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await savePlan(await planLiftoff(data, details, matches, await readExistingIds(), scope));
      toast(`${data.workouts.length} séance(s) importée(s). Synchronisation en cours.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import interrompu.');
      setBusy(false);
    }
  };

  return (
    <Card title="Aperçu de l’import Liftoff">
      <div className="stack">
        <div>
          <KeyValue label="Séances">{formatNumber(data.workouts.length, 0)}</KeyValue>
          <KeyValue label="Exercices">
            {formatNumber(data.exercises.length, 0)}
            {matches && ` (${created.length} à créer)`}
          </KeyValue>
          <KeyValue label="Séries">{formatNumber(data.setCount, 0)}</KeyValue>
          <KeyValue label="Lignes ignorées">{formatNumber(data.skipped.length, 0)}</KeyValue>
        </div>

        {examples.length > 0 && (
          <div className="stack tight">
            <span className="field-label">Unité des poids dans le fichier</span>
            <div className="seg block" role="group" aria-label="Unité des poids dans le fichier">
              {UNITS.map((u) => (
                <button key={u.value} type="button" aria-pressed={unit === u.value} disabled={busy} onClick={() => setUnit(u.value)}>
                  {u.label}
                </button>
              ))}
            </div>
            <span className="field-hint">Vérifiez que les poids enregistrés correspondent à vos charges :</span>
            <div>
              {examples.map((e) => (
                <KeyValue key={e.from} label={`${formatNumber(e.from, 2)} ${unit}`}>
                  {formatNumber(e.toKg, 2)} kg
                </KeyValue>
              ))}
            </div>
          </div>
        )}
        {data.hasDistance && <p className="small muted">Le fichier ne précise pas l’unité des distances : elles sont lues en mètres.</p>}

        {data.skipped.length > 0 && (
          <details>
            <summary>Voir les lignes ignorées ({data.skipped.length})</summary>
            <ul className="small secondary" style={{ maxHeight: 240, overflowY: 'auto', marginTop: 8, paddingLeft: 20 }}>
              {data.skipped.map((s) => (
                <li key={s.line} style={{ overflowWrap: 'anywhere' }}>
                  Ligne {s.line} : {s.reason}
                </li>
              ))}
            </ul>
          </details>
        )}

        {created.length > 0 && (
          <div className="stack">
            <div>
              <strong>Exercices à créer ({created.length})</strong>
              <p className="small muted">Valeurs proposées d’après le nom et les séries : corrigez-les si besoin.</p>
            </div>
            {created.map((e) => {
              const value = details[e.key] ?? e.guess;
              return (
                <div key={e.key} className="stack tight" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
                  <strong style={{ overflowWrap: 'anywhere' }}>{e.name}</strong>
                  <div className="grid">
                    {DETAIL_FIELDS.map(({ field, label, values, labels }) => (
                      <label key={field} className="field">
                        <span className="field-label">{label}</span>
                        <select
                          className="select"
                          value={value[field]}
                          disabled={busy}
                          onChange={(event) => setDetails((prev) => ({ ...prev, [e.key]: { ...value, [field]: event.target.value } as ExerciseDetails }))}
                        >
                          {(values as readonly string[]).map((v) => (
                            <option key={v} value={v}>
                              {(labels as Record<string, string>)[v]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {reused.length > 0 && (
          <details>
            <summary>Exercices déjà dans votre bibliothèque ({reused.length})</summary>
            <p className="small secondary" style={{ marginTop: 8 }}>
              Réutilisés sans modification : {reused.map((e) => String(matches!.get(e.key)!.name)).join(', ')}.
            </p>
          </details>
        )}

        {error && (
          <div className="banner bad" role="alert">
            <TriangleAlert size={16} aria-hidden />
            <span>{error}</span>
          </div>
        )}
        <div className="row tight">
          <button type="button" className="btn subtle grow" disabled={busy} onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn primary grow" disabled={busy || !matches || data.setCount === 0} onClick={() => void apply()}>
            {busy ? 'Import en cours…' : 'Importer'}
          </button>
        </div>
      </div>
    </Card>
  );
}

function ImportTab() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { update } = useSettings();
  const jsonInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const liftoffInput = useRef<HTMLInputElement>(null);
  const [csvTable, setCsvTable] = useState<TableName>('body_measurements');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [liftoff, setLiftoff] = useState<LiftoffRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const prepare = async (backup: Backup) => {
    // Identifiants dérivés propres au compte : réimporter le même fichier met à jour au lieu de dupliquer.
    setPlan(await planImport(backup, await readExistingIds(), user?.id ?? 'local'));
  };

  const onFile = async (file: File | undefined, kind: 'json' | 'csv' | 'liftoff') => {
    setError(null);
    setPlan(null);
    setLiftoff(null);
    if (!file) return;
    try {
      const text = await file.text();
      // Un export Liftoff est reconnu à ses en-têtes, même choisi depuis l'import CSV par table.
      const liftoffRows = kind === 'json' ? null : readLiftoff(text);
      if (kind === 'json') await prepare(parseBackup(text));
      else if (liftoffRows) {
        if (liftoffRows.length === 0) throw new ImportError('Cet export Liftoff ne contient aucune série.');
        setLiftoff(liftoffRows);
      } else if (kind === 'liftoff') {
        throw new ImportError('Fichier non reconnu : ses colonnes ne sont pas celles d’un export Liftoff en français (Date, Nom de la séance, Nom de l’exercice, Ordre des séries, Poids…).');
      } else {
        const rows = csvToRows(csvTable, text);
        if (rows.length === 0) throw new ImportError('Aucune ligne trouvée dans ce fichier CSV.');
        if (rows.every((row) => Object.keys(row).length === 0)) {
          throw new ImportError(`Fichier non reconnu : aucune colonne ne correspond à la table « ${TABLES[csvTable].label} » ni à un export Liftoff.`);
        }
        await prepare({ app: 'korvyxa', formatVersion: 1, exportedAt: new Date().toISOString(), tables: { [csvTable]: rows } });
      }
    } catch (err) {
      setError(err instanceof ImportError ? err.message : 'Lecture du fichier impossible.');
    } finally {
      if (jsonInput.current) jsonInput.current.value = '';
      if (csvInput.current) csvInput.current.value = '';
      if (liftoffInput.current) liftoffInput.current.value = '';
    }
  };

  const apply = async () => {
    if (!plan) return;
    const ok = await confirm({
      title: 'Importer ces données ?',
      message: 'Les éléments déjà présents avec le même identifiant seront remplacés ; les autres seront ajoutés. Pensez à exporter une sauvegarde avant.',
      confirmLabel: 'Importer',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await savePlan(plan);
      if (plan.settings) await update(plan.settings);
      toast(`${plan.rows.length} ligne(s) importée(s). Synchronisation en cours.`);
      setPlan(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import interrompu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Card title="Restaurer une sauvegarde JSON" subtitle="Fichier produit par « Sauvegarde JSON complète » (de ce compte ou d’un autre).">
        <input ref={jsonInput} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0], 'json')} />
        <button type="button" className="btn subtle block" onClick={() => jsonInput.current?.click()}>
          <Upload size={18} aria-hidden /> Choisir un fichier .json
        </button>
      </Card>
      <Card title="Importer depuis Liftoff" subtitle="Export CSV de Liftoff : séances, exercices et séries. Rien n’est enregistré avant votre confirmation.">
        <input ref={liftoffInput} type="file" accept="text/csv,.csv" hidden onChange={(e) => void onFile(e.target.files?.[0], 'liftoff')} />
        <button type="button" className="btn subtle block" onClick={() => liftoffInput.current?.click()}>
          <Upload size={18} aria-hidden /> Choisir l’export Liftoff
        </button>
      </Card>
      <Card title="Importer un fichier CSV" subtitle="Les colonnes doivent porter les mêmes noms que dans l’export CSV de la table (exportez une table pour obtenir le modèle).">
        <div className="stack tight">
          <label className="field">
            <span className="field-label">Table de destination</span>
            <select className="select" value={csvTable} onChange={(e) => setCsvTable(e.target.value as TableName)}>
              {CSV_IMPORTABLE.map((t) => (
                <option key={t} value={t}>
                  {TABLES[t].label}
                </option>
              ))}
            </select>
          </label>
          <input ref={csvInput} type="file" accept="text/csv,.csv" hidden onChange={(e) => void onFile(e.target.files?.[0], 'csv')} />
          <button type="button" className="btn subtle block" onClick={() => csvInput.current?.click()}>
            <Upload size={18} aria-hidden /> Choisir un fichier .csv
          </button>
        </div>
      </Card>
      {error && (
        <div className="banner bad" role="alert">
          <TriangleAlert size={16} aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {liftoff && <LiftoffPreview rows={liftoff} onClose={() => setLiftoff(null)} />}
      {plan && (
        <Card title="Aperçu de l’import">
          <div className="stack">
            <PlanSummary plan={plan} />
            <div className="row tight">
              <button type="button" className="btn subtle grow" onClick={() => setPlan(null)}>
                Annuler
              </button>
              <button type="button" className="btn primary grow" disabled={busy || (plan.rows.length === 0 && !plan.settings)} onClick={() => void apply()}>
                Importer
              </button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function describeRow(conflict: ConflictRecord, local: AnyRow | undefined): { local: string; server: string } {
  const pick = (row: Record<string, unknown> | null | undefined) => {
    if (!row) return 'supprimé';
    const data = Object.entries(row)
      .filter(([k, v]) => !['id', 'createdAt', 'updatedAt', 'deletedAt', 'version', 'serverSeq', '_v', 'imageData'].includes(k) && v !== null && v !== '' && typeof v !== 'object')
      .slice(0, 6)
      .map(([k, v]) => `${k} : ${String(v)}`);
    return data.join(' · ') || '—';
  };
  return {
    local: conflict.op === 'delete' || !local ? 'supprimé sur cet appareil' : pick(rowData(local)),
    server: conflict.server?.deletedAt ? 'supprimé sur le serveur' : pick(conflict.server as unknown as Record<string, unknown>),
  };
}

function SyncTab() {
  const sync = useSync();
  const { engine } = useAuth();
  const conflictRows = useLiveQuery(async () => {
    const out: Record<string, AnyRow | undefined> = {};
    for (const c of sync.conflicts) out[c.key] = await db().anyRows(c.table).get(c.id);
    return out;
  }, [sync.conflicts]);

  return (
    <div className="stack">
      <Card title="État">
        <div>
          <KeyValue label="Connexion">{sync.online ? 'En ligne' : 'Hors ligne'}</KeyValue>
          <KeyValue label="Dernière synchronisation">{sync.lastSyncAt ? formatDateTime(sync.lastSyncAt) : 'Jamais'}</KeyValue>
          <KeyValue label="Modifications en attente d’envoi">{sync.pending}</KeyValue>
          <KeyValue label="Conflits à résoudre">{sync.conflicts.length}</KeyValue>
          <KeyValue label="Modifications refusées">{sync.rejected.length}</KeyValue>
          {sync.error && <KeyValue label="Dernière erreur">{sync.error}</KeyValue>}
        </div>
        <button type="button" className="btn subtle block" style={{ marginTop: 12 }} disabled={!sync.online || sync.state === 'syncing'} onClick={() => void engine?.syncNow()}>
          <RefreshCw size={18} aria-hidden /> Synchroniser maintenant
        </button>
      </Card>
      <p className="small muted">
        Toutes vos saisies sont d’abord enregistrées sur cet appareil, puis envoyées au serveur dès que la connexion le permet.
        Si un même élément a été modifié sur deux appareils, rien n’est écrasé automatiquement : vous choisissez la version à
        conserver.
      </p>

      {sync.conflicts.length > 0 && (
        <Card title="Conflits" subtitle="Cet élément a été modifié ailleurs pendant que cet appareil avait des changements non envoyés.">
          <div className="stack">
            {sync.conflicts.map((c) => {
              const d = describeRow(c, conflictRows?.[c.key]);
              return (
                <div key={c.key} className="stack tight" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
                  <strong>{TABLES[c.table].label}</strong>
                  <span className="small">
                    <span className="badge">Cet appareil</span> {d.local}
                  </span>
                  <span className="small">
                    <span className="badge">Serveur</span> {d.server}
                  </span>
                  <div className="row tight">
                    <button type="button" className="btn subtle sm grow" onClick={() => void engine?.resolveConflict(c.key, 'local')}>
                      Garder cet appareil
                    </button>
                    <button type="button" className="btn subtle sm grow" onClick={() => void engine?.resolveConflict(c.key, 'server')}>
                      Garder le serveur
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {sync.rejected.length > 0 && (
        <Card title="Modifications refusées par le serveur" subtitle="Corrigez l’élément puis renvoyez-le, ou abandonnez la modification pour revenir à la version du serveur.">
          <div className="stack">
            {sync.rejected.map((r) => (
              <div key={r.key} className="stack tight" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
                <strong>{TABLES[r.table].label}</strong>
                <span className="small field-error">{r.error}</span>
                <div className="row tight">
                  <button type="button" className="btn subtle sm grow" onClick={() => void engine?.retryRejected(r.key)}>
                    Renvoyer
                  </button>
                  <button type="button" className="btn danger sm grow" onClick={() => void engine?.discardRejected(r.key)}>
                    Abandonner
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {!sync.online && <Empty compact icon={CloudOff} title="Hors ligne">La synchronisation reprendra automatiquement au retour du réseau.</Empty>}
    </div>
  );
}

export default function DataPage() {
  const [tab, setTab] = useTabParam(TABS);
  return (
    <Page back="/profil" backOn="mobile" title="Données" subtitle="Export, import, sauvegarde et synchronisation">
      <div className="tabs" role="tablist" aria-label="Sections données">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'export' ? <ExportTab /> : tab === 'import' ? <ImportTab /> : <SyncTab />}
    </Page>
  );
}

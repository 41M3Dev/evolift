// Import d'un export Liftoff (CSV). Le fichier devient une sauvegarde au format de l'application, confiée à planImport :
// identifiants, validation et rattachement au compte restent donc communs à tous les imports.
import {
  DEFAULT_EXERCISES,
  TABLES,
  type Equipment,
  type MuscleGroup,
  type TableName,
  type TrackingMode,
} from '@korvyxa/shared';
import type { AnyRow } from '../db/db.ts';
import { parseCsvLines } from '../lib/csv.ts';
import { uuidV5 } from '../lib/id.ts';
import { ImportError, planImport, type Backup, type ImportPlan } from './transfer.ts';

export type WeightUnit = 'lb' | 'kg';

const KG_PER_LB = 0.45359237;
const NAME_MAX = 120;
const INSECURE = 'Cet import nécessite une connexion sécurisée : ouvrez l’application en HTTPS.';

/** Colonnes exigées, comparées sans casse ni accents. « Durée » est ignorée ; « RPE » et « Notes » sont facultatives. */
const COLUMNS = {
  date: 'date',
  workout: 'nom de la seance',
  exercise: "nom de l'exercice",
  order: 'ordre des series',
  weight: 'poids',
  reps: 'reps',
  distance: 'distance',
  seconds: 'secondes',
} as const;

type Field = keyof typeof COLUMNS | 'rpe' | 'notes';

export interface LiftoffRow {
  /** Numéro de ligne dans le fichier, en-tête compris. */
  line: number;
  cells: Record<Field, string>;
}

interface LiftoffSet {
  order: number;
  weightKg: number | null;
  reps: number | null;
  distanceM: number | null;
  durationSec: number | null;
  rpe: number | null;
  note: string;
}

interface LiftoffWorkout {
  /** Date et heure du fichier, normalisées : identifie la séance quel que soit le fuseau de l'appareil. */
  key: string;
  date: string;
  startedAt: string;
  name: string;
  exercises: Array<{ key: string; occurrence: number; sets: LiftoffSet[] }>;
}

export interface ExerciseDetails {
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  trackingMode: TrackingMode;
}

export interface LiftoffExercise {
  key: string;
  name: string;
  setCount: number;
  guess: ExerciseDetails;
}

export interface LiftoffData {
  workouts: LiftoffWorkout[];
  exercises: LiftoffExercise[];
  setCount: number;
  hasDistance: boolean;
  skipped: Array<{ line: number; reason: string }>;
}

/** Clé de comparaison des noms : casse, accents et espaces superflus ignorés. */
const normalise = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const headerKey = (text: string) => normalise(text).replace(/[’‘]/g, "'");

// ---------- Lecture du fichier ----------

/** Lignes du fichier, ou null si les en-têtes ne sont pas ceux d'un export Liftoff. */
export function readLiftoff(text: string): LiftoffRow[] | null {
  const { header, lines } = parseCsvLines(text);
  const index = new Map(header.map((title, i) => [headerKey(title), i]));
  if (Object.values(COLUMNS).some((title) => !index.has(title))) return null;
  // Sans Web Crypto, les identifiants seraient aléatoires et un second import créerait des doublons.
  if (!globalThis.crypto?.subtle) throw new ImportError(INSECURE);

  const fields = Object.entries({ ...COLUMNS, rpe: 'rpe', notes: 'notes' }) as Array<[Field, string]>;
  return lines.map(({ line, cells }) => ({
    line,
    cells: Object.fromEntries(fields.map(([field, title]) => [field, (cells[index.get(title) ?? -1] ?? '').trim()])) as Record<Field, string>,
  }));
}

const toNumber = (cell: string) => (cell === '' ? 0 : Number(cell.replace(/\s/g, '').replace(',', '.')));

const toKg = (weight: number, unit: WeightUnit) => Math.round(weight * (unit === 'lb' ? KG_PER_LB : 1) * 100) / 100;

const weightsOf = (rows: LiftoffRow[]) => rows.map((r) => toNumber(r.cells.weight)).filter((w) => Number.isFinite(w) && w > 0);

/** « Livres » si la plupart des poids, une fois convertis, tombent sur des multiples de 0,5 kg. */
export function suggestUnit(rows: LiftoffRow[]): WeightUnit {
  const weights = weightsOf(rows);
  const round = weights.filter((w) => {
    const halves = w * KG_PER_LB * 2;
    return Math.abs(halves - Math.round(halves)) < 0.01;
  });
  return round.length > weights.length / 2 ? 'lb' : 'kg';
}

/** Quelques poids distincts du fichier, avant et après conversion. */
export function weightExamples(rows: LiftoffRow[], unit: WeightUnit, count = 4): Array<{ from: number; toKg: number }> {
  return [...new Set(weightsOf(rows))].slice(0, count).map((from) => ({ from, toKg: toKg(from, unit) }));
}

function parseLocalDate(text: string): { key: string; date: string; startedAt: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0)) as [number, number, number, number, number, number];
  const at = new Date(year, month - 1, day, hour, minute, second);
  if (at.getMonth() !== month - 1 || at.getDate() !== day || hour > 23 || minute > 59 || second > 59) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  return { key: `${date} ${match[4]}:${match[5]}:${match[6] ?? '00'}`, date, startedAt: at.toISOString() };
}

const MEASURES = [
  { field: 'weight', label: 'poids', max: 2000 },
  { field: 'reps', label: 'nombre de répétitions', max: 10_000 },
  { field: 'distance', label: 'distance', max: 1_000_000 },
  { field: 'seconds', label: 'durée en secondes', max: 86_400 },
] as const;

/** Lit la série d'une ligne, ou renvoie la raison de son rejet. */
function parseSet(cells: LiftoffRow['cells'], unit: WeightUnit): LiftoffSet | string {
  if (!/^\d{1,5}$/.test(cells.order)) return `ordre de série invalide (« ${cells.order} »)`;

  const values: Record<string, number | null> = {};
  for (const { field, label, max } of MEASURES) {
    const raw = toNumber(cells[field]);
    const value = field === 'weight' ? toKg(raw, unit) : field === 'seconds' ? Math.round(raw) : raw;
    if (!Number.isFinite(value) || value < 0 || value > max) return `${label} invalide (« ${cells[field]} »)`;
    if (field === 'reps' && !Number.isInteger(value)) return `${label} invalide (« ${cells[field]} »)`;
    // Liftoff écrit 0 quand la valeur n'a pas été saisie.
    values[field] = value === 0 ? null : value;
  }
  if (Object.values(values).every((value) => value === null)) return 'aucune valeur (poids, répétitions, distance ou durée)';

  const rpe = toNumber(cells.rpe);
  if (!Number.isFinite(rpe) || (rpe !== 0 && (rpe < 1 || rpe > 10))) return `RPE invalide (« ${cells.rpe} »)`;
  if (cells.notes.length > 500) return 'note de plus de 500 caractères';

  return {
    order: Number(cells.order),
    weightKg: values.weight!,
    reps: values.reps!,
    distanceM: values.distance!,
    durationSec: values.seconds!,
    rpe: rpe === 0 ? null : rpe,
    note: cells.notes,
  };
}

/** Regroupe les lignes en séances, exercices et séries. Une ligne invalide est écartée sans bloquer les autres. */
export function analyseLiftoff(rows: LiftoffRow[], unit: WeightUnit): LiftoffData {
  const workouts = new Map<string, LiftoffWorkout>();
  const exercises = new Map<string, { name: string; sets: LiftoffSet[] }>();
  const skipped: LiftoffData['skipped'] = [];
  let setCount = 0;

  for (const { line, cells } of rows) {
    const skip = (reason: string) => skipped.push({ line, reason });

    const when = parseLocalDate(cells.date);
    if (!when) {
      skip(`date invalide (« ${cells.date} »)`);
      continue;
    }
    const key = normalise(cells.exercise);
    if (!key || cells.exercise.length > NAME_MAX) {
      skip(key ? `nom d’exercice de plus de ${NAME_MAX} caractères` : 'nom d’exercice manquant');
      continue;
    }
    const set = parseSet(cells, unit);
    if (typeof set === 'string') {
      skip(set);
      continue;
    }

    let workout = workouts.get(when.key);
    if (!workout) workouts.set(when.key, (workout = { ...when, name: '', exercises: [] }));
    workout.name ||= cells.workout.slice(0, NAME_MAX);

    // Un numéro de série déjà vu signale que l'exercice a été repris plus loin dans la même séance.
    const blocks = workout.exercises.filter((e) => e.key === key);
    let block = blocks.at(-1);
    if (!block || block.sets.some((s) => s.order === set.order)) {
      block = { key, occurrence: blocks.length, sets: [] };
      workout.exercises.push(block);
    }
    block.sets.push(set);

    const exercise = exercises.get(key);
    if (exercise) exercise.sets.push(set);
    else exercises.set(key, { name: cells.exercise, sets: [set] });
    setCount += 1;
  }

  for (const workout of workouts.values()) {
    workout.name ||= `Séance du ${workout.date.split('-').reverse().join('/')}`;
    for (const exercise of workout.exercises) exercise.sets.sort((a, b) => a.order - b.order);
  }

  return {
    workouts: [...workouts.values()],
    exercises: [...exercises].map(([key, { name, sets }]) => ({ key, name, setCount: sets.length, guess: guessDetails(key, sets) })),
    setCount,
    hasDistance: [...exercises.values()].some((e) => e.sets.some((s) => s.distanceM !== null)),
    skipped,
  };
}

// ---------- Préremplissage des exercices ----------

/** Le premier motif trouvé dans le nom (sans accents) l'emporte : du plus précis au plus général. */
const MUSCLE_RULES: Array<[RegExp, MuscleGroup]> = [
  [/epaule[- ]?jete|\bclean\b|snatch|arrache|burpee|swing|thruster|traineau|sled|wall ball/, 'full_body'],
  [/triceps|barre au front|skull|pushdown/, 'triceps'],
  [/mollet|\bcalf|calves/, 'calves'],
  [/avant-bras|poignet|poigne|wrist|forearm|fermier|farmer|curl inverse/, 'forearms'],
  [/ischio|hamstring|leg curl|curl.*jambe|flexion.*jambe|roumain|romanian|jambes tendues|nordic/, 'hamstrings'],
  [/fessier|glute|hip thrust|abduct|kickback/, 'glutes'],
  [/abdo|crunch|gainage|planche|plank|releve de (jambe|genou|buste)|sit-?up|oblique|russian|leg raise/, 'abs'],
  [/cuisse|squat|fente|lunge|leg press|leg extension|extension.*jambe|quadri|adduct|step-?up/, 'quads'],
  [/biceps|curl/, 'biceps'],
  [/epaule|militaire|elevation|lateral raise|front raise|oiseau|ecarte inverse|reverse fly|rear delt|shoulder|overhead|arnold|deltoid|menton/, 'shoulders'],
  [/traction|tirage|rowing|\brows?\b|souleve de terre|deadlift|pull-?up|chin-?up|pull-?down|pull-?over|face pull|\bdos\b|lombaire|shrug|haussement/, 'back'],
  [/couche|incline|decline|\bpec|ecarte|pompe|\bdips?\b|bench|chest|push-?up|\bfly|poitrine/, 'chest'],
  [/presse/, 'quads'],
];

const EQUIPMENT_RULES: Array<[RegExp, Equipment]> = [
  [/haltere|dumbbell/, 'dumbbell'],
  [/kettlebell/, 'kettlebell'],
  [/elastique|\bbands?\b/, 'band'],
  [/machine|smith|guide|assiste|presse|leg (press|curl|extension)|pec deck|hack/, 'machine'],
  [/poulie|cable|tirage|pull-?down/, 'cable'],
  [/traction|pompe|\bdips?\b|gainage|planche|plank|crunch|burpee|pull-?up|chin-?up|push-?up|sit-?up|barre fixe/, 'bodyweight'],
  [/\bbarre\b|barbell|couche|squat|souleve de terre|deadlift/, 'barbell'],
];

const DEFAULTS = new Map(DEFAULT_EXERCISES.map((e) => [normalise(e.name), e]));

const firstMatch = <T>(rules: Array<[RegExp, T]>, text: string) => rules.find(([pattern]) => pattern.test(text))?.[1];

/** Le type de suivi vient des valeurs réellement saisies, le reste du nom. */
function guessDetails(key: string, sets: LiftoffSet[]): ExerciseDetails {
  const known = DEFAULTS.get(key);
  const count = (field: 'weightKg' | 'reps' | 'durationSec' | 'distanceM') => sets.filter((s) => s[field] !== null).length;
  const weighted = count('weightKg') > 0;
  const reps = count('reps');
  const duration = count('durationSec');
  const distance = count('distanceM');

  let trackingMode: TrackingMode = weighted ? 'weight_reps' : 'reps';
  if (distance > reps) trackingMode = 'weight_distance';
  else if (duration > reps) trackingMode = weighted ? 'weight_duration' : 'duration';

  return {
    muscleGroup: known?.muscleGroup ?? firstMatch(MUSCLE_RULES, key) ?? 'full_body',
    equipment: known?.equipment ?? firstMatch(EQUIPMENT_RULES, key) ?? (weighted ? 'other' : 'bodyweight'),
    trackingMode,
  };
}

// ---------- Préparation de l'import ----------

/** Identifiant stable : le même contenu redonne le même, donc un second import met à jour au lieu de dupliquer. */
async function stableId(name: string): Promise<string> {
  const id = await uuidV5(name);
  if (!id) throw new ImportError(INSECURE);
  return id;
}

const exerciseSourceId = (key: string) => stableId(`liftoff:exercise:${key}`);

/** Exercices du fichier déjà présents dans la bibliothèque : clé du fichier → ligne existante. */
export async function matchExercises(exercises: LiftoffExercise[], library: AnyRow[], scope: string): Promise<Map<string, AnyRow>> {
  const byName = new Map<string, AnyRow>();
  // À nom égal, un exercice actif passe avant un exercice archivé.
  for (const row of [...library].sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)))) {
    const key = normalise(String(row.name));
    if (!byName.has(key)) byName.set(key, row);
  }
  const byId = new Map(library.map((row) => [row.id, row]));

  const matches = new Map<string, AnyRow>();
  for (const { key } of exercises) {
    // Un exercice créé par un import précédent puis renommé se retrouve par l'identifiant que planImport lui a donné.
    const row = byName.get(key) ?? byId.get(await stableId(`${scope}:exercises:${await exerciseSourceId(key)}`));
    if (row) matches.set(key, row);
  }
  return matches;
}

export async function planLiftoff(
  data: LiftoffData,
  details: Record<string, ExerciseDetails>,
  matches: Map<string, AnyRow>,
  existingIds: (table: TableName) => Set<string>,
  scope: string,
): Promise<ImportPlan> {
  const exercises: Array<Record<string, unknown>> = [];
  const workouts: Array<Record<string, unknown>> = [];
  const workoutExercises: Array<Record<string, unknown>> = [];
  const sets: Array<Record<string, unknown>> = [];

  const exerciseIds = new Map<string, string>();
  for (const { key, name, guess } of data.exercises) {
    const existing = matches.get(key);
    const id = existing?.id ?? (await exerciseSourceId(key));
    exerciseIds.set(key, id);
    if (!existing) exercises.push({ id, name, ...(details[key] ?? guess) });
  }

  for (const workout of data.workouts) {
    const workoutId = await stableId(`liftoff:workout:${workout.key}`);
    workouts.push({ id: workoutId, name: workout.name, date: workout.date, startedAt: workout.startedAt, status: 'completed' });

    for (const [position, exercise] of workout.exercises.entries()) {
      const source = `${workout.key}:${exercise.key}:${exercise.occurrence}`;
      const workoutExerciseId = await stableId(`liftoff:workout_exercise:${source}`);
      workoutExercises.push({ id: workoutExerciseId, workoutId, exerciseId: exerciseIds.get(exercise.key), position });

      for (const [setPosition, { order, ...values }] of exercise.sets.entries()) {
        sets.push({ ...values, id: await stableId(`liftoff:set:${source}:${order}`), workoutExerciseId, position: setPosition });
      }
    }
  }

  const backup: Backup = {
    app: 'korvyxa',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    tables: { exercises, workouts, workout_exercises: workoutExercises, workout_sets: sets },
  };
  const plan = await planImport(backup, existingIds, scope);
  // Tout a déjà été contrôlé ligne par ligne : ne rien écrire plutôt que d'importer une séance incomplète.
  const refused = plan.skipped[0];
  if (refused) throw new ImportError(`Import annulé : ${TABLES[refused.table].label} — ${refused.reason}`);
  return plan;
}

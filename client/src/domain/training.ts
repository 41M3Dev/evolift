// Analyses de musculation. Fonctions pures sur les lignes locales : chaque nombre affiché dans
// l'app provient de séries réellement saisies par l'utilisateur, et tout ce qui ne peut pas être calculé vaut null.
import type { TrackingMode } from '@korvyxa/shared';
import type { LocalRow } from '../db/db.ts';
import { inPeriod, type Period } from '../lib/periods.ts';
import { groupBy, mean } from '../lib/stats.ts';

export type Workout = LocalRow<'workouts'>;
export type WorkoutExercise = LocalRow<'workout_exercises'>;
export type WorkoutSet = LocalRow<'workout_sets'>;
export type Exercise = LocalRow<'exercises'>;

export interface TrainingData {
  workouts: Workout[];
  workoutExercises: WorkoutExercise[];
  sets: WorkoutSet[];
  exercises: Exercise[];
}

/** Un exercice réalisé lors d'une séance, avec ses séries dans l'ordre. */
export interface SessionEntry {
  workout: Workout;
  exercise: Exercise;
  item: WorkoutExercise;
  /** Toutes les séries, dans l'ordre. */
  sets: WorkoutSet[];
  /** Séries terminées hors échauffement : celles qui comptent pour les statistiques. */
  workSets: WorkoutSet[];
}

export interface TrainingIndex {
  exerciseById: Map<string, Exercise>;
  workoutById: Map<string, Workout>;
  /** Entrées de chaque séance, dans l'ordre où elles ont été réalisées. */
  byWorkout: Map<string, SessionEntry[]>;
  /** Entrées de chaque exercice sur les séances terminées, de la plus ancienne à la plus récente. */
  byExercise: Map<string, SessionEntry[]>;
  /** Séances terminées, de la plus ancienne à la plus récente. */
  completed: Workout[];
}

const byPosition = <T extends { position: number; createdAt: string }>(a: T, b: T) =>
  a.position - b.position || (a.createdAt < b.createdAt ? -1 : 1);

const chronological = (a: Workout, b: Workout) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startedAt ?? a.createdAt) < (b.startedAt ?? b.createdAt) ? -1 : 1;

export function buildTrainingIndex(data: TrainingData): TrainingIndex {
  const exerciseById = new Map(data.exercises.map((e) => [e.id, e]));
  const workoutById = new Map(data.workouts.map((w) => [w.id, w]));
  const setsByItem = groupBy(data.sets, (s) => s.workoutExerciseId);

  const byWorkout = new Map<string, SessionEntry[]>();
  const byExercise = new Map<string, SessionEntry[]>();
  for (const item of [...data.workoutExercises].sort(byPosition)) {
    const workout = workoutById.get(item.workoutId);
    const exercise = exerciseById.get(item.exerciseId);
    if (!workout || !exercise) continue;
    const sets = (setsByItem.get(item.id) ?? []).sort(byPosition);
    const entry: SessionEntry = {
      workout,
      exercise,
      item,
      sets,
      workSets: sets.filter((s) => s.completed && !s.isWarmup),
    };
    const list = byWorkout.get(workout.id);
    if (list) list.push(entry);
    else byWorkout.set(workout.id, [entry]);
    if (workout.status === 'completed') {
      const history = byExercise.get(exercise.id);
      if (history) history.push(entry);
      else byExercise.set(exercise.id, [entry]);
    }
  }
  for (const history of byExercise.values()) history.sort((a, b) => chronological(a.workout, b.workout));

  return {
    exerciseById,
    workoutById,
    byWorkout,
    byExercise,
    completed: data.workouts.filter((w) => w.status === 'completed').sort(chronological),
  };
}

// ---------- Métriques par série ----------

/** Une répétition maximale estimée (Epley). N'a de sens que pour un nombre de répétitions modéré. */
export function estimateOneRepMax(weightKg: number, reps: number): number | null {
  if (weightKg <= 0 || reps <= 0 || reps > 15) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

/** Charge déplacée par une série (kg × répétitions). Zéro quand la série n'a pas de charge externe. */
export function setVolume(set: WorkoutSet): number {
  return (set.weightKg ?? 0) * (set.reps ?? 0);
}

export interface EntryMetrics {
  setCount: number;
  volume: number;
  totalReps: number;
  topWeight: number | null;
  bestReps: number | null;
  bestE1rm: number | null;
  bestDuration: number | null;
  totalDuration: number;
  bestDistance: number | null;
  totalDistance: number;
}

const maxOrNull = (values: number[]) => (values.length ? Math.max(...values) : null);

export function entryMetrics(entry: SessionEntry): EntryMetrics {
  const sets = entry.workSets;
  const weights = sets.map((s) => s.weightKg).filter((v): v is number => v != null && v > 0);
  const reps = sets.map((s) => s.reps).filter((v): v is number => v != null && v > 0);
  const durations = sets.map((s) => s.durationSec).filter((v): v is number => v != null && v > 0);
  const distances = sets.map((s) => s.distanceM).filter((v): v is number => v != null && v > 0);
  const e1rms = sets
    .map((s) => (s.weightKg != null && s.reps != null ? estimateOneRepMax(s.weightKg, s.reps) : null))
    .filter((v): v is number => v != null);
  return {
    setCount: sets.length,
    volume: sets.reduce((total, s) => total + setVolume(s), 0),
    totalReps: reps.reduce((a, b) => a + b, 0),
    topWeight: maxOrNull(weights),
    bestReps: maxOrNull(reps),
    bestE1rm: maxOrNull(e1rms),
    bestDuration: maxOrNull(durations),
    totalDuration: durations.reduce((a, b) => a + b, 0),
    bestDistance: maxOrNull(distances),
    totalDistance: distances.reduce((a, b) => a + b, 0),
  };
}

export interface PerformanceMetric {
  key: 'e1rm' | 'reps' | 'duration' | 'weight' | 'distance';
  label: string;
  unit: string;
}

/** Le nombre qui résume le mieux une séance pour ce type d'exercice. */
export function performanceMetric(mode: TrackingMode): PerformanceMetric {
  switch (mode) {
    case 'weight_reps':
      return { key: 'e1rm', label: '1RM estimé', unit: 'kg' };
    case 'reps':
      return { key: 'reps', label: 'Meilleure série', unit: 'reps' };
    case 'duration':
      return { key: 'duration', label: 'Meilleure durée', unit: 's' };
    case 'weight_duration':
    case 'weight_distance':
      return { key: 'weight', label: 'Charge max', unit: 'kg' };
  }
}

export function performanceScore(entry: SessionEntry): number | null {
  const m = entryMetrics(entry);
  switch (entry.exercise.trackingMode) {
    case 'weight_reps':
      // Se rabat sur la charge max quand les répétitions sont trop nombreuses pour estimer un 1RM.
      return m.bestE1rm ?? m.topWeight;
    case 'reps':
      return m.bestReps;
    case 'duration':
      return m.bestDuration;
    case 'weight_duration':
      return m.topWeight ?? m.bestDuration;
    case 'weight_distance':
      return m.topWeight ?? m.bestDistance;
  }
}

// ---------- Métriques par séance ----------

export interface WorkoutMetrics {
  exerciseCount: number;
  setCount: number;
  volume: number;
  totalReps: number;
  durationMin: number | null;
}

export function workoutDurationMin(workout: Workout): number | null {
  if (workout.durationMin != null) return workout.durationMin;
  if (workout.startedAt && workout.endedAt) {
    const minutes = (new Date(workout.endedAt).getTime() - new Date(workout.startedAt).getTime()) / 60_000;
    return minutes > 0 ? Math.round(minutes) : null;
  }
  return null;
}

export function workoutMetrics(index: TrainingIndex, workoutId: string): WorkoutMetrics {
  const entries = index.byWorkout.get(workoutId) ?? [];
  const workout = index.workoutById.get(workoutId);
  let setCount = 0;
  let volume = 0;
  let totalReps = 0;
  for (const entry of entries) {
    const m = entryMetrics(entry);
    setCount += m.setCount;
    volume += m.volume;
    totalReps += m.totalReps;
  }
  return {
    exerciseCount: entries.length,
    setCount,
    volume,
    totalReps,
    durationMin: workout ? workoutDurationMin(workout) : null,
  };
}

// ---------- Records personnels ----------

export type RecordType = 'weight' | 'e1rm' | 'reps' | 'volume' | 'duration' | 'distance';

export const RECORD_LABELS: Record<RecordType, string> = {
  weight: 'Charge maximale',
  e1rm: '1RM estimé',
  reps: 'Répétitions sur une série',
  volume: 'Volume sur une séance',
  duration: 'Durée sur une série',
  distance: 'Distance sur une série',
};

export const RECORD_UNITS: Record<RecordType, string> = {
  weight: 'kg',
  e1rm: 'kg',
  reps: 'reps',
  volume: 'kg',
  duration: 's',
  distance: 'm',
};

export interface PersonalRecord {
  exerciseId: string;
  exerciseName: string;
  type: RecordType;
  value: number;
  /** Meilleur résultat précédent, null s'il s'agit de la première séance de l'exercice. */
  previous: number | null;
  date: string;
  workoutId: string;
}

const RECORD_TYPES_BY_MODE: Record<TrackingMode, RecordType[]> = {
  weight_reps: ['weight', 'e1rm', 'volume'],
  reps: ['reps'],
  duration: ['duration'],
  weight_duration: ['weight', 'duration'],
  weight_distance: ['weight', 'distance'],
};

function recordValue(type: RecordType, m: EntryMetrics): number | null {
  switch (type) {
    case 'weight':
      return m.topWeight;
    case 'e1rm':
      return m.bestE1rm;
    case 'reps':
      return m.bestReps;
    case 'volume':
      return m.volume > 0 ? m.volume : null;
    case 'duration':
      return m.bestDuration;
    case 'distance':
      return m.bestDistance;
  }
}

/**
 * Parcourt l'historique d'un exercice et renvoie chaque fois qu'un record a été battu, du plus ancien au plus récent.
 * La toute première séance sert de référence et n'est pas comptée comme un record.
 */
export function recordHistory(history: SessionEntry[]): PersonalRecord[] {
  const out: PersonalRecord[] = [];
  const first = history[0];
  if (!first) return out;
  const types = RECORD_TYPES_BY_MODE[first.exercise.trackingMode];
  const best = new Map<RecordType, number>();
  history.forEach((entry, i) => {
    const metrics = entryMetrics(entry);
    for (const type of types) {
      const value = recordValue(type, metrics);
      if (value == null) continue;
      const previous = best.get(type);
      if (previous === undefined || value > previous) {
        best.set(type, value);
        if (i > 0 && previous !== undefined) {
          out.push({
            exerciseId: entry.exercise.id,
            exerciseName: entry.exercise.name,
            type,
            value,
            previous,
            date: entry.workout.date,
            workoutId: entry.workout.id,
          });
        }
      }
    }
  });
  return out;
}

/** Records actuels d'un exercice, un par type de record ayant des données. */
export function currentRecords(history: SessionEntry[]): PersonalRecord[] {
  const first = history[0];
  if (!first) return [];
  const out: PersonalRecord[] = [];
  for (const type of RECORD_TYPES_BY_MODE[first.exercise.trackingMode]) {
    let best = null as PersonalRecord | null;
    for (const entry of history) {
      const value = recordValue(type, entryMetrics(entry));
      if (value == null) continue;
      const previousBest = best as PersonalRecord | null;
      if (!previousBest || value > previousBest.value) {
        best = {
          exerciseId: entry.exercise.id,
          exerciseName: entry.exercise.name,
          type,
          value,
          previous: previousBest?.value ?? null,
          date: entry.workout.date,
          workoutId: entry.workout.id,
        };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/** Tous les records battus sur l'ensemble des exercices, les plus récents en premier. */
export function allRecords(index: TrainingIndex, period?: Period): PersonalRecord[] {
  const out: PersonalRecord[] = [];
  for (const history of index.byExercise.values()) {
    for (const record of recordHistory(history)) {
      if (!period || inPeriod(record.date, period)) out.push(record);
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function recordsOfWorkout(index: TrainingIndex, workoutId: string): PersonalRecord[] {
  const out: PersonalRecord[] = [];
  for (const entry of index.byWorkout.get(workoutId) ?? []) {
    const history = index.byExercise.get(entry.exercise.id) ?? [];
    for (const record of recordHistory(history)) if (record.workoutId === workoutId) out.push(record);
  }
  return out;
}

// ---------- Progression ----------

export type Trend = 'progress' | 'plateau' | 'regress' | 'insufficient';

export const TREND_LABELS: Record<Trend, string> = {
  progress: 'En progression',
  plateau: 'Stagnation',
  regress: 'En régression',
  insufficient: 'Données insuffisantes',
};

export interface ExerciseTrend {
  exercise: Exercise;
  trend: Trend;
  /** Variation relative entre les deux moitiés de la fenêtre (0,05 = +5 %). */
  change: number | null;
  sessions: number;
  lastDate: string | null;
  lastScore: number | null;
  metric: PerformanceMetric;
}

/** Séances comparées de chaque côté : les 3 dernières contre les 3 précédentes. */
export const TREND_WINDOW = 3;
/** Les variations inférieures à ce seuil sont considérées comme un plateau. */
export const TREND_THRESHOLD = 0.025;

/**
 * Compare la performance moyenne des dernières séances avec celle des séances juste avant.
 * Nécessite au moins quatre séances avec un score mesurable ; sinon la tendance est « insufficient »
 * plutôt que devinée.
 */
export function exerciseTrend(history: SessionEntry[], exercise: Exercise): ExerciseTrend {
  const metric = performanceMetric(exercise.trackingMode);
  const scored = history
    .map((entry) => ({ date: entry.workout.date, score: performanceScore(entry) }))
    .filter((s): s is { date: string; score: number } => s.score != null);
  const last = scored[scored.length - 1];
  const base = {
    exercise,
    sessions: scored.length,
    lastDate: last?.date ?? null,
    lastScore: last?.score ?? null,
    metric,
  };
  if (scored.length < 4) return { ...base, trend: 'insufficient', change: null };

  const recent = scored.slice(-TREND_WINDOW);
  const before = scored.slice(-TREND_WINDOW * 2, -TREND_WINDOW);
  const recentMean = mean(recent.map((s) => s.score))!;
  const beforeMean = mean(before.map((s) => s.score))!;
  if (beforeMean === 0) return { ...base, trend: 'insufficient', change: null };
  const change = (recentMean - beforeMean) / beforeMean;
  const trend: Trend = change > TREND_THRESHOLD ? 'progress' : change < -TREND_THRESHOLD ? 'regress' : 'plateau';
  return { ...base, trend, change };
}

export function allExerciseTrends(index: TrainingIndex): ExerciseTrend[] {
  const out: ExerciseTrend[] = [];
  for (const [exerciseId, history] of index.byExercise) {
    const exercise = index.exerciseById.get(exerciseId);
    if (exercise) out.push(exerciseTrend(history, exercise));
  }
  return out.sort((a, b) => ((a.lastDate ?? '') < (b.lastDate ?? '') ? 1 : -1));
}

// ---------- Comparaison de séances ----------

export interface EntryComparison {
  exercise: Exercise;
  a: EntryMetrics | null;
  b: EntryMetrics | null;
  scoreA: number | null;
  scoreB: number | null;
  /** Variation relative du score de performance de A à B. */
  change: number | null;
}

/** Métriques côte à côte de deux séances, exercice par exercice (A est la référence). */
export function compareWorkouts(index: TrainingIndex, workoutA: string, workoutB: string): EntryComparison[] {
  const a = index.byWorkout.get(workoutA) ?? [];
  const b = index.byWorkout.get(workoutB) ?? [];
  const ids: string[] = [];
  for (const entry of [...a, ...b]) if (!ids.includes(entry.exercise.id)) ids.push(entry.exercise.id);
  return ids.map((exerciseId) => {
    const entryA = a.find((e) => e.exercise.id === exerciseId) ?? null;
    const entryB = b.find((e) => e.exercise.id === exerciseId) ?? null;
    const scoreA = entryA ? performanceScore(entryA) : null;
    const scoreB = entryB ? performanceScore(entryB) : null;
    return {
      exercise: (entryA ?? entryB)!.exercise,
      a: entryA ? entryMetrics(entryA) : null,
      b: entryB ? entryMetrics(entryB) : null,
      scoreA,
      scoreB,
      change: scoreA != null && scoreB != null && scoreA !== 0 ? (scoreB - scoreA) / scoreA : null,
    };
  });
}

// ---------- Agrégats par période ----------

export interface TrainingSummary {
  workouts: number;
  volume: number;
  sets: number;
  durationMin: number;
  /** Séances dont la durée est inconnue (non comptées dans `durationMin`). */
  missingDuration: number;
}

export function trainingSummary(index: TrainingIndex, period: Period): TrainingSummary {
  const summary: TrainingSummary = { workouts: 0, volume: 0, sets: 0, durationMin: 0, missingDuration: 0 };
  for (const workout of index.completed) {
    if (!inPeriod(workout.date, period)) continue;
    const m = workoutMetrics(index, workout.id);
    summary.workouts += 1;
    summary.volume += m.volume;
    summary.sets += m.setCount;
    if (m.durationMin == null) summary.missingDuration += 1;
    else summary.durationMin += m.durationMin;
  }
  return summary;
}

/** Dernière entrée terminée d'un exercice avant une séance donnée (pour les indications « la dernière fois »). */
/** Champs saisis sur une série, selon le mode de suivi de l'exercice. */
export type SetValueField = 'weightKg' | 'reps' | 'durationSec' | 'distanceM';

/** Une série contient au moins une valeur saisie (répétitions, charge, durée ou distance). */
export function isSetFilled(set: WorkoutSet): boolean {
  return set.reps != null || set.weightKg != null || set.durationSec != null || set.distanceM != null;
}

/**
 * Valeurs récentes d'un champ pour un exercice, proposées en un tap pendant la saisie : séries de travail (validées,
 * hors échauffement) des séances terminées avant `before`, de la plus récente à la plus ancienne (dernière série
 * d'abord dans une séance), sans doublons ni valeurs nulles, au plus `limit`.
 */
export function recentValues(
  index: TrainingIndex,
  exerciseId: string,
  field: SetValueField,
  before?: Workout,
  limit = 3,
): number[] {
  const history = index.byExercise.get(exerciseId) ?? [];
  const out: number[] = [];
  for (let i = history.length - 1; i >= 0 && out.length < limit; i -= 1) {
    const entry = history[i]!;
    if (before && (entry.workout.id === before.id || chronological(entry.workout, before) > 0)) continue;
    for (let j = entry.workSets.length - 1; j >= 0 && out.length < limit; j -= 1) {
      const value = entry.workSets[j]![field];
      if (value != null && Number.isFinite(value) && value > 0 && !out.includes(value)) out.push(value);
    }
  }
  return out;
}

export function previousEntry(index: TrainingIndex, exerciseId: string, before: Workout): SessionEntry | null {
  const history = index.byExercise.get(exerciseId) ?? [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i]!;
    if (entry.workout.id !== before.id && chronological(entry.workout, before) < 0) return entry;
  }
  return null;
}

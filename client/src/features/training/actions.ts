// Commandes de séance : chacune est une écriture atomique unique dans la base locale.
import type { WorkoutCategory } from '@korvyxa/shared';
import { db, type LocalRow } from '../../db/db.ts';
import { removeRow, saveMany, saveRow, type Batch } from '../../db/repo.ts';
import { buildTrainingIndex, isSetFilled, previousEntry, type SessionEntry, type TrainingIndex } from '../../domain/training.ts';
import { today } from '../../lib/dates.ts';
import { newId } from '../../lib/id.ts';

async function loadIndex(): Promise<TrainingIndex> {
  const database = db();
  const [workouts, workoutExercises, sets, exercises] = await Promise.all([
    database.rows('workouts').toArray(),
    database.rows('workout_exercises').toArray(),
    database.rows('workout_sets').toArray(),
    database.rows('exercises').toArray(),
  ]);
  return buildTrainingIndex({ workouts, workoutExercises, sets, exercises });
}

/** Premier entier trouvé dans un objectif de répétitions en texte libre comme « 8-12 » ou « 10 ». */
function firstNumber(text: string): number | null {
  const match = /\d+/.exec(text);
  return match ? Number(match[0]) : null;
}

type SetSeed = Pick<LocalRow<'workout_sets'>, 'reps' | 'weightKg' | 'durationSec' | 'distanceM' | 'isWarmup'>;
const EMPTY_SET: SetSeed = { reps: null, weightKg: null, durationSec: null, distanceM: null, isWarmup: false };

function setRows(workoutExerciseId: string, seeds: SetSeed[]): Batch {
  return seeds.map((seed, position) => ({
    table: 'workout_sets' as const,
    // Les séries pré-remplies commencent non cochées : elles ne comptent qu'une fois confirmées par l'utilisateur.
    row: { workoutExerciseId, position, ...seed, completed: false },
  }));
}

const seedsFrom = (entry: SessionEntry | null): SetSeed[] =>
  entry
    ? entry.workSets.map((s) => ({
        reps: s.reps,
        weightKg: s.weightKg,
        durationSec: s.durationSec,
        distanceM: s.distanceM,
        isWarmup: false,
      }))
    : [];

export interface StartOptions {
  name: string;
  category: WorkoutCategory;
  date?: string;
  templateId?: string | null;
}

/** Crée une séance, pré-remplie à partir d'un modèle s'il est fourni. Renvoie son id. */
export async function startWorkout(options: StartOptions): Promise<string> {
  const database = db();
  const date = options.date ?? today();
  const workoutId = newId();
  const batch: Batch = [
    {
      table: 'workouts',
      row: {
        id: workoutId,
        name: options.name,
        category: options.category,
        date,
        templateId: options.templateId ?? null,
        status: 'in_progress',
        // Seule une séance commencée aujourd'hui est chronométrée en direct.
        startedAt: date === today() ? new Date().toISOString() : null,
      },
    },
  ];

  if (options.templateId) {
    const index = await loadIndex();
    const items = await database.rows('template_exercises').where('templateId').equals(options.templateId).sortBy('position');
    const reference = { id: workoutId, date, startedAt: null, createdAt: new Date().toISOString() } as LocalRow<'workouts'>;
    items.forEach((item, position) => {
      if (!index.exerciseById.has(item.exerciseId)) return;
      const workoutExerciseId = newId();
      batch.push({
        table: 'workout_exercises',
        row: { id: workoutExerciseId, workoutId, exerciseId: item.exerciseId, position, restSec: item.restSec, notes: item.notes },
      });
      const last = seedsFrom(previousEntry(index, item.exerciseId, reference));
      const seeds: SetSeed[] = Array.from({ length: item.targetSets }, (_, i) => ({
        ...EMPTY_SET,
        // La dernière performance d'abord, puis les objectifs du modèle.
        reps: last[i]?.reps ?? firstNumber(item.targetReps),
        weightKg: last[i]?.weightKg ?? item.targetWeightKg,
        durationSec: last[i]?.durationSec ?? item.targetDurationSec,
        distanceM: last[i]?.distanceM ?? null,
      }));
      batch.push(...setRows(workoutExerciseId, seeds));
    });
  }
  await saveMany(batch);
  return workoutId;
}

/** Démarre aujourd'hui une nouvelle séance avec les mêmes exercices et séries qu'une séance existante. */
export async function duplicateWorkout(sourceId: string): Promise<string | null> {
  const index = await loadIndex();
  const source = index.workoutById.get(sourceId);
  if (!source) return null;
  const workoutId = newId();
  const batch: Batch = [
    {
      table: 'workouts',
      row: {
        id: workoutId,
        name: source.name,
        category: source.category,
        templateId: source.templateId,
        date: today(),
        status: 'in_progress',
        startedAt: new Date().toISOString(),
      },
    },
  ];
  (index.byWorkout.get(sourceId) ?? []).forEach((entry, position) => {
    const workoutExerciseId = newId();
    batch.push({
      table: 'workout_exercises',
      row: { id: workoutExerciseId, workoutId, exerciseId: entry.exercise.id, position, restSec: entry.item.restSec },
    });
    const seeds = entry.sets.map((s) => ({
      reps: s.reps,
      weightKg: s.weightKg,
      durationSec: s.durationSec,
      distanceM: s.distanceM,
      isWarmup: s.isWarmup,
    }));
    batch.push(...setRows(workoutExerciseId, seeds.length ? seeds : [EMPTY_SET]));
  });
  await saveMany(batch);
  return workoutId;
}

/** Ajoute un exercice à une séance, avec des séries reprenant la dernière fois qu'il a été réalisé. */
export async function addExerciseToWorkout(workoutId: string, exerciseId: string): Promise<void> {
  const index = await loadIndex();
  const workout = index.workoutById.get(workoutId);
  if (!workout) return;
  const position = (index.byWorkout.get(workoutId) ?? []).reduce((max, e) => Math.max(max, e.item.position + 1), 0);
  const workoutExerciseId = newId();
  const seeds = seedsFrom(previousEntry(index, exerciseId, workout));
  await saveMany([
    { table: 'workout_exercises', row: { id: workoutExerciseId, workoutId, exerciseId, position } },
    ...setRows(workoutExerciseId, seeds.length ? seeds : [EMPTY_SET]),
  ]);
}

/** Ajoute une série reprenant les valeurs de la précédente. */
export async function addSet(entry: SessionEntry): Promise<void> {
  const last = entry.sets[entry.sets.length - 1];
  await saveRow('workout_sets', {
    workoutExerciseId: entry.item.id,
    position: last ? last.position + 1 : 0,
    reps: last?.reps ?? null,
    weightKg: last?.weightKg ?? null,
    durationSec: last?.durationSec ?? null,
    distanceM: last?.distanceM ?? null,
    completed: false,
  });
}

/** Échange un exercice avec son voisin dans l'ordre de la séance. */
export async function moveExercise(entries: SessionEntry[], from: number, direction: -1 | 1): Promise<void> {
  const to = from + direction;
  if (to < 0 || to >= entries.length) return;
  const order = entries.map((e) => e.item);
  [order[from], order[to]] = [order[to]!, order[from]!];
  await saveMany(order.map((item, position) => ({ table: 'workout_exercises' as const, row: { ...item, position } })));
}

export interface FinishOptions {
  durationMin: number | null;
  rpe: number | null;
  notes: string;
  /**
   * Séries non cochées mais remplies : `validate` les coche et les garde, `delete` (par défaut) les supprime.
   * Les séries non cochées et vides sont toujours supprimées.
   */
  uncheckedFilled?: 'validate' | 'delete';
}

/** Nombre de séries non cochées qui contiennent une valeur saisie, à signaler avant de terminer la séance. */
export function countUncheckedFilled(entries: SessionEntry[]): number {
  return entries.reduce((n, entry) => n + entry.sets.filter((set) => !set.completed && isSetFilled(set)).length, 0);
}

/** Marque la séance comme terminée : les séries non cochées sont supprimées, ou validées si remplies et demandé. */
export async function finishWorkout(workout: LocalRow<'workouts'>, entries: SessionEntry[], options: FinishOptions): Promise<void> {
  const unchecked = entries.flatMap((entry) => entry.sets.filter((set) => !set.completed));
  const validated = options.uncheckedFilled === 'validate' ? unchecked.filter(isSetFilled) : [];
  const kept = new Set(validated.map((set) => set.id));
  for (const set of unchecked) if (!kept.has(set.id)) await removeRow('workout_sets', set.id);
  // Séries validées et séance terminée dans la même transaction.
  await saveMany([
    ...validated.map((set) => ({ table: 'workout_sets' as const, row: { ...set, completed: true } })),
    {
      table: 'workouts',
      row: {
        ...workout,
        status: 'completed',
        endedAt: workout.startedAt ? (workout.endedAt ?? new Date().toISOString()) : null,
        durationMin: options.durationMin,
        rpe: options.rpe,
        notes: options.notes,
      },
    },
  ]);
}

/** Enregistre la structure d'une séance comme modèle réutilisable. Renvoie l'id du modèle. */
export async function saveAsTemplate(workout: LocalRow<'workouts'>, entries: SessionEntry[], name: string): Promise<string> {
  const templateId = newId();
  const batch: Batch = [{ table: 'workout_templates', row: { id: templateId, name, category: workout.category } }];
  entries.forEach((entry, position) => {
    const sets = entry.workSets.length ? entry.workSets : entry.sets;
    const reps = sets.map((s) => s.reps).filter((r): r is number => r != null);
    const targetReps = reps.length ? (Math.min(...reps) === Math.max(...reps) ? String(reps[0]) : `${Math.min(...reps)}-${Math.max(...reps)}`) : '';
    batch.push({
      table: 'template_exercises',
      row: {
        templateId,
        exerciseId: entry.exercise.id,
        position,
        targetSets: Math.max(1, sets.length),
        targetReps,
        restSec: entry.item.restSec,
      },
    });
  });
  await saveMany(batch);
  return templateId;
}

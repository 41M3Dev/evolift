// Constructeurs de lignes locales utilisés par les tests unitaires.
import type { LocalRow } from '../db/db.ts';
import { buildTrainingIndex } from '../domain/training.ts';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const meta = () => ({ id: id(), createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', _v: 1 });

export function exercise(over: Partial<LocalRow<'exercises'>> = {}): LocalRow<'exercises'> {
  return { ...meta(), name: 'Développé couché', muscleGroup: 'chest', equipment: 'barbell', trackingMode: 'weight_reps', notes: '', isCustom: false, archived: false, ...over };
}

export function workout(date: string, over: Partial<LocalRow<'workouts'>> = {}): LocalRow<'workouts'> {
  return { ...meta(), templateId: null, name: 'Séance', category: 'upper', date, startedAt: null, endedAt: null, durationMin: 60, status: 'completed', rpe: null, notes: '', ...over };
}

type SetSpec = { weightKg?: number | null; reps?: number | null; durationSec?: number | null; isWarmup?: boolean; completed?: boolean };

/** Une séance par entrée : [date, séries de l'exercice donné]. */
export function trainingData(ex: LocalRow<'exercises'>, sessions: Array<[string, SetSpec[]]>) {
  const workouts: LocalRow<'workouts'>[] = [];
  const workoutExercises: LocalRow<'workout_exercises'>[] = [];
  const sets: LocalRow<'workout_sets'>[] = [];
  for (const [date, specs] of sessions) {
    const w = workout(date);
    workouts.push(w);
    const we: LocalRow<'workout_exercises'> = { ...meta(), workoutId: w.id, exerciseId: ex.id, position: 0, restSec: null, rpe: null, notes: '' };
    workoutExercises.push(we);
    specs.forEach((s, position) =>
      sets.push({
        ...meta(),
        workoutExerciseId: we.id,
        position,
        reps: s.reps ?? null,
        weightKg: s.weightKg ?? null,
        durationSec: s.durationSec ?? null,
        distanceM: null,
        rpe: null,
        isWarmup: s.isWarmup ?? false,
        completed: s.completed ?? true,
        note: '',
      }),
    );
  }
  return { workouts, workoutExercises, sets, exercises: [ex] };
}

export function index(ex: LocalRow<'exercises'>, sessions: Array<[string, SetSpec[]]>) {
  return buildTrainingIndex(trainingData(ex, sessions));
}

export function measurement(date: string, over: Partial<LocalRow<'body_measurements'>> = {}): LocalRow<'body_measurements'> {
  return { ...meta(), date, weightKg: null, bodyFatPct: null, musclePct: null, waterPct: null, waistCm: null, chestCm: null, armCm: null, thighCm: null, hipsCm: null, custom: {}, note: '', ...over };
}

export function cardio(date: string, over: Partial<LocalRow<'cardio_activities'>> = {}): LocalRow<'cardio_activities'> {
  return { ...meta(), type: 'run', customLabel: '', date, distanceKm: null, durationSec: 1800, avgHr: null, maxHr: null, calories: null, elevationM: null, rpe: null, eventId: null, notes: '', ...over };
}

export function meal(date: string, over: Partial<LocalRow<'meal_entries'>> = {}): LocalRow<'meal_entries'> {
  return { ...meta(), date, meal: 'lunch', name: 'Repas', foodId: null, quantity: 1, calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, ...over };
}

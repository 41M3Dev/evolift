import { describe, expect, it } from 'vitest';
import { exercise, index } from '../test/fixtures.ts';
import {
  allRecords,
  compareWorkouts,
  currentRecords,
  entryMetrics,
  estimateOneRepMax,
  exerciseTrend,
  recordHistory,
  trainingSummary,
} from './training.ts';

describe('métriques de musculation', () => {
  it('estime le 1RM avec Epley et refuse les séries trop longues', () => {
    expect(estimateOneRepMax(100, 1)).toBe(100);
    expect(estimateOneRepMax(100, 5)).toBeCloseTo(116.67, 2);
    expect(estimateOneRepMax(100, 20)).toBeNull();
    expect(estimateOneRepMax(0, 5)).toBeNull();
  });

  it('ignore les séries d’échauffement et non validées', () => {
    const ex = exercise();
    const idx = index(ex, [
      ['2026-01-05', [{ weightKg: 40, reps: 10, isWarmup: true }, { weightKg: 80, reps: 8 }, { weightKg: 80, reps: 6 }, { weightKg: 200, reps: 1, completed: false }]],
    ]);
    const entry = idx.byExercise.get(ex.id)![0]!;
    const m = entryMetrics(entry);
    expect(m.setCount).toBe(2);
    expect(m.volume).toBe(80 * 8 + 80 * 6);
    expect(m.topWeight).toBe(80);
  });

  it('détecte les records battus, sans compter la première séance', () => {
    const ex = exercise();
    const idx = index(ex, [
      ['2026-01-05', [{ weightKg: 80, reps: 8 }]],
      ['2026-01-08', [{ weightKg: 80, reps: 6 }]],
      ['2026-01-12', [{ weightKg: 85, reps: 6 }]],
    ]);
    const history = idx.byExercise.get(ex.id)!;
    const records = recordHistory(history);
    // 85 × 6 bat à la fois la charge max (80) et le 1RM estimé de 80 × 8 (101,3 → 102).
    expect(records.map((r) => r.type).sort()).toEqual(['e1rm', 'weight']);
    expect(records.find((r) => r.type === 'weight')).toMatchObject({ value: 85, previous: 80, date: '2026-01-12' });
    // La 2e séance (80 × 6) n'a rien battu : e1rm et volume inférieurs à la première.
    expect(records.every((r) => r.date === '2026-01-12')).toBe(true);
    const current = currentRecords(history);
    expect(current.find((r) => r.type === 'e1rm')!.value).toBeCloseTo(85 * (1 + 6 / 30), 5);
    expect(current.find((r) => r.type === 'volume')!.value).toBe(640);
    expect(allRecords(idx, { from: '2026-01-10', to: '2026-01-31' })).toHaveLength(2);
  });

  it('classe la tendance : progression, stagnation, régression, données insuffisantes', () => {
    const ex = exercise();
    const s = (w: number): Array<{ weightKg: number; reps: number }> => [{ weightKg: w, reps: 5 }];
    const dates = ['2026-01-01', '2026-01-03', '2026-01-05', '2026-01-07', '2026-01-09', '2026-01-11'];
    const make = (weights: number[]) => index(ex, weights.map((w, i) => [dates[i]!, s(w)]));
    const trend = (weights: number[]) => {
      const idx = make(weights);
      return exerciseTrend(idx.byExercise.get(ex.id)!, ex).trend;
    };
    expect(trend([80, 80, 80, 85, 85, 87.5])).toBe('progress');
    expect(trend([80, 80, 80, 80, 81, 80])).toBe('plateau');
    expect(trend([90, 90, 90, 80, 80, 80])).toBe('regress');
    expect(trend([80, 85, 90])).toBe('insufficient');
  });

  it('compare deux séances exercice par exercice', () => {
    const ex = exercise();
    const idx = index(ex, [
      ['2026-01-01', [{ weightKg: 100, reps: 1 }]],
      ['2026-01-08', [{ weightKg: 110, reps: 1 }]],
    ]);
    const [a, b] = idx.completed;
    const rows = compareWorkouts(idx, a!.id, b!.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.change).toBeCloseTo(0.1, 5);
  });

  it('résume une période et signale les durées manquantes', () => {
    const ex = exercise();
    const idx = index(ex, [
      ['2026-01-01', [{ weightKg: 50, reps: 10 }]],
      ['2026-02-01', [{ weightKg: 50, reps: 10 }]],
    ]);
    const summary = trainingSummary(idx, { from: '2026-01-01', to: '2026-01-31' });
    expect(summary).toMatchObject({ workouts: 1, volume: 500, sets: 1, durationMin: 60, missingDuration: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { cardio, exercise, index, meal, measurement } from '../test/fixtures.ts';
import { changeOver, composition, series, weeklyRate } from './body.ts';
import { cardioSummary, pace, paceTrend } from './cardio.ts';
import { goalProgress, progressRatio, type Goal } from './goals.ts';
import { regularity } from './insights.ts';
import { averages, dailyTotals } from './nutrition.ts';
import { describeCorrelation } from './recovery.ts';

describe('corps', () => {
  const rows = [
    measurement('2026-01-01', { weightKg: 90, bodyFatPct: 25 }),
    measurement('2026-01-08', { weightKg: 89 }),
    measurement('2026-01-15', { waistCm: 95 }),
    measurement('2026-01-22', { weightKg: 88, bodyFatPct: 23 }),
  ];

  it('ne fabrique aucune valeur pour les dates non mesurées', () => {
    expect(series(rows, 'weightKg').map((p) => p.date)).toEqual(['2026-01-01', '2026-01-08', '2026-01-22']);
    expect(series(rows, 'waistCm')).toHaveLength(1);
  });

  it('calcule l’écart depuis la dernière valeur avant la période', () => {
    const change = changeOver(rows, 'weightKg', { from: '2026-01-10', to: '2026-01-31' })!;
    expect(change.current.value).toBe(88);
    expect(change.reference!.date).toBe('2026-01-08');
    expect(change.delta).toBe(-1);
  });

  it('dérive les masses estimées et un rythme hebdomadaire', () => {
    expect(composition(rows[0]!)).toMatchObject({ fatMassKg: 22.5, leanMassKg: 67.5 });
    expect(weeklyRate(series(rows, 'weightKg'))).toBeCloseTo(-0.69, 1);
    expect(weeklyRate(series(rows, 'waistCm'))).toBeNull();
  });
});

describe('cardio', () => {
  it('calcule l’allure et ignore la distance absente', () => {
    expect(pace({ distanceKm: 5, durationSec: 1500 })).toBe(300);
    expect(pace({ distanceKm: null, durationSec: 1500 })).toBeNull();
    const s = cardioSummary([cardio('2026-01-01', { distanceKm: 5, durationSec: 1500 }), cardio('2026-01-02', { durationSec: 3600, type: 'rower' })]);
    expect(s).toMatchObject({ count: 2, distanceKm: 5, durationSec: 5100, avgPace: 300 });
  });

  it('mesure l’évolution de l’allure (négatif = plus rapide)', () => {
    const rows = [330, 320, 300, 290].map((p, i) => cardio(`2026-01-0${i + 1}`, { distanceKm: 5, durationSec: p * 5 }));
    expect(paceTrend(rows)!.change).toBeLessThan(0);
    expect(paceTrend(rows.slice(0, 3))).toBeNull();
  });
});

describe('nutrition', () => {
  it('fait la moyenne sur les seuls jours renseignés', () => {
    const days = dailyTotals(
      [meal('2026-01-01', { calories: 2000, proteinG: 150 }), meal('2026-01-03', { calories: 1800, proteinG: 130 }), meal('2026-01-03', { calories: 200 })],
      [],
      { from: '2026-01-01', to: '2026-01-07' },
    );
    expect(days).toHaveLength(7);
    const avg = averages(days);
    expect(avg.loggedDays).toBe(2);
    expect(avg.calories).toBe(2000);
    expect(avg.proteinG).toBe(140);
    expect(avg.waterMl).toBeNull();
  });
});

describe('objectifs', () => {
  it('calcule la progression dans les deux sens', () => {
    expect(progressRatio(90, 80, 85)).toBe(0.5);
    expect(progressRatio(100, 120, 130)).toBe(1);
    expect(progressRatio(90, 80, 95)).toBe(0);
  });

  it('suit un objectif de poids depuis les pesées, sans valeur avant le départ', () => {
    const goal = { id: 'g', type: 'weight', metric: '', exerciseId: null, startValue: 90, targetValue: 80, startDate: '2026-01-05', targetDate: '2026-03-01', status: 'active' } as unknown as Goal;
    const ex = exercise();
    const sources = {
      measurements: [measurement('2026-01-01', { weightKg: 91 }), measurement('2026-01-20', { weightKg: 87 })],
      training: index(ex, []),
      cardio: [],
      meals: [],
      water: [],
      checkins: [],
    };
    const p = goalProgress(goal, sources, '2026-01-31');
    expect(p.history).toHaveLength(1);
    expect(p.current).toBe(87);
    expect(p.ratio).toBeCloseTo(0.3, 5);
    expect(p.reached).toBe(false);
    expect(p.daysLeft).toBe(29);
  });

  it('suit un objectif de force sur le meilleur résultat atteint', () => {
    const ex = exercise();
    const goal = { id: 'g', type: 'strength', metric: 'weight', exerciseId: ex.id, startValue: 80, targetValue: 100, startDate: '2026-01-01', targetDate: null, status: 'active' } as unknown as Goal;
    const sources = {
      measurements: [],
      training: index(ex, [
        ['2026-01-02', [{ weightKg: 90, reps: 3 }]],
        ['2026-01-09', [{ weightKg: 85, reps: 5 }]],
      ]),
      cardio: [],
      meals: [],
      water: [],
      checkins: [],
    };
    expect(goalProgress(goal, sources).current).toBe(90);
  });
});

describe('régularité et corrélations', () => {
  it('compte les semaines actives et détecte les interruptions', () => {
    const ex = exercise();
    const training = index(ex, [
      ['2026-01-05', [{ weightKg: 50, reps: 5 }]],
      ['2026-01-07', [{ weightKg: 50, reps: 5 }]],
      ['2026-01-28', [{ weightKg: 50, reps: 5 }]],
    ]);
    const reg = regularity({ training, cardio: [cardio('2026-01-08')] }, { from: '2026-01-05', to: '2026-02-01' }, '2026-02-01');
    expect(reg.totalWeeks).toBe(4);
    expect(reg.activeWeeks).toBe(2);
    expect(reg.gaps).toEqual([{ from: '2026-01-09', to: '2026-01-27', days: 19 }]);
    expect(reg.daysSinceLast).toBe(4);
  });

  it('présente les corrélations comme des tendances graduées', () => {
    expect(describeCorrelation(0.1)).toBe('Aucune tendance nette');
    expect(describeCorrelation(0.5)).toBe('Tendance positive modérée');
    expect(describeCorrelation(-0.8)).toBe('Tendance négative marquée');
  });
});

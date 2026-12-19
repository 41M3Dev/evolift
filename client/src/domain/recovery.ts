import type { LocalRow } from '../db/db.ts';
import { addDays } from '../lib/dates.ts';
import { inPeriod, type Period } from '../lib/periods.ts';
import { mean, pearson } from '../lib/stats.ts';
import { workoutMetrics, type TrainingIndex } from './training.ts';

export type RecoveryLog = LocalRow<'recovery_logs'>;

export const RECOVERY_FIELDS = ['sleepQuality', 'energy', 'recovery', 'fatigue', 'soreness'] as const;
export type RecoveryField = (typeof RECOVERY_FIELDS)[number];

export const RECOVERY_META: Record<RecoveryField, { label: string; low: string; high: string; higherIsBetter: boolean }> = {
  sleepQuality: { label: 'Qualité du sommeil', low: 'Mauvaise', high: 'Excellente', higherIsBetter: true },
  energy: { label: "Niveau d'énergie", low: 'À plat', high: 'En pleine forme', higherIsBetter: true },
  recovery: { label: 'Récupération ressentie', low: 'Pas récupéré', high: 'Totalement récupéré', higherIsBetter: true },
  fatigue: { label: 'Fatigue', low: 'Aucune', high: 'Épuisé', higherIsBetter: false },
  soreness: { label: 'Courbatures', low: 'Aucune', high: 'Très fortes', higherIsBetter: false },
};

export const sortLogs = (rows: RecoveryLog[]) =>
  [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1));

export interface RecoverySummary {
  entries: number;
  sleepMin: number | null;
  restingHr: number | null;
  scores: Record<RecoveryField, number | null>;
}

export function recoverySummary(rows: RecoveryLog[], period?: Period): RecoverySummary {
  const selected = period ? rows.filter((r) => inPeriod(r.date, period)) : rows;
  const avg = (pick: (r: RecoveryLog) => number | null) =>
    mean(selected.map(pick).filter((v): v is number => v != null));
  return {
    entries: selected.length,
    sleepMin: avg((r) => r.sleepMin),
    restingHr: avg((r) => r.restingHr),
    scores: Object.fromEntries(RECOVERY_FIELDS.map((f) => [f, avg((r) => r[f])])) as Record<RecoveryField, number | null>,
  };
}

export interface Correlation {
  /** r de Pearson dans [-1, 1]. */
  r: number;
  n: number;
  points: Array<{ x: number; y: number; date: string }>;
}

/** En dessous de ce nombre de jours appariés, aucune tendance n'est indiquée. */
export const MIN_CORRELATION_POINTS = 8;

/**
 * Associe chaque séance terminée à l'entrée de récupération du même matin (l'entrée datée
 * du jour de la séance décrit la nuit précédente) et corrèle une mesure de récupération avec le
 * volume de la séance. Il s'agit d'une tendance observée dans les données de l'utilisateur, pas d'un lien de causalité.
 */
export function recoveryVsVolume(
  logs: RecoveryLog[],
  index: TrainingIndex,
  pick: (log: RecoveryLog) => number | null,
): Correlation | null {
  const byDate = new Map(logs.map((l) => [l.date, l]));
  const points: Correlation['points'] = [];
  for (const workout of index.completed) {
    const log = byDate.get(workout.date);
    if (!log) continue;
    const x = pick(log);
    const volume = workoutMetrics(index, workout.id).volume;
    if (x == null || volume <= 0) continue;
    points.push({ x, y: volume, date: workout.date });
  }
  if (points.length < MIN_CORRELATION_POINTS) return null;
  const r = pearson(points.map((p) => [p.x, p.y]));
  return r == null ? null : { r, n: points.length, points };
}

export function describeCorrelation(r: number): string {
  const strength = Math.abs(r);
  if (strength < 0.2) return 'Aucune tendance nette';
  const direction = r > 0 ? 'positive' : 'négative';
  if (strength < 0.4) return `Tendance ${direction} faible`;
  if (strength < 0.7) return `Tendance ${direction} modérée`;
  return `Tendance ${direction} marquée`;
}

/** Durée de sommeil de la nuit précédant `day`, c'est-à-dire l'entrée datée `day`. */
export function sleepBefore(logs: RecoveryLog[], day: string): number | null {
  return logs.find((l) => l.date === day)?.sleepMin ?? null;
}

export const previousDay = (day: string) => addDays(day, -1);

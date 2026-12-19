import { CARDIO_TYPE_LABELS, type CardioType } from '@korvyxa/shared';
import type { LocalRow } from '../db/db.ts';
import { inPeriod, type Period } from '../lib/periods.ts';
import { mean } from '../lib/stats.ts';

export type CardioActivity = LocalRow<'cardio_activities'>;

export function activityLabel(activity: Pick<CardioActivity, 'type' | 'customLabel'>): string {
  if (activity.type === 'custom' && activity.customLabel) return activity.customLabel;
  return CARDIO_TYPE_LABELS[activity.type];
}

/** Regroupe les activités personnalisées par libellé, les activités intégrées par type. */
export function activityKey(activity: Pick<CardioActivity, 'type' | 'customLabel'>): string {
  return activity.type === 'custom' ? `custom:${activity.customLabel.toLowerCase()}` : activity.type;
}

/** Secondes par kilomètre, ou null sans distance. */
export function pace(activity: Pick<CardioActivity, 'distanceKm' | 'durationSec'>): number | null {
  if (!activity.distanceKm || activity.distanceKm <= 0) return null;
  return activity.durationSec / activity.distanceKm;
}

export function speed(activity: Pick<CardioActivity, 'distanceKm' | 'durationSec'>): number | null {
  if (!activity.distanceKm || activity.durationSec <= 0) return null;
  return activity.distanceKm / (activity.durationSec / 3600);
}

/** Activités où l'allure (min/km) est l'unité naturelle ; les autres se lisent mieux en km/h. */
export const PACE_TYPES: CardioType[] = ['run', 'walk', 'treadmill'];

export const sortActivities = (rows: CardioActivity[]) =>
  [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1));

export interface CardioSummary {
  count: number;
  distanceKm: number;
  durationSec: number;
  elevationM: number;
  calories: number;
  /** Allure sur l'ensemble des activités ayant enregistré une distance. */
  avgPace: number | null;
  avgHr: number | null;
}

export function cardioSummary(rows: CardioActivity[], period?: Period): CardioSummary {
  const selected = period ? rows.filter((r) => inPeriod(r.date, period)) : rows;
  let distanceKm = 0;
  let durationSec = 0;
  let pacedDistance = 0;
  let pacedDuration = 0;
  let elevationM = 0;
  let calories = 0;
  for (const row of selected) {
    durationSec += row.durationSec;
    elevationM += row.elevationM ?? 0;
    calories += row.calories ?? 0;
    if (row.distanceKm && row.distanceKm > 0) {
      distanceKm += row.distanceKm;
      pacedDistance += row.distanceKm;
      pacedDuration += row.durationSec;
    }
  }
  return {
    count: selected.length,
    distanceKm,
    durationSec,
    elevationM,
    calories,
    avgPace: pacedDistance > 0 ? pacedDuration / pacedDistance : null,
    avgHr: mean(selected.map((r) => r.avgHr).filter((v): v is number => v != null)),
  };
}

export interface CardioBests {
  longestDistance: CardioActivity | null;
  longestDuration: CardioActivity | null;
  /** Allure la plus rapide parmi les activités d'au moins `minKm`. */
  bestPace: CardioActivity | null;
}

export function cardioBests(rows: CardioActivity[], minKm = 1): CardioBests {
  let longestDistance: CardioActivity | null = null;
  let longestDuration: CardioActivity | null = null;
  let bestPace: CardioActivity | null = null;
  for (const row of rows) {
    if (row.distanceKm && (!longestDistance || row.distanceKm > (longestDistance.distanceKm ?? 0))) longestDistance = row;
    if (!longestDuration || row.durationSec > longestDuration.durationSec) longestDuration = row;
    const p = pace(row);
    if (p != null && (row.distanceKm ?? 0) >= minKm && (!bestPace || p < pace(bestPace)!)) bestPace = row;
  }
  return { longestDistance, longestDuration, bestPace };
}

/** Variation relative d'allure entre la première et la seconde moitié des activités (négatif = plus rapide). */
export function paceTrend(rows: CardioActivity[]): { change: number; from: number; to: number } | null {
  const paced = sortActivities(rows)
    .map((r) => pace(r))
    .filter((p): p is number => p != null);
  if (paced.length < 4) return null;
  const half = Math.floor(paced.length / 2);
  const from = mean(paced.slice(0, half))!;
  const to = mean(paced.slice(-half))!;
  return { change: (to - from) / from, from, to };
}

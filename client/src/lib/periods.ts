import type { PeriodKey } from '@korvyxa/shared';
import { addDays, addMonths, diffDays, monthStart, today, weekStart } from './dates.ts';

/** Plage inclusive de jours calendaires. */
export interface Period {
  from: string;
  to: string;
}

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  '7d': '7 j',
  '30d': '30 j',
  '3m': '3 mois',
  '6m': '6 mois',
  '1y': '1 an',
  custom: 'Perso',
};

export function resolvePeriod(key: PeriodKey, custom?: Period | null, now = today()): Period {
  switch (key) {
    case '7d':
      return { from: addDays(now, -6), to: now };
    case '30d':
      return { from: addDays(now, -29), to: now };
    case '3m':
      return { from: addDays(addMonths(now, -3), 1), to: now };
    case '6m':
      return { from: addDays(addMonths(now, -6), 1), to: now };
    case '1y':
      return { from: addDays(addMonths(now, -12), 1), to: now };
    case 'custom':
      if (custom && custom.from <= custom.to) return custom;
      return { from: addDays(now, -29), to: now };
  }
}

export function periodLength(period: Period): number {
  return diffDays(period.from, period.to) + 1;
}

/** La période de même durée juste avant `period`. */
export function previousPeriod(period: Period): Period {
  const length = periodLength(period);
  return { from: addDays(period.from, -length), to: addDays(period.from, -1) };
}

export function inPeriod(day: string, period: Period): boolean {
  return day >= period.from && day <= period.to;
}

export type Bucket = 'day' | 'week' | 'month';

/** Granularité qui garde les graphiques en barres lisibles selon la durée de la période. */
export function bucketFor(period: Period): Bucket {
  const length = periodLength(period);
  if (length <= 14) return 'day';
  if (length <= 190) return 'week';
  return 'month';
}

export function bucketStart(day: string, bucket: Bucket): string {
  if (bucket === 'week') return weekStart(day);
  if (bucket === 'month') return monthStart(day);
  return day;
}

/** Jour de début de chaque intervalle chevauchant la période, dans l'ordre (intervalles vides inclus). */
export function bucketsIn(period: Period, bucket: Bucket): string[] {
  const out: string[] = [];
  let cursor = bucketStart(period.from, bucket);
  while (cursor <= period.to) {
    out.push(cursor);
    cursor = bucket === 'day' ? addDays(cursor, 1) : bucket === 'week' ? addDays(cursor, 7) : addMonths(cursor, 1);
  }
  return out;
}

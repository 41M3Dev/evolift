// Utilitaires de composition corporelle. Les pourcentages viennent de la balance ou de la pince de l'utilisateur : les masses
// dérivées sont signalées comme des estimations partout dans l'UI.
import { BODY_FIELDS, type BodyField } from '@korvyxa/shared';
import type { LocalRow } from '../db/db.ts';
import { addDays, diffDays } from '../lib/dates.ts';
import { inPeriod, type Period } from '../lib/periods.ts';
import { linearRegression } from '../lib/stats.ts';

export type Measurement = LocalRow<'body_measurements'>;

export const byDate = <T extends { date: string; createdAt: string }>(a: T, b: T) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1;

export function sortMeasurements(rows: Measurement[]): Measurement[] {
  return [...rows].sort(byDate);
}

/** Valeur d'un champ intégré ou personnalisé. */
export function fieldValue(row: Measurement, field: string): number | null {
  if ((BODY_FIELDS as readonly string[]).includes(field)) return row[field as BodyField] ?? null;
  return row.custom?.[field] ?? null;
}

export interface Point {
  date: string;
  value: number;
}

/** Série chronologique d'un champ, en ignorant les entrées où il n'a pas été mesuré. */
export function series(rows: Measurement[], field: string, period?: Period): Point[] {
  const out: Point[] = [];
  for (const row of sortMeasurements(rows)) {
    if (period && !inPeriod(row.date, period)) continue;
    const value = fieldValue(row, field);
    if (value != null) out.push({ date: row.date, value });
  }
  return out;
}

/** Entrée la plus récente contenant une valeur pour le champ, au plus tard à `onOrBefore` s'il est fourni. */
export function latest(rows: Measurement[], field: string, onOrBefore?: string): Point | null {
  const sorted = sortMeasurements(rows);
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const row = sorted[i]!;
    if (onOrBefore && row.date > onOrBefore) continue;
    const value = fieldValue(row, field);
    if (value != null) return { date: row.date, value };
  }
  return null;
}

export interface Change {
  current: Point;
  /** Point de référence : dernière valeur avant la période, sinon première valeur dans celle-ci. */
  reference: Point | null;
  delta: number | null;
}

/** Dernière valeur de la période et son évolution par rapport au début de la période. */
export function changeOver(rows: Measurement[], field: string, period: Period): Change | null {
  const current = latest(rows, field, period.to);
  if (!current) return null;
  const inside = series(rows, field, period);
  const before = latest(rows, field, addDays(period.from, -1));
  const reference = before ?? (inside.length > 1 ? inside[0]! : null);
  return {
    current,
    reference,
    delta: reference && reference.date !== current.date ? current.value - reference.value : null,
  };
}


export interface Composition {
  date: string;
  weightKg: number;
  fatMassKg: number | null;
  leanMassKg: number | null;
  muscleMassKg: number | null;
}

/** Masses dérivées d'une pesée ayant aussi enregistré des pourcentages (estimations). */
export function composition(row: Measurement): Composition | null {
  if (row.weightKg == null) return null;
  const fatMassKg = row.bodyFatPct != null ? (row.weightKg * row.bodyFatPct) / 100 : null;
  return {
    date: row.date,
    weightKg: row.weightKg,
    fatMassKg,
    leanMassKg: fatMassKg != null ? row.weightKg - fatMassKg : null,
    muscleMassKg: row.musclePct != null ? (row.weightKg * row.musclePct) / 100 : null,
  };
}

export function compositionSeries(rows: Measurement[], period?: Period): Composition[] {
  const out: Composition[] = [];
  for (const row of sortMeasurements(rows)) {
    if (period && !inPeriod(row.date, period)) continue;
    const c = composition(row);
    if (c) out.push(c);
  }
  return out;
}

/** Variation moyenne par semaine sur les points (pente des moindres carrés). Nécessite 3 points sur 7 jours ou plus. */
export function weeklyRate(points: Point[]): number | null {
  if (points.length < 3) return null;
  const first = points[0]!;
  if (diffDays(first.date, points[points.length - 1]!.date) < 7) return null;
  const fit = linearRegression(points.map((p) => [diffDays(first.date, p.date), p.value]));
  return fit ? fit.slope * 7 : null;
}

/** Différence champ par champ entre deux entrées. */
export function compareMeasurements(
  a: Measurement,
  b: Measurement,
  fields: string[],
): Array<{ field: string; a: number | null; b: number | null; delta: number | null }> {
  return fields.map((field) => {
    const va = fieldValue(a, field);
    const vb = fieldValue(b, field);
    return { field, a: va, b: vb, delta: va != null && vb != null ? vb - va : null };
  });
}

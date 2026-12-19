// Analyses transversales : comparaisons de périodes et régularité de l'entraînement.
import { addDays, diffDays, weekStart } from '../lib/dates.ts';
import { bucketsIn, inPeriod, type Period } from '../lib/periods.ts';
import { mean } from '../lib/stats.ts';
import { series as bodySeries, type Measurement } from './body.ts';
import { cardioSummary, type CardioActivity } from './cardio.ts';
import { averages, dailyTotals, type MealEntry, type WaterLog } from './nutrition.ts';
import { recoverySummary, type RecoveryLog } from './recovery.ts';
import { allRecords, trainingSummary, type TrainingIndex } from './training.ts';

export interface AllData {
  training: TrainingIndex;
  cardio: CardioActivity[];
  measurements: Measurement[];
  meals: MealEntry[];
  water: WaterLog[];
  recovery: RecoveryLog[];
}

export interface ComparisonRow {
  key: string;
  group: string;
  label: string;
  unit: string;
  digits: number;
  a: number | null;
  b: number | null;
  /** b − a, null si l'un des deux côtés n'a pas de données. */
  delta: number | null;
  /** Indique si une hausse est souhaitable, quand c'est sans ambiguïté. */
  higherIsBetter?: boolean;
  format?: 'pace' | 'duration';
}

function periodMetrics(data: AllData, period: Period) {
  const training = trainingSummary(data.training, period);
  const cardio = cardioSummary(data.cardio, period);
  const nutrition = averages(dailyTotals(data.meals, data.water, period));
  const recovery = recoverySummary(data.recovery, period);
  const avgOf = (field: string) => mean(bodySeries(data.measurements, field, period).map((p) => p.value));
  return {
    workouts: training.workouts,
    volume: training.workouts ? training.volume : null,
    trainingMin: training.workouts ? training.durationMin : null,
    records: allRecords(data.training, period).length,
    cardioCount: cardio.count,
    cardioKm: cardio.count ? cardio.distanceKm : null,
    cardioSec: cardio.count ? cardio.durationSec : null,
    pace: cardio.avgPace,
    weight: avgOf('weightKg'),
    bodyFat: avgOf('bodyFatPct'),
    waist: avgOf('waistCm'),
    calories: nutrition.calories,
    protein: nutrition.proteinG,
    sleepMin: recovery.sleepMin,
    energy: recovery.scores.energy,
    restingHr: recovery.restingHr,
  };
}

/** Compare deux périodes métrique par métrique. Une métrique sans données d'un côté a un écart null. */
export function comparePeriods(data: AllData, a: Period, b: Period): ComparisonRow[] {
  const ma = periodMetrics(data, a);
  const mb = periodMetrics(data, b);
  const row = (
    key: keyof typeof ma,
    group: string,
    label: string,
    unit: string,
    digits: number,
    extra: Partial<ComparisonRow> = {},
  ): ComparisonRow => {
    const va = ma[key];
    const vb = mb[key];
    return { key, group, label, unit, digits, a: va, b: vb, delta: va != null && vb != null ? vb - va : null, ...extra };
  };
  return [
    row('workouts', 'Musculation', 'Séances', '', 0, { higherIsBetter: true }),
    row('volume', 'Musculation', 'Volume soulevé', 'kg', 0, { higherIsBetter: true }),
    row('trainingMin', 'Musculation', "Temps d'entraînement", 'min', 0),
    row('records', 'Musculation', 'Records battus', '', 0, { higherIsBetter: true }),
    row('cardioCount', 'Cardio', 'Activités', '', 0, { higherIsBetter: true }),
    row('cardioKm', 'Cardio', 'Distance', 'km', 1, { higherIsBetter: true }),
    row('cardioSec', 'Cardio', 'Durée', '', 0, { format: 'duration', higherIsBetter: true }),
    row('pace', 'Cardio', 'Allure moyenne', '', 0, { format: 'pace', higherIsBetter: false }),
    row('weight', 'Corps', 'Poids moyen', 'kg', 1),
    row('bodyFat', 'Corps', 'Masse grasse moyenne (est.)', '%', 1),
    row('waist', 'Corps', 'Tour de taille moyen', 'cm', 1),
    row('calories', 'Nutrition', 'Calories / jour', 'kcal', 0),
    row('protein', 'Nutrition', 'Protéines / jour', 'g', 0),
    row('sleepMin', 'Récupération', 'Sommeil moyen', '', 0, { format: 'duration', higherIsBetter: true }),
    row('energy', 'Récupération', 'Énergie moyenne', '/5', 1, { higherIsBetter: true }),
    row('restingHr', 'Récupération', 'FC au repos moyenne', 'bpm', 0),
  ];
}

export interface Regularity {
  weeks: Array<{ start: string; sessions: number }>;
  /** Semaines avec au moins une séance / semaines de la période. */
  activeWeeks: number;
  totalWeeks: number;
  averagePerWeek: number | null;
  /** Périodes d'au moins `gapDays` jours sans aucune séance, les plus récentes en premier. */
  gaps: Array<{ from: string; to: string; days: number }>;
  /** Jours depuis la dernière séance, null s'il n'y en a aucune. */
  daysSinceLast: number | null;
}

/** Moins de jours que ceci entre deux séances est considéré comme un repos normal. */
export const GAP_THRESHOLD_DAYS = 8;

/**
 * Fréquence d'entraînement hebdomadaire et interruptions. Une « séance » est une séance de muscu terminée ou une
 * activité cardio. Les semaines sont des semaines ISO (du lundi au dimanche), limitées à la période.
 */
export function regularity(data: Pick<AllData, 'training' | 'cardio'>, period: Period, now: string): Regularity {
  const days = [...data.training.completed.map((w) => w.date), ...data.cardio.map((c) => c.date)].sort();
  const inside = days.filter((d) => inPeriod(d, period));

  const weeks = bucketsIn(period, 'week').map((start) => ({ start, sessions: 0 }));
  const weekIndex = new Map(weeks.map((w, i) => [w.start, i]));
  for (const day of inside) {
    const i = weekIndex.get(weekStart(day));
    if (i !== undefined) weeks[i]!.sessions += 1;
  }

  const gaps: Regularity['gaps'] = [];
  const unique = [...new Set(inside)];
  for (let i = 1; i < unique.length; i += 1) {
    const rest = diffDays(unique[i - 1]!, unique[i]!) - 1;
    if (rest >= GAP_THRESHOLD_DAYS) gaps.push({ from: addDays(unique[i - 1]!, 1), to: addDays(unique[i]!, -1), days: rest });
  }
  const lastOverall = days.filter((d) => d <= now).pop() ?? null;
  const daysSinceLast = lastOverall ? diffDays(lastOverall, now) : null;
  // Une interruption en cours compte aussi, tant qu'elle tombe dans la période analysée.
  if (lastOverall && daysSinceLast !== null && daysSinceLast > GAP_THRESHOLD_DAYS && period.to >= now && lastOverall >= period.from) {
    gaps.push({ from: addDays(lastOverall, 1), to: now, days: daysSinceLast });
  }

  return {
    weeks,
    activeWeeks: weeks.filter((w) => w.sessions > 0).length,
    totalWeeks: weeks.length,
    averagePerWeek: weeks.length ? inside.length / weeks.length : null,
    gaps: gaps.sort((a, b) => (a.from < b.from ? 1 : -1)),
    daysSinceLast,
  };
}

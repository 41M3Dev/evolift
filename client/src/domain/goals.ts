// Suivi des objectifs. Autant que possible, la valeur actuelle est dérivée des données saisies, pour que la progression
// ne dépende jamais du fait que l'utilisateur pense à mettre à jour l'objectif à la main.
import { BODY_FIELD_META, CARDIO_TYPE_LABELS, type BodyField, type CardioType, type GoalType } from '@korvyxa/shared';
import type { LocalRow } from '../db/db.ts';
import { addDays, diffDays, today } from '../lib/dates.ts';
import { clamp } from '../lib/stats.ts';
import { series as bodySeries, type Measurement, type Point } from './body.ts';
import { sortActivities, type CardioActivity } from './cardio.ts';
import { MACRO_META, averages, dailyTotals, type MealEntry, type WaterLog } from './nutrition.ts';
import { entryMetrics, type TrainingIndex } from './training.ts';

export type Goal = LocalRow<'goals'>;
export type GoalCheckin = LocalRow<'goal_checkins'>;

export interface GoalSources {
  measurements: Measurement[];
  training: TrainingIndex;
  cardio: CardioActivity[];
  meals: MealEntry[];
  water: WaterLog[];
  checkins: GoalCheckin[];
}

export interface GoalMetricOption {
  value: string;
  label: string;
  unit: string;
}

const cardioOptions = (unit: string): GoalMetricOption[] => [
  { value: 'all', label: 'Toutes activités', unit },
  ...(Object.keys(CARDIO_TYPE_LABELS) as CardioType[])
    .filter((t) => t !== 'custom')
    .map((t) => ({ value: t, label: CARDIO_TYPE_LABELS[t], unit })),
];

/** Sous-métriques proposées pour chaque type d'objectif (vide = aucun choix à faire). */
export function metricOptions(type: GoalType, customMeasurements: Array<{ key: string; label: string; unit: string }> = []): GoalMetricOption[] {
  switch (type) {
    case 'body_composition':
      return [
        ...(Object.keys(BODY_FIELD_META) as BodyField[])
          .filter((f) => f !== 'weightKg')
          .map((f) => ({ value: f, label: BODY_FIELD_META[f].label, unit: BODY_FIELD_META[f].unit })),
        ...customMeasurements.map((m) => ({ value: m.key, label: m.label, unit: m.unit })),
      ];
    case 'strength':
      return [
        { value: 'weight', label: 'Charge maximale soulevée', unit: 'kg' },
        { value: 'e1rm', label: '1RM estimé', unit: 'kg' },
      ];
    case 'distance':
      return cardioOptions('km');
    case 'endurance':
      return cardioOptions('min');
    case 'frequency':
      return [
        { value: 'workouts', label: 'Séances de musculation', unit: 'séances/sem.' },
        { value: 'cardio', label: 'Séances de cardio', unit: 'séances/sem.' },
        { value: 'all', label: 'Toutes les séances', unit: 'séances/sem.' },
      ];
    case 'nutrition':
      return (['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'waterMl'] as const).map((m) => ({
        value: m,
        label: MACRO_META[m].label,
        unit: `${MACRO_META[m].unit}/j`,
      }));
    default:
      return [];
  }
}

export function defaultUnit(type: GoalType): string {
  if (type === 'weight') return 'kg';
  if (type === 'reps') return 'reps';
  return '';
}

/** Vrai quand la valeur est calculée à partir des données saisies plutôt que de relevés manuels. */
export function isAutoTracked(goal: Pick<Goal, 'type'>): boolean {
  return goal.type !== 'custom';
}

const matchesCardio = (activity: CardioActivity, metric: string) => metric === 'all' || metric === '' || activity.type === metric;

/** Valeur de la métrique de l'objectif dans le temps, à partir de sa date de début. */
export function goalHistory(goal: Goal, sources: GoalSources, now = today()): Point[] {
  const from = goal.startDate;
  switch (goal.type) {
    case 'weight':
      return bodySeries(sources.measurements, 'weightKg').filter((p) => p.date >= from);
    case 'body_composition':
      return goal.metric ? bodySeries(sources.measurements, goal.metric).filter((p) => p.date >= from) : [];
    case 'strength':
    case 'reps': {
      if (!goal.exerciseId) return [];
      const out: Point[] = [];
      let best = -Infinity;
      for (const entry of sources.training.byExercise.get(goal.exerciseId) ?? []) {
        if (entry.workout.date < from) continue;
        const m = entryMetrics(entry);
        const value = goal.type === 'reps' ? m.bestReps : goal.metric === 'e1rm' ? m.bestE1rm : m.topWeight;
        if (value == null) continue;
        // Un objectif de force suit le meilleur résultat obtenu jusqu'ici, pas la dernière séance.
        best = Math.max(best, value);
        out.push({ date: entry.workout.date, value: best });
      }
      return out;
    }
    case 'distance':
    case 'endurance': {
      const out: Point[] = [];
      let best = -Infinity;
      for (const activity of sortActivities(sources.cardio)) {
        if (activity.date < from || !matchesCardio(activity, goal.metric)) continue;
        const value = goal.type === 'distance' ? activity.distanceKm : activity.durationSec / 60;
        if (value == null) continue;
        best = Math.max(best, value);
        out.push({ date: activity.date, value: Math.round(best * 100) / 100 });
      }
      return out;
    }
    case 'frequency': {
      // Séances par semaine, moyennées sur chaque fenêtre glissante de 4 semaines, échantillonnées chaque semaine.
      const days: string[] = [];
      if (goal.metric !== 'cardio') for (const w of sources.training.completed) days.push(w.date);
      if (goal.metric !== 'workouts') for (const a of sources.cardio) days.push(a.date);
      const out: Point[] = [];
      for (let end = addDays(from, 27); end <= now; end = addDays(end, 7)) {
        const start = addDays(end, -27);
        out.push({ date: end, value: days.filter((d) => d >= start && d <= end).length / 4 });
      }
      const lastStart = addDays(now, -27);
      const current = days.filter((d) => d >= lastStart && d <= now).length / 4;
      if (out.length === 0 || out[out.length - 1]!.date !== now) out.push({ date: now, value: current });
      return out;
    }
    case 'nutrition': {
      // Moyenne sur les jours saisis de chaque fenêtre glissante de 7 jours.
      const out: Point[] = [];
      const key = goal.metric as keyof ReturnType<typeof averages>;
      for (let end = addDays(from, 6); end <= now; end = addDays(end, 7)) {
        const value = averages(dailyTotals(sources.meals, sources.water, { from: addDays(end, -6), to: end }))[key];
        if (typeof value === 'number') out.push({ date: end, value: Math.round(value) });
      }
      const value = averages(dailyTotals(sources.meals, sources.water, { from: addDays(now, -6), to: now }))[key];
      if (typeof value === 'number' && out[out.length - 1]?.date !== now) out.push({ date: now, value: Math.round(value) });
      return out;
    }
    case 'custom':
      return sources.checkins
        .filter((c) => c.goalId === goal.id)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1))
        .map((c) => ({ date: c.date, value: c.value }));
  }
}

export interface GoalProgress {
  /** Dernière valeur connue ; null si rien n'a été saisi depuis le début de l'objectif. */
  current: number | null;
  /** Part (0–1) du chemin parcouru entre la valeur de départ et la cible. */
  ratio: number;
  reached: boolean;
  history: Point[];
  /** Jours restants avant la date cible (négatif en cas de retard), null sans date cible. */
  daysLeft: number | null;
  /** Part du temps imparti déjà écoulée, null sans date cible. */
  timeRatio: number | null;
}

export function progressRatio(start: number, target: number, current: number): number {
  if (target === start) return current === target ? 1 : 0;
  return clamp((current - start) / (target - start), 0, 1);
}

export function goalProgress(goal: Goal, sources: GoalSources, now = today()): GoalProgress {
  const history = goalHistory(goal, sources, now);
  const current = history.length ? history[history.length - 1]!.value : null;
  const ratio = current == null ? 0 : progressRatio(goal.startValue, goal.targetValue, current);
  const increasing = goal.targetValue >= goal.startValue;
  const reached = current != null && (increasing ? current >= goal.targetValue : current <= goal.targetValue);
  let daysLeft: number | null = null;
  let timeRatio: number | null = null;
  if (goal.targetDate) {
    daysLeft = diffDays(now, goal.targetDate);
    const total = diffDays(goal.startDate, goal.targetDate);
    timeRatio = total > 0 ? clamp(diffDays(goal.startDate, now) / total, 0, 1) : 1;
  }
  return { current, ratio, reached, history, daysLeft, timeRatio };
}

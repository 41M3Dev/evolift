import type { TableData } from '@korvyxa/shared';
import type { LocalRow } from '../db/db.ts';
import { eachDay } from '../lib/dates.ts';
import { type Period } from '../lib/periods.ts';

export type MealEntry = LocalRow<'meal_entries'>;
export type WaterLog = LocalRow<'water_logs'>;
export type Food = LocalRow<'foods'>;
export type NutritionTargets = TableData<'settings'>['nutritionTargets'];

export const MACROS = ['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG'] as const;
export type Macro = (typeof MACROS)[number];

export const MACRO_META: Record<Macro | 'waterMl', { label: string; unit: string; digits: number }> = {
  calories: { label: 'Calories', unit: 'kcal', digits: 0 },
  proteinG: { label: 'Protéines', unit: 'g', digits: 0 },
  carbsG: { label: 'Glucides', unit: 'g', digits: 0 },
  fatG: { label: 'Lipides', unit: 'g', digits: 0 },
  fiberG: { label: 'Fibres', unit: 'g', digits: 0 },
  waterMl: { label: 'Eau', unit: 'ml', digits: 0 },
};

export interface DayTotals {
  date: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  waterMl: number;
  /** Faux quand absolument rien n'a été saisi ce jour-là. */
  logged: boolean;
  /** Vrai quand au moins un repas a été saisi (l'eau seule ne compte pas comme une saisie alimentaire). */
  hasMeals: boolean;
}

export function emptyDay(date: string): DayTotals {
  return { date, calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, waterMl: 0, logged: false, hasMeals: false };
}

/** Totaux pour chaque jour de la période, y compris les jours sans saisie. */
export function dailyTotals(meals: MealEntry[], water: WaterLog[], period: Period): DayTotals[] {
  const days = new Map(eachDay(period.from, period.to).map((d) => [d, emptyDay(d)]));
  for (const meal of meals) {
    const day = days.get(meal.date);
    if (!day) continue;
    day.calories += meal.calories;
    day.proteinG += meal.proteinG;
    day.carbsG += meal.carbsG;
    day.fatG += meal.fatG;
    day.fiberG += meal.fiberG;
    day.logged = true;
    day.hasMeals = true;
  }
  for (const log of water) {
    const day = days.get(log.date);
    if (!day) continue;
    day.waterMl += log.amountMl;
    day.logged = true;
  }
  return [...days.values()];
}

export interface NutritionAverages {
  /** Jours avec au moins un repas : les moyennes sont calculées uniquement sur ceux-ci. */
  loggedDays: number;
  totalDays: number;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  /** Moyenne sur les jours où de l'eau a été saisie. */
  waterMl: number | null;
}

/**
 * Moyennes quotidiennes sur les jours réellement saisis. Les jours sans saisie sont exclus plutôt
 * que comptés comme zéro, ce qui sous-estimerait les apports.
 */
export function averages(days: DayTotals[]): NutritionAverages {
  const withMeals = days.filter((d) => d.hasMeals);
  const withWater = days.filter((d) => d.waterMl > 0);
  const avg = (key: Macro) =>
    withMeals.length ? withMeals.reduce((total, d) => total + d[key], 0) / withMeals.length : null;
  return {
    loggedDays: withMeals.length,
    totalDays: days.length,
    calories: avg('calories'),
    proteinG: avg('proteinG'),
    carbsG: avg('carbsG'),
    fatG: avg('fatG'),
    fiberG: avg('fiberG'),
    waterMl: withWater.length ? withWater.reduce((t, d) => t + d.waterMl, 0) / withWater.length : null,
  };
}

/** Part de la cible atteinte (1 = pile sur la cible), null sans cible. */
export function targetRatio(value: number | null, target: number | null): number | null {
  if (value == null || target == null || target <= 0) return null;
  return value / target;
}

/** Multiplie les valeurs par portion d'un aliment par un nombre de portions. */
export function scaleFood(food: Pick<Food, Macro>, quantity: number): Record<Macro, number> {
  const round = (v: number) => Math.round(v * quantity * 10) / 10;
  return {
    calories: round(food.calories),
    proteinG: round(food.proteinG),
    carbsG: round(food.carbsG),
    fatG: round(food.fatG),
    fiberG: round(food.fiberG),
  };
}

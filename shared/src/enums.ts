// Énumérations partagées par l'API (validation + contraintes CHECK) et l'UI (libellés).

export const MUSCLE_GROUPS = [
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'full_body',
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  chest: 'Pectoraux',
  back: 'Dos',
  shoulders: 'Épaules',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Avant-bras & poigne',
  abs: 'Abdos & gainage',
  quads: 'Quadriceps',
  hamstrings: 'Ischio-jambiers',
  glutes: 'Fessiers',
  calves: 'Mollets',
  full_body: 'Corps entier',
};

/** Valeurs qu'enregistre une série de cet exercice. */
export const TRACKING_MODES = [
  'weight_reps',
  'reps',
  'duration',
  'weight_duration',
  'weight_distance',
] as const;
export type TrackingMode = (typeof TRACKING_MODES)[number];

export const TRACKING_MODE_LABELS: Record<TrackingMode, string> = {
  weight_reps: 'Charge × répétitions',
  reps: 'Répétitions (poids du corps)',
  duration: 'Durée',
  weight_duration: 'Charge × durée',
  weight_distance: 'Charge × distance',
};

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'bodyweight',
  'kettlebell',
  'band',
  'other',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const EQUIPMENT_LABELS: Record<Equipment, string> = {
  barbell: 'Barre',
  dumbbell: 'Haltères',
  machine: 'Machine',
  cable: 'Poulie',
  bodyweight: 'Poids du corps',
  kettlebell: 'Kettlebell',
  band: 'Élastique',
  other: 'Autre',
};

export const WORKOUT_CATEGORIES = [
  'upper',
  'lower',
  'mixed',
  'strength',
  'conditioning',
  'muscular_endurance',
  'custom',
] as const;
export type WorkoutCategory = (typeof WORKOUT_CATEGORIES)[number];

export const WORKOUT_CATEGORY_LABELS: Record<WorkoutCategory, string> = {
  upper: 'Haut du corps',
  lower: 'Bas du corps',
  mixed: 'Séance mixte',
  strength: 'Musculation',
  conditioning: 'Renforcement musculaire',
  muscular_endurance: 'Endurance musculaire',
  custom: 'Séance personnalisée',
};

export const WORKOUT_STATUSES = ['in_progress', 'completed'] as const;
export type WorkoutStatus = (typeof WORKOUT_STATUSES)[number];

export const CARDIO_TYPES = [
  'run',
  'walk',
  'bike',
  'treadmill',
  'rower',
  'elliptical',
  'custom',
] as const;
export type CardioType = (typeof CARDIO_TYPES)[number];

export const CARDIO_TYPE_LABELS: Record<CardioType, string> = {
  run: 'Course à pied',
  walk: 'Marche',
  bike: 'Vélo',
  treadmill: 'Tapis de course',
  rower: 'Rameur',
  elliptical: 'Vélo elliptique',
  custom: 'Activité personnalisée',
};

export const EVENT_KINDS = [
  'hyrox',
  'run',
  'half_marathon',
  'marathon',
  'trail',
  'cycling',
  'other',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  hyrox: 'HYROX',
  run: 'Course',
  half_marathon: 'Semi-marathon',
  marathon: 'Marathon',
  trail: 'Trail',
  cycling: 'Cyclisme',
  other: 'Autre événement',
};

export const EVENT_STATUSES = ['upcoming', 'done', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  upcoming: 'À venir',
  done: 'Terminé',
  cancelled: 'Annulé',
};

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner',
  dinner: 'Dîner',
  snack: 'Collation',
};

export const PHOTO_POSES = ['front', 'side', 'back', 'other'] as const;
export type PhotoPose = (typeof PHOTO_POSES)[number];

export const PHOTO_POSE_LABELS: Record<PhotoPose, string> = {
  front: 'Face',
  side: 'Profil',
  back: 'Dos',
  other: 'Autre',
};

export const GOAL_TYPES = [
  'weight',
  'body_composition',
  'strength',
  'reps',
  'distance',
  'endurance',
  'frequency',
  'nutrition',
  'custom',
] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

export const GOAL_TYPE_LABELS: Record<GoalType, string> = {
  weight: 'Poids',
  body_composition: 'Composition corporelle',
  strength: 'Force',
  reps: 'Répétitions',
  distance: 'Distance',
  endurance: 'Endurance',
  frequency: "Fréquence d'entraînement",
  nutrition: 'Nutrition',
  custom: 'Objectif libre',
};

export const GOAL_STATUSES = ['active', 'achieved', 'abandoned'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  active: 'En cours',
  achieved: 'Atteint',
  abandoned: 'Abandonné',
};

/** Mesures corporelles intégrées (en plus de celles personnalisées par l'utilisateur). */
export const BODY_FIELDS = [
  'weightKg',
  'bodyFatPct',
  'musclePct',
  'waterPct',
  'waistCm',
  'chestCm',
  'armCm',
  'thighCm',
  'hipsCm',
] as const;
export type BodyField = (typeof BODY_FIELDS)[number];

export const BODY_FIELD_META: Record<BodyField, { label: string; unit: string; estimated?: boolean }> = {
  weightKg: { label: 'Poids', unit: 'kg' },
  bodyFatPct: { label: 'Masse grasse', unit: '%', estimated: true },
  musclePct: { label: 'Masse musculaire', unit: '%', estimated: true },
  waterPct: { label: 'Masse hydrique', unit: '%', estimated: true },
  waistCm: { label: 'Tour de taille', unit: 'cm' },
  chestCm: { label: 'Tour de poitrine', unit: 'cm' },
  armCm: { label: 'Tour de bras', unit: 'cm' },
  thighCm: { label: 'Tour de cuisse', unit: 'cm' },
  hipsCm: { label: 'Tour de hanches', unit: 'cm' },
};

export const DASHBOARD_WIDGETS = [
  'weight',
  'bodyComposition',
  'training',
  'records',
  'cardio',
  'goals',
  'nutrition',
  'recovery',
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

export const DASHBOARD_WIDGET_LABELS: Record<DashboardWidget, string> = {
  weight: 'Poids',
  bodyComposition: 'Composition corporelle',
  training: 'Entraînements et volume',
  records: 'Records personnels',
  cardio: 'Progression cardio',
  goals: 'Objectifs en cours',
  nutrition: 'Nutrition',
  recovery: 'Sommeil et récupération',
};

export const PERIOD_KEYS = ['7d', '30d', '3m', '6m', '1y', 'custom'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

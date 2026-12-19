// Bibliothèque d'exercices de départ copiée dans chaque nouveau compte. Ce sont des données de référence (noms et
// groupes musculaires), entièrement modifiables ensuite par l'utilisateur — jamais des données de performance.
import type { Equipment, MuscleGroup, TrackingMode } from './enums.ts';

export interface DefaultExercise {
  name: string;
  muscleGroup: MuscleGroup;
  equipment: Equipment;
  trackingMode: TrackingMode;
}

const e = (
  name: string,
  muscleGroup: MuscleGroup,
  equipment: Equipment,
  trackingMode: TrackingMode = 'weight_reps',
): DefaultExercise => ({ name, muscleGroup, equipment, trackingMode });

export const DEFAULT_EXERCISES: DefaultExercise[] = [
  // Pectoraux
  e('Développé couché', 'chest', 'barbell'),
  e('Développé couché haltères', 'chest', 'dumbbell'),
  e('Développé incliné', 'chest', 'barbell'),
  e('Développé incliné haltères', 'chest', 'dumbbell'),
  e('Écarté à la poulie', 'chest', 'cable'),
  e('Pec deck', 'chest', 'machine'),
  e('Pompes', 'chest', 'bodyweight', 'reps'),
  e('Dips', 'chest', 'bodyweight', 'reps'),
  // Dos
  e('Tractions', 'back', 'bodyweight', 'reps'),
  e('Tirage vertical', 'back', 'cable'),
  e('Rowing barre', 'back', 'barbell'),
  e('Rowing haltère', 'back', 'dumbbell'),
  e('Tirage horizontal', 'back', 'cable'),
  e('Soulevé de terre', 'back', 'barbell'),
  e('Face pull', 'back', 'cable'),
  e('Extension lombaires', 'back', 'bodyweight', 'reps'),
  // Épaules
  e('Développé militaire', 'shoulders', 'barbell'),
  e('Développé épaules haltères', 'shoulders', 'dumbbell'),
  e('Élévations latérales', 'shoulders', 'dumbbell'),
  e('Élévations frontales', 'shoulders', 'dumbbell'),
  e('Oiseau haltères', 'shoulders', 'dumbbell'),
  // Biceps
  e('Curl barre', 'biceps', 'barbell'),
  e('Curl haltères', 'biceps', 'dumbbell'),
  e('Curl marteau', 'biceps', 'dumbbell'),
  e('Curl à la poulie', 'biceps', 'cable'),
  // Triceps
  e('Extension triceps à la poulie', 'triceps', 'cable'),
  e('Barre au front', 'triceps', 'barbell'),
  e('Extension triceps haltère', 'triceps', 'dumbbell'),
  e('Développé couché prise serrée', 'triceps', 'barbell'),
  // Avant-bras & poigne
  e('Suspension à la barre', 'forearms', 'bodyweight', 'duration'),
  e('Marche du fermier', 'forearms', 'dumbbell', 'weight_distance'),
  e('Curl poignets', 'forearms', 'barbell'),
  e('Extension poignets', 'forearms', 'dumbbell'),
  e('Curl inversé', 'forearms', 'barbell'),
  e('Pince à disques', 'forearms', 'other', 'weight_duration'),
  e('Serrage pince de force', 'forearms', 'other', 'reps'),
  // Abdos & gainage
  e('Gainage planche', 'abs', 'bodyweight', 'duration'),
  e('Gainage latéral', 'abs', 'bodyweight', 'duration'),
  e('Crunch', 'abs', 'bodyweight', 'reps'),
  e('Relevé de jambes suspendu', 'abs', 'bodyweight', 'reps'),
  e('Roulette abdominale', 'abs', 'other', 'reps'),
  e('Crunch à la poulie', 'abs', 'cable'),
  // Quadriceps
  e('Squat', 'quads', 'barbell'),
  e('Squat avant', 'quads', 'barbell'),
  e('Presse à cuisses', 'quads', 'machine'),
  e('Leg extension', 'quads', 'machine'),
  e('Fentes haltères', 'quads', 'dumbbell'),
  e('Fentes bulgares', 'quads', 'dumbbell'),
  e('Squat gobelet', 'quads', 'kettlebell'),
  // Ischio-jambiers
  e('Soulevé de terre roumain', 'hamstrings', 'barbell'),
  e('Leg curl allongé', 'hamstrings', 'machine'),
  e('Leg curl assis', 'hamstrings', 'machine'),
  // Fessiers
  e('Hip thrust', 'glutes', 'barbell'),
  e('Abduction hanches machine', 'glutes', 'machine'),
  e('Kickback à la poulie', 'glutes', 'cable'),
  // Mollets
  e('Extension mollets debout', 'calves', 'machine'),
  e('Extension mollets assis', 'calves', 'machine'),
  // Corps entier / conditionnement
  e('Burpees', 'full_body', 'bodyweight', 'reps'),
  e('Kettlebell swing', 'full_body', 'kettlebell'),
  e('Wall balls', 'full_body', 'other'),
  e('Poussée de traîneau', 'full_body', 'other', 'weight_distance'),
  e('Tirage de traîneau', 'full_body', 'other', 'weight_distance'),
  e('Fentes marchées avec sac', 'full_body', 'other', 'weight_distance'),
  e('Thruster', 'full_body', 'barbell'),
  e('Épaulé-jeté', 'full_body', 'barbell'),
];

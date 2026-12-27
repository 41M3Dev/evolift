// Import du catalogue d'exercices depuis free-exercise-db (domaine public) :
// https://github.com/yuhonas/free-exercise-db
import { readFile } from 'node:fs/promises';
import type { Equipment, MuscleGroup, TrackingMode } from '@korvyxa/shared';
import CatalogModel from '../models/CatalogModel.ts';

export interface SourceExercise {
    id: string;
    name: string;
    force: string | null;
    level: string;
    equipment: string | null;
    primaryMuscles: string[];
    secondaryMuscles: string[];
    instructions: string[];
    category: string;
}

const SOURCE_FILE = new URL('../data/exercises.json', import.meta.url);
/** Même contenu traduit, relié par l'id. Seuls les noms sont importés. */
const FRENCH_FILE = new URL('../data/exercises.fr.json', import.meta.url);

const readJson = async <T>(file: URL): Promise<T> => JSON.parse(await readFile(file, 'utf8'));

/** Muscles à renommer ; les autres portent déjà le nom d'un groupe de shared. */
const MUSCLE_GROUP_MAP: Record<string, MuscleGroup> = {
    abdominals: 'abs',
    quadriceps: 'quads',
    lats: 'back',
    'middle back': 'back',
    'lower back': 'back',
    traps: 'back',
    abductors: 'glutes',
    adductors: 'quads',
    neck: 'full_body',
};

/** Tout équipement absent de cette liste devient « other ». */
const EQUIPMENT_MAP: Record<string, Equipment> = {
    barbell: 'barbell',
    'e-z curl bar': 'barbell',
    dumbbell: 'dumbbell',
    cable: 'cable',
    machine: 'machine',
    'body only': 'bodyweight',
    kettlebells: 'kettlebell',
    bands: 'band',
};

const toTrackingMode = ({ category, force, equipment }: SourceExercise): TrackingMode => {
    if (category === 'stretching' || category === 'cardio' || force === 'static') return 'duration';
    if (equipment === 'body only') return 'reps';
    return 'weight_reps';
};

export const toCatalogRow = (exercise: SourceExercise, nameFr: string | null = null) => {
    const muscle = exercise.primaryMuscles[0];

    return {
        id: exercise.id,
        nameEn: exercise.name,
        nameFr,
        // Un muscle inconnu est refusé par la contrainte CHECK de la table.
        muscleGroup: MUSCLE_GROUP_MAP[muscle] ?? muscle,
        // jsonb : à sérialiser, sinon node-postgres enverrait des tableaux PostgreSQL.
        primaryMuscles: JSON.stringify(exercise.primaryMuscles),
        secondaryMuscles: JSON.stringify(exercise.secondaryMuscles),
        equipment: EQUIPMENT_MAP[exercise.equipment ?? ''] ?? 'other',
        trackingMode: toTrackingMode(exercise),
        category: exercise.category,
        level: exercise.level,
        instructions: JSON.stringify(exercise.instructions),
    };
};

/** Rejouable : met à jour les exercices déjà présents, sans écraser un nom français déjà renseigné. */
export const importCatalog = async () => {
    const [exercises, french] = await Promise.all([
        readJson<SourceExercise[]>(SOURCE_FILE),
        readJson<Array<Pick<SourceExercise, 'id' | 'name'>>>(FRENCH_FILE),
    ]);
    const frenchNames = new Map(french.map(({ id, name }) => [id, name]));

    await CatalogModel.upsertAll(exercises.map((e) => toCatalogRow(e, frenchNames.get(e.id))));

    return exercises.length;
};

import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  EQUIPMENT,
  EQUIPMENT_LABELS,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  TRACKING_MODES,
  TRACKING_MODE_LABELS,
  type MuscleGroup,
} from '@korvyxa/shared';
import { EntityForm, type FieldDef, type Values } from '../../components/EntityForm.tsx';
import { Chips, Empty, Sheet } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows } from '../../db/hooks.ts';
import { saveRow } from '../../db/repo.ts';

export const EXERCISE_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
  {
    name: 'muscleGroup',
    label: 'Groupe musculaire',
    type: 'select',
    required: true,
    options: MUSCLE_GROUPS.map((value) => ({ value, label: MUSCLE_GROUP_LABELS[value] })),
  },
  {
    name: 'equipment',
    label: 'Matériel',
    type: 'select',
    required: true,
    options: EQUIPMENT.map((value) => ({ value, label: EQUIPMENT_LABELS[value] })),
  },
  {
    name: 'trackingMode',
    label: 'Type de suivi',
    type: 'select',
    required: true,
    full: true,
    hint: 'Détermine les valeurs saisies pour chaque série.',
    options: TRACKING_MODES.map((value) => ({ value, label: TRACKING_MODE_LABELS[value] })),
  },
  { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Réglages machine, consignes techniques…' },
];

export const GROUP_FILTERS = [
  { value: 'all', label: 'Tous' },
  ...MUSCLE_GROUPS.map((value) => ({ value, label: MUSCLE_GROUP_LABELS[value] })),
];

const normalise = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Filtre insensible aux accents et à la casse sur le nom et, éventuellement, le groupe musculaire. */
export function filterExercises(
  exercises: LocalRow<'exercises'>[],
  query: string,
  group: string,
  includeArchived = false,
): LocalRow<'exercises'>[] {
  const q = normalise(query.trim());
  return exercises
    .filter((e) => (includeArchived || !e.archived) && (group === 'all' || e.muscleGroup === group) && normalise(e.name).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export function ExerciseFormSheet(props: {
  open: boolean;
  onClose: () => void;
  exercise?: LocalRow<'exercises'> | null;
  defaults?: Partial<LocalRow<'exercises'>>;
  onSaved?: (exercise: LocalRow<'exercises'>) => void;
}) {
  const initial: Values = props.exercise
    ? { ...props.exercise }
    : { name: '', muscleGroup: 'chest', equipment: 'barbell', trackingMode: 'weight_reps', notes: '', ...props.defaults };
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.exercise ? "Modifier l'exercice" : 'Nouvel exercice'}>
      <EntityForm
        key={props.exercise?.id ?? 'new'}
        fields={EXERCISE_FIELDS}
        initial={initial}
        onCancel={props.onClose}
        onSubmit={async (values) => {
          const saved = await saveRow('exercises', {
            ...(values as LocalRow<'exercises'>),
            isCustom: props.exercise ? props.exercise.isCustom : true,
          });
          props.onSaved?.(saved);
          props.onClose();
        }}
      />
    </Sheet>
  );
}

/** Panneau pour choisir un exercice dans la bibliothèque, ou en créer un sur-le-champ. */
export function ExercisePicker(props: { open: boolean; onClose: () => void; onPick: (exerciseId: string) => void; title?: string }) {
  const exercises = useRows('exercises');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [creating, setCreating] = useState(false);
  const results = useMemo(() => filterExercises(exercises ?? [], query, group), [exercises, query, group]);

  const pick = (id: string) => {
    props.onPick(id);
    setQuery('');
    props.onClose();
  };

  return (
    <>
      <Sheet open={props.open && !creating} onClose={props.onClose} title={props.title ?? 'Ajouter un exercice'}>
        <div className="stack">
          <div className="input-unit">
            <input
              type="search"
              className="input"
              placeholder="Rechercher un exercice"
              aria-label="Rechercher un exercice"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <span className="unit" aria-hidden>
              <Search size={16} />
            </span>
          </div>
          <Chips label="Groupe musculaire" options={GROUP_FILTERS} value={group} onChange={setGroup} />
          <div className="card flush">
            <div className="list">
              {results.map((exercise) => (
                <button key={exercise.id} type="button" className="list-item" onClick={() => pick(exercise.id)}>
                  <span className="list-item-main">
                    <span className="list-item-title">{exercise.name}</span>
                    <span className="list-item-sub">
                      {MUSCLE_GROUP_LABELS[exercise.muscleGroup as MuscleGroup]} · {EQUIPMENT_LABELS[exercise.equipment]}
                    </span>
                  </span>
                </button>
              ))}
              {results.length === 0 && (
                <Empty compact title="Aucun exercice trouvé">
                  Créez-le : il rejoindra votre bibliothèque.
                </Empty>
              )}
            </div>
          </div>
          <button type="button" className="btn subtle" onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden />
            {query.trim() ? `Créer « ${query.trim()} »` : 'Créer un exercice'}
          </button>
        </div>
      </Sheet>
      <ExerciseFormSheet
        open={creating}
        onClose={() => setCreating(false)}
        defaults={{ name: query.trim(), ...(group !== 'all' ? { muscleGroup: group as MuscleGroup } : {}) }}
        onSaved={(exercise) => pick(exercise.id)}
      />
    </>
  );
}

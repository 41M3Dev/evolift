import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { MUSCLE_GROUP_LABELS, WORKOUT_CATEGORIES, WORKOUT_CATEGORY_LABELS } from '@korvyxa/shared';
import { EntityForm } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, Empty, Loading, Page, Sheet } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRow, useRows, useRowsWhere } from '../../db/hooks.ts';
import { removeRow, saveMany, saveRow } from '../../db/repo.ts';
import { formatClock, formatNumber } from '../../lib/format.ts';
import { startWorkout } from './actions.ts';
import { ExercisePicker } from './ExercisePicker.tsx';

type Item = LocalRow<'template_exercises'>;

export default function TemplatePage() {
  const { id } = useParams();
  const template = useRow('workout_templates', id);
  const items = useRowsWhere('template_exercises', 'templateId', id);
  const exercises = useRows('exercises');
  const programs = useRows('programs');
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);

  if (template === undefined || !items || !exercises || !programs) return <Loading />;
  if (template === null) {
    return (
      <Page title="Séance type introuvable" back="/entrainement?onglet=programmes">
        <Empty title="Cette séance type n'existe plus" />
      </Page>
    );
  }

  const byId = new Map(exercises.map((e) => [e.id, e]));
  const sorted = [...items].sort((a, b) => a.position - b.position);

  const move = async (from: number, direction: -1 | 1) => {
    const to = from + direction;
    if (to < 0 || to >= sorted.length) return;
    const order = [...sorted];
    [order[from], order[to]] = [order[to]!, order[from]!];
    await saveMany(order.map((item, position) => ({ table: 'template_exercises' as const, row: { ...item, position } })));
  };

  const start = async () => {
    const workoutId = await startWorkout({ name: template.name, category: template.category, templateId: template.id });
    navigate(`/entrainement/seance/${workoutId}`);
  };

  const remove = async () => {
    if (await confirm({ title: 'Supprimer cette séance type ?', message: 'Les séances déjà réalisées sont conservées.', confirmLabel: 'Supprimer', danger: true })) {
      await removeRow('workout_templates', template.id);
      toast('Séance type supprimée.');
      navigate('/entrainement?onglet=programmes', { replace: true });
    }
  };

  return (
    <Page
      title={template.name}
      back="/entrainement?onglet=programmes"
      subtitle={`${WORKOUT_CATEGORY_LABELS[template.category]}${template.programId ? ` · ${programs.find((p) => p.id === template.programId)?.name ?? ''}` : ''}`}
      actions={
        <>
          <button type="button" className="btn ghost icon" aria-label="Modifier" onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden />
          </button>
          <button type="button" className="btn ghost icon" aria-label="Supprimer" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden />
          </button>
          <button type="button" className="btn primary" onClick={() => void start()} disabled={sorted.length === 0}>
            <Play size={18} aria-hidden /> Démarrer
          </button>
        </>
      }
    >
      {template.notes && <p className="secondary">{template.notes}</p>}
      {sorted.length === 0 ? (
        <Empty title="Aucun exercice">Ajoutez les exercices de cette séance avec leurs objectifs de séries et répétitions.</Empty>
      ) : (
        <Card flush>
          <div className="list">
            {sorted.map((item, i) => {
              const exercise = byId.get(item.exerciseId);
              return (
                <div key={item.id} className="list-item">
                  <button type="button" className="list-item-main" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => setEditingItem(item)}>
                    <span className="list-item-title">{exercise?.name ?? 'Exercice supprimé'}</span>
                    <span className="list-item-sub">
                      {item.targetSets} × {item.targetReps || '—'}
                      {item.targetWeightKg != null && ` · ${formatNumber(item.targetWeightKg, 2)} kg`}
                      {item.targetDurationSec != null && ` · ${formatClock(item.targetDurationSec)}`}
                      {item.restSec != null && ` · repos ${formatClock(item.restSec)}`}
                      {exercise && ` · ${MUSCLE_GROUP_LABELS[exercise.muscleGroup]}`}
                    </span>
                  </button>
                  <button type="button" className="btn ghost icon sm" aria-label="Monter" disabled={i === 0} onClick={() => void move(i, -1)}>
                    <ArrowUp size={16} aria-hidden />
                  </button>
                  <button type="button" className="btn ghost icon sm" aria-label="Descendre" disabled={i === sorted.length - 1} onClick={() => void move(i, 1)}>
                    <ArrowDown size={16} aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <button type="button" className="btn subtle block" onClick={() => setPicker(true)}>
        <Plus size={18} aria-hidden /> Ajouter un exercice
      </button>

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(exerciseId) =>
          void saveRow('template_exercises', {
            templateId: template.id,
            exerciseId,
            position: sorted.length ? sorted[sorted.length - 1]!.position + 1 : 0,
            targetSets: 3,
            targetReps: byId.get(exerciseId)?.trackingMode === 'duration' ? '' : '8-12',
          })
        }
      />

      <Sheet open={editingItem !== null} onClose={() => setEditingItem(null)} title={editingItem ? (byId.get(editingItem.exerciseId)?.name ?? 'Exercice') : ''}>
        {editingItem && (
          <EntityForm
            fields={[
              { name: 'targetSets', label: 'Séries', type: 'number', integer: true, required: true },
              { name: 'targetReps', label: 'Répétitions visées', type: 'text', hint: 'Ex. « 8-12 » ou « 10 ».' },
              { name: 'targetWeightKg', label: 'Charge de départ', type: 'number', unit: 'kg', hint: 'Remplacée par votre dernière charge si l’exercice a déjà été fait.' },
              { name: 'targetDurationSec', label: 'Durée visée', type: 'duration' },
              { name: 'restSec', label: 'Repos', type: 'duration' },
              { name: 'notes', label: 'Consignes', type: 'textarea' },
            ]}
            initial={{ ...editingItem }}
            onCancel={() => setEditingItem(null)}
            onDelete={async () => {
              await removeRow('template_exercises', editingItem.id);
              setEditingItem(null);
            }}
            onSubmit={async (values) => {
              await saveRow('template_exercises', { ...editingItem, ...values } as Item);
              setEditingItem(null);
            }}
          />
        )}
      </Sheet>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Séance type">
        <EntityForm
          fields={[
            { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
            { name: 'category', label: 'Catégorie', type: 'select', required: true, options: WORKOUT_CATEGORIES.map((value) => ({ value, label: WORKOUT_CATEGORY_LABELS[value] })) },
            { name: 'programId', label: 'Programme', type: 'select', options: programs.map((p) => ({ value: p.id, label: p.name })) },
            { name: 'notes', label: 'Notes', type: 'textarea' },
          ]}
          initial={{ ...template }}
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            await saveRow('workout_templates', { ...template, ...values } as LocalRow<'workout_templates'>);
            setEditing(false);
          }}
        />
      </Sheet>
    </Page>
  );
}

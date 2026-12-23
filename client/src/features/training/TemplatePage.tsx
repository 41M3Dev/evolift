import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, Dumbbell, ListOrdered, Pencil, Play, Plus, Timer, Trash2, Trophy } from 'lucide-react';
import { MUSCLE_GROUP_LABELS, WORKOUT_CATEGORIES, WORKOUT_CATEGORY_LABELS } from '@korvyxa/shared';
import { EntityForm } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { BackButton, Card, Empty, InfoChip, Loading, Page, Sheet } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRow, useRows, useRowsWhere, useSettings, useTraining } from '../../db/hooks.ts';
import { recordsOfWorkout } from '../../domain/training.ts';
import { useIsDesktop } from '../../lib/useIsDesktop.ts';
import { removeRow, saveMany, saveRow } from '../../db/repo.ts';
import { formatClock, formatDuration, formatNumber } from '../../lib/format.ts';
import { startWorkout } from './actions.ts';
import { ExercisePicker } from './ExercisePicker.tsx';

type Item = LocalRow<'template_exercises'>;

/** Photo de la séance : à déposer dans client/public/images/. Sans fichier, l'emplacement reste neutre. */
const SESSION_PHOTO = '/images/seance.jpg';
/**
 * Zone « Consignes » du formulaire d'exercice d'une séance type. Masquée pour l'instant : passer à `true` pour la
 * réafficher. Le champ `notes` reste dans les données et n'est jamais effacé (le formulaire repart de la ligne
 * existante), et les consignes déjà saisies restent visibles pendant la séance.
 */
const SHOW_EXERCISE_INSTRUCTIONS = false;
/** Temps moyen d'une série de travail, pour l'estimation de durée affichée. */
const SET_SECONDS = 45;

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
  const index = useTraining();
  const { settings } = useSettings();
  const isDesktop = useIsDesktop();

  useEffect(() => {
    if (template) document.title = `${template.name} · KORVYXA`;
  }, [template]);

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

  // Estimation affichée : séries × (temps de série + repos), sans rien enregistrer.
  const estimatedSec = sorted.reduce((total, item) => total + item.targetSets * (SET_SECONDS + (item.restSec ?? settings.restTimerSec)), 0);
  const records = index
    ? index.completed.filter((w) => w.templateId === template.id).reduce((total, w) => total + recordsOfWorkout(index, w.id).length, 0)
    : 0;
  const programName = template.programId ? programs.find((p) => p.id === template.programId)?.name : undefined;

  const remove = async () => {
    if (await confirm({ title: 'Supprimer cette séance type ?', message: 'Les séances déjà réalisées sont conservées.', confirmLabel: 'Supprimer', danger: true })) {
      await removeRow('workout_templates', template.id);
      toast('Séance type supprimée.');
      navigate('/entrainement?onglet=programmes', { replace: true });
    }
  };

  return (
    <div className={`page ${isDesktop ? '' : 'session-detail'}`}>
      {isDesktop ? (
        /* Ordinateur : en-tête d'origine (titre, sous-titre, actions), sans grande photo. */
        <header className="page-header">
          <div className="row tight grow">
            <BackButton fallback="/entrainement?onglet=programmes" />
            <div className="grow">
              <h1 tabIndex={-1}>{template.name}</h1>
              <p className="page-sub">
                {WORKOUT_CATEGORY_LABELS[template.category]}
                {programName ? ` · ${programName}` : ''}
              </p>
            </div>
          </div>
          <div className="row tight wrap">
            <InfoChip icon={ListOrdered}>
              {sorted.length} exercice{sorted.length > 1 ? 's' : ''}
            </InfoChip>
            {estimatedSec > 0 && <InfoChip icon={Timer}>≈ {formatDuration(estimatedSec)}</InfoChip>}
            <button type="button" className="btn icon" aria-label="Modifier la séance type" onClick={() => setEditing(true)}>
              <Pencil size={18} aria-hidden />
            </button>
            <button type="button" className="btn icon" aria-label="Supprimer la séance type" onClick={() => void remove()}>
              <Trash2 size={18} aria-hidden />
            </button>
            <button type="button" className="btn primary sm" onClick={() => void start()} disabled={sorted.length === 0}>
              <Play size={18} fill="currentColor" aria-hidden /> Démarrer la séance
            </button>
          </div>
        </header>
      ) : (
        <>
        <div className="session-hero" style={{ ['--photo' as string]: `url(${SESSION_PHOTO})` }}>
          <Dumbbell className="session-hero-icon" size={64} strokeWidth={1.2} aria-hidden />
          <div className="session-hero-bar">
            <BackButton fallback="/entrainement?onglet=programmes" />
            <span className="row tight">
              <button type="button" className="btn icon md" aria-label="Modifier la séance type" onClick={() => setEditing(true)}>
                <Pencil size={18} aria-hidden />
              </button>
              <button type="button" className="btn icon md" aria-label="Supprimer la séance type" onClick={() => void remove()}>
                <Trash2 size={18} aria-hidden />
              </button>
            </span>
          </div>
        </div>

        <section className="card xl session-card">
          <p className="card-sub">
            {WORKOUT_CATEGORY_LABELS[template.category]}
            {programName ? ` · ${programName}` : ''}
          </p>
          <h1 tabIndex={-1}>{template.name}</h1>
          <div className="row tight wrap">
            <InfoChip icon={ListOrdered}>
              {sorted.length} exercice{sorted.length > 1 ? 's' : ''}
            </InfoChip>
            {estimatedSec > 0 && <InfoChip icon={Timer}>≈ {formatDuration(estimatedSec)}</InfoChip>}
            <InfoChip icon={Trophy}>
              {records} record{records > 1 ? 's' : ''}
            </InfoChip>
          </div>
          <button type="button" className="btn primary block" onClick={() => void start()} disabled={sorted.length === 0}>
            <Play size={18} fill="currentColor" aria-hidden /> Démarrer la séance
          </button>
        </section>
        </>
      )}

      {template.notes && <p className="secondary">{template.notes}</p>}
      <h2 className="section-title">Exercices</h2>
      {sorted.length === 0 ? (
        <Empty title="Aucun exercice">Ajoutez les exercices de cette séance avec leurs objectifs de séries et répétitions.</Empty>
      ) : (
        <Card flush>
          <div className="list">
            {sorted.map((item, i) => {
              const exercise = byId.get(item.exerciseId);
              return (
                <div key={item.id} className="list-item">
                  <span className="list-icon num" aria-hidden>{i + 1}</span>
                  <button type="button" className="list-item-main" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, minHeight: 44 }} onClick={() => setEditingItem(item)}>
                    <span className="list-item-title">{exercise?.name ?? 'Exercice supprimé'}</span>
                    <span className="list-item-sub">
                      {item.targetSets} × {item.targetReps || '—'}
                      {item.targetWeightKg != null && ` · ${formatNumber(item.targetWeightKg, 2)} kg`}
                      {item.targetDurationSec != null && ` · ${formatClock(item.targetDurationSec)}`}
                      {item.restSec != null && ` · repos ${formatClock(item.restSec)}`}
                      {exercise && ` · ${MUSCLE_GROUP_LABELS[exercise.muscleGroup]}`}
                    </span>
                  </button>
                  <button type="button" className="btn ghost icon" aria-label={`Monter ${exercise?.name ?? 'l’exercice'}`} disabled={i === 0} onClick={() => void move(i, -1)}>
                    <ArrowUp size={16} aria-hidden />
                  </button>
                  <button type="button" className="btn ghost icon" aria-label={`Descendre ${exercise?.name ?? 'l’exercice'}`} disabled={i === sorted.length - 1} onClick={() => void move(i, 1)}>
                    <ArrowDown size={16} aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <button type="button" className="btn block" onClick={() => setPicker(true)}>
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
              // Masquées pour l'instant (voir SHOW_EXERCISE_INSTRUCTIONS) : la valeur existante est conservée à l'enregistrement.
              { name: 'notes', label: 'Consignes', type: 'textarea', visible: () => SHOW_EXERCISE_INSTRUCTIONS },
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
    </div>
  );
}

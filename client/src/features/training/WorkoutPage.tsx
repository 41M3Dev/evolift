// Saisie de séance en direct, pensée pour une utilisation à une main entre les séries : chaque série est une ligne de grands
// champs, le bouton de validation la valide et lance le minuteur de repos.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  EllipsisVertical,
  Flag,
  NotebookPen,
  Pencil,
  Plus,
  Save,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  MUSCLE_GROUP_LABELS,
  WORKOUT_CATEGORIES,
  WORKOUT_CATEGORY_LABELS,
  type TrackingMode,
} from '@korvyxa/shared';
import { EntityForm } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, DurationInput, Empty, Loading, NumberInput, Page, Sheet } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRow, useSettings, useTraining } from '../../db/hooks.ts';
import { patchRow, removeRow, saveRow } from '../../db/repo.ts';
import {
  RECORD_LABELS,
  RECORD_UNITS,
  entryMetrics,
  previousEntry,
  recordsOfWorkout,
  workoutMetrics,
  type SessionEntry,
} from '../../domain/training.ts';
import { formatRelativeDay } from '../../lib/dates.ts';
import { formatClock, formatNumber, formatVolume } from '../../lib/format.ts';
import { restTimer } from '../../lib/restTimer.ts';
import { addExerciseToWorkout, addSet, duplicateWorkout, finishWorkout, moveExercise, saveAsTemplate } from './actions.ts';
import { ExercisePicker } from './ExercisePicker.tsx';

type SetField = 'weightKg' | 'reps' | 'durationSec' | 'distanceM';

const COLUMNS: Record<TrackingMode, Array<{ field: SetField; label: string }>> = {
  weight_reps: [
    { field: 'weightKg', label: 'kg' },
    { field: 'reps', label: 'Reps' },
  ],
  reps: [{ field: 'reps', label: 'Reps' }],
  duration: [{ field: 'durationSec', label: 'Durée' }],
  weight_duration: [
    { field: 'weightKg', label: 'kg' },
    { field: 'durationSec', label: 'Durée' },
  ],
  weight_distance: [
    { field: 'weightKg', label: 'kg' },
    { field: 'distanceM', label: 'm' },
  ],
};

export function describeSet(set: LocalRow<'workout_sets'>, mode: TrackingMode): string {
  const parts: string[] = [];
  if (mode !== 'reps' && mode !== 'duration' && set.weightKg != null) parts.push(`${formatNumber(set.weightKg, 2)} kg`);
  if ((mode === 'weight_reps' || mode === 'reps') && set.reps != null) parts.push(`${set.reps}`);
  if ((mode === 'duration' || mode === 'weight_duration') && set.durationSec != null) parts.push(formatClock(set.durationSec));
  if (mode === 'weight_distance' && set.distanceM != null) parts.push(`${formatNumber(set.distanceM, 0)} m`);
  return parts.join(' × ') || '—';
}

function SetRow(props: {
  set: LocalRow<'workout_sets'>;
  index: number;
  mode: TrackingMode;
  previous?: LocalRow<'workout_sets'>;
  editable: boolean;
  restSec: number;
  onMore: () => void;
}) {
  const { set, mode } = props;
  const columns = COLUMNS[mode];
  const update = (patch: Partial<LocalRow<'workout_sets'>>) => void patchRow('workout_sets', set.id, patch);
  const toggle = () => {
    const completed = !set.completed;
    update({ completed });
    if (completed && props.restSec > 0) restTimer.start(props.restSec);
  };
  return (
    <div className={`set-grid set-row ${set.completed ? 'done' : ''}`} style={{ ['--cols' as string]: columns.length }}>
      <button
        type="button"
        className={`set-index ${set.isWarmup ? 'warmup' : ''}`}
        onClick={props.onMore}
        aria-label={`Série ${props.index + 1}${set.isWarmup ? ' (échauffement)' : ''} : options`}
      >
        {set.isWarmup ? 'É' : props.index + 1}
      </button>
      {columns.map(({ field, label }) =>
        field === 'durationSec' ? (
          <DurationInput
            key={field}
            className="set-input"
            value={set.durationSec}
            onChange={(v) => update({ durationSec: v })}
            placeholder={props.previous?.durationSec != null ? formatClock(props.previous.durationSec) : '0:00'}
            ariaLabel={`Série ${props.index + 1} : durée`}
          />
        ) : (
          <NumberInput
            key={field}
            className="set-input"
            value={set[field]}
            integer={field === 'reps'}
            onChange={(v) => update({ [field]: v })}
            placeholder={props.previous?.[field] != null ? formatNumber(props.previous[field], 2) : '0'}
            ariaLabel={`Série ${props.index + 1} : ${label}`}
          />
        ),
      )}
      <button
        type="button"
        className="set-check"
        aria-pressed={set.completed}
        aria-label={set.completed ? `Série ${props.index + 1} validée` : `Valider la série ${props.index + 1}`}
        onClick={toggle}
        disabled={!props.editable && !set.completed}
      >
        <Check size={20} strokeWidth={2.5} aria-hidden />
      </button>
      <span aria-hidden />
    </div>
  );
}

function ExerciseBlock(props: {
  entry: SessionEntry;
  previous: SessionEntry | null;
  defaultRest: number;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: -1 | 1) => void;
  editable: boolean;
}) {
  const { entry, previous } = props;
  const confirm = useConfirm();
  const [menu, setMenu] = useState(false);
  const [setMenuFor, setSetMenuFor] = useState<LocalRow<'workout_sets'> | null>(null);
  const [notes, setNotes] = useState(false);
  const mode = entry.exercise.trackingMode;
  const columns = COLUMNS[mode];
  const metrics = entryMetrics(entry);
  const restSec = entry.item.restSec ?? props.defaultRest;
  const prevSets = previous?.workSets ?? [];

  const removeExercise = async () => {
    setMenu(false);
    if (await confirm({ title: `Retirer « ${entry.exercise.name} » ?`, message: 'Ses séries seront supprimées.', confirmLabel: 'Retirer', danger: true })) {
      await removeRow('workout_exercises', entry.item.id);
    }
  };

  return (
    <Card>
      <div className="card-head">
        <div className="grow">
          <Link to={`/entrainement/exercice/${entry.exercise.id}`} className="card-title">
            {entry.exercise.name}
          </Link>
          <p className="card-sub">
            {MUSCLE_GROUP_LABELS[entry.exercise.muscleGroup]}
            {previous && ` · Dernière fois (${formatRelativeDay(previous.workout.date)}) : ${previous.workSets.map((s) => describeSet(s, mode)).join(', ') || '—'}`}
          </p>
        </div>
        <button type="button" className="btn ghost icon sm" aria-label={`Options de ${entry.exercise.name}`} onClick={() => setMenu(true)}>
          <EllipsisVertical size={18} aria-hidden />
        </button>
      </div>

      <div className="stack tight">
        <div className="set-grid head" style={{ ['--cols' as string]: columns.length }} aria-hidden>
          <span>Série</span>
          {columns.map((c) => (
            <span key={c.field}>{c.label}</span>
          ))}
          <span>OK</span>
          <span />
        </div>
        {entry.sets.map((set, i) => (
          <SetRow
            key={set.id}
            set={set}
            index={i}
            mode={mode}
            previous={prevSets[i]}
            editable={props.editable}
            restSec={restSec}
            onMore={() => setSetMenuFor(set)}
          />
        ))}
        {entry.sets.length === 0 && <p className="small muted">Aucune série.</p>}
        <div className="spread">
          <button type="button" className="btn subtle sm" onClick={() => void addSet(entry)}>
            <Plus size={16} aria-hidden />
            Série
          </button>
          <span className="small muted num">
            {metrics.volume > 0 && `${formatNumber(metrics.volume, 0)} kg · `}
            Repos {formatClock(restSec)}
          </span>
        </div>
        {entry.item.notes && <p className="small secondary">{entry.item.notes}</p>}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={entry.exercise.name}>
        <div className="stack tight">
          <button type="button" className="btn subtle block" disabled={props.isFirst} onClick={() => { props.onMove(-1); setMenu(false); }}>
            <ArrowUp size={18} aria-hidden /> Monter
          </button>
          <button type="button" className="btn subtle block" disabled={props.isLast} onClick={() => { props.onMove(1); setMenu(false); }}>
            <ArrowDown size={18} aria-hidden /> Descendre
          </button>
          <button type="button" className="btn subtle block" onClick={() => { setMenu(false); setNotes(true); }}>
            <NotebookPen size={18} aria-hidden /> Repos, ressenti et notes
          </button>
          <button type="button" className="btn danger block" onClick={() => void removeExercise()}>
            <Trash2 size={18} aria-hidden /> Retirer de la séance
          </button>
        </div>
      </Sheet>

      <Sheet open={notes} onClose={() => setNotes(false)} title={entry.exercise.name}>
        <EntityForm
          fields={[
            { name: 'restSec', label: 'Temps de repos', type: 'duration', hint: `Par défaut : ${formatClock(props.defaultRest)}` },
            { name: 'rpe', label: 'Difficulté ressentie (RPE 1–10)', type: 'number' },
            { name: 'notes', label: 'Commentaires', type: 'textarea' },
          ]}
          initial={{ restSec: entry.item.restSec, rpe: entry.item.rpe, notes: entry.item.notes }}
          onCancel={() => setNotes(false)}
          onSubmit={async (values) => {
            await saveRow('workout_exercises', { ...entry.item, ...values } as LocalRow<'workout_exercises'>);
            setNotes(false);
          }}
        />
      </Sheet>

      <Sheet open={setMenuFor !== null} onClose={() => setSetMenuFor(null)} title="Série">
        {setMenuFor && (
          <div className="stack">
            <label className="switch">
              <span>Série d'échauffement (exclue des statistiques)</span>
              <input
                type="checkbox"
                checked={setMenuFor.isWarmup}
                onChange={(e) => {
                  void patchRow('workout_sets', setMenuFor.id, { isWarmup: e.target.checked });
                  setSetMenuFor({ ...setMenuFor, isWarmup: e.target.checked });
                }}
              />
            </label>
            <div className="field">
              <span className="field-label">Ressenti de la série (RPE 1–10)</span>
              <NumberInput
                value={setMenuFor.rpe}
                onChange={(v) => {
                  void patchRow('workout_sets', setMenuFor.id, { rpe: v });
                  setSetMenuFor({ ...setMenuFor, rpe: v });
                }}
                ariaLabel="RPE de la série"
              />
            </div>
            <button
              type="button"
              className="btn danger block"
              onClick={() => {
                void removeRow('workout_sets', setMenuFor.id);
                setSetMenuFor(null);
              }}
            >
              <Trash2 size={18} aria-hidden /> Supprimer la série
            </button>
          </div>
        )}
      </Sheet>
    </Card>
  );
}

function elapsedMinutes(workout: LocalRow<'workouts'>): number | null {
  if (!workout.startedAt) return null;
  return Math.max(1, Math.round((Date.now() - new Date(workout.startedAt).getTime()) / 60_000));
}

export default function WorkoutPage() {
  const { id } = useParams();
  const workout = useRow('workouts', id);
  const index = useTraining();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [picker, setPicker] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [templating, setTemplating] = useState(false);

  const entries = useMemo(() => (index && id ? (index.byWorkout.get(id) ?? []) : []), [index, id]);

  if (workout === undefined || !index) return <Loading />;
  if (workout === null) {
    return (
      <Page title="Séance introuvable" back="/entrainement">
        <Empty title="Cette séance n'existe plus">Elle a peut-être été supprimée sur un autre appareil.</Empty>
      </Page>
    );
  }

  const inProgress = workout.status === 'in_progress';
  const metrics = workoutMetrics(index, workout.id);
  const records = inProgress ? [] : recordsOfWorkout(index, workout.id);
  const volume = formatVolume(metrics.volume);

  const remove = async () => {
    if (await confirm({ title: 'Supprimer cette séance ?', message: 'Les exercices et séries enregistrés seront supprimés.', confirmLabel: 'Supprimer', danger: true })) {
      await removeRow('workouts', workout.id);
      restTimer.stop();
      toast('Séance supprimée.');
      navigate('/entrainement', { replace: true });
    }
  };

  const duplicate = async () => {
    const newId = await duplicateWorkout(workout.id);
    if (newId) {
      toast('Séance dupliquée pour aujourd’hui.');
      navigate(`/entrainement/seance/${newId}`);
    }
  };

  return (
    <Page
      title={workout.name}
      back="/entrainement"
      subtitle={
        <>
          {formatRelativeDay(workout.date)} · {WORKOUT_CATEGORY_LABELS[workout.category]}
          {inProgress ? ' · en cours' : metrics.durationMin != null ? ` · ${formatNumber(metrics.durationMin, 0)} min` : ''}
        </>
      }
      actions={
        <>
          <button type="button" className="btn ghost icon" aria-label="Modifier les informations" onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden />
          </button>
          {!inProgress && (
            <button type="button" className="btn ghost icon" aria-label="Refaire cette séance aujourd'hui" title="Dupliquer" onClick={() => void duplicate()}>
              <Copy size={18} aria-hidden />
            </button>
          )}
          <button type="button" className="btn ghost icon" aria-label="Enregistrer comme modèle" title="Enregistrer comme modèle" onClick={() => setTemplating(true)}>
            <Save size={18} aria-hidden />
          </button>
          <button type="button" className="btn ghost icon" aria-label="Supprimer la séance" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden />
          </button>
        </>
      }
    >
      <div className="grid" style={{ ['--min' as string]: '130px' }}>
        <div className="card stat">
          <span className="stat-label">Volume</span>
          <span className="stat-value num">
            {volume.value}
            <span className="unit">{volume.unit}</span>
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">Séries validées</span>
          <span className="stat-value num">{metrics.setCount}</span>
        </div>
        <div className="card stat">
          <span className="stat-label">Exercices</span>
          <span className="stat-value num">{metrics.exerciseCount}</span>
        </div>
      </div>

      {records.length > 0 && (
        <Card title="Records battus" action={<Trophy size={20} aria-hidden style={{ color: 'var(--warning)' }} />}>
          <div className="stack tight">
            {records.map((r) => (
              <div key={`${r.exerciseId}-${r.type}`} className="kv">
                <span>
                  {r.exerciseName} · {RECORD_LABELS[r.type]}
                </span>
                <span>
                  <strong>
                    {r.type === 'duration' ? formatClock(r.value) : formatNumber(r.value, 1)} {r.type === 'duration' ? '' : RECORD_UNITS[r.type]}
                  </strong>
                  {r.previous != null && (
                    <span className="muted small"> (avant : {r.type === 'duration' ? formatClock(r.previous) : formatNumber(r.previous, 1)})</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {entries.map((entry, i) => (
        <ExerciseBlock
          key={entry.item.id}
          entry={entry}
          previous={previousEntry(index, entry.exercise.id, workout)}
          defaultRest={settings.restTimerSec}
          isFirst={i === 0}
          isLast={i === entries.length - 1}
          onMove={(direction) => void moveExercise(entries, i, direction)}
          editable
        />
      ))}

      {entries.length === 0 && (
        <Empty title="Séance vide">Ajoutez un premier exercice pour commencer à enregistrer vos séries.</Empty>
      )}

      <button type="button" className="btn subtle block" onClick={() => setPicker(true)}>
        <Plus size={18} aria-hidden />
        Ajouter un exercice
      </button>

      {inProgress && (
        <button type="button" className="btn primary block" onClick={() => setFinishing(true)}>
          <Flag size={18} aria-hidden />
          Terminer la séance
        </button>
      )}

      {workout.notes && !inProgress && (
        <Card title="Notes">
          <p className="secondary" style={{ whiteSpace: 'pre-wrap' }}>
            {workout.notes}
          </p>
        </Card>
      )}

      <ExercisePicker open={picker} onClose={() => setPicker(false)} onPick={(exerciseId) => void addExerciseToWorkout(workout.id, exerciseId)} />

      <Sheet open={finishing} onClose={() => setFinishing(false)} title="Terminer la séance">
        <EntityForm
          fields={[
            { name: 'durationMin', label: 'Durée', type: 'number', unit: 'min', integer: true },
            { name: 'rpe', label: 'Difficulté globale (RPE 1–10)', type: 'number' },
            { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Sensations, douleurs, ce qu’il faudra ajuster…' },
          ]}
          initial={{ durationMin: workout.durationMin ?? elapsedMinutes(workout), rpe: workout.rpe, notes: workout.notes }}
          submitLabel="Terminer"
          onCancel={() => setFinishing(false)}
          onSubmit={async (values) => {
            const unchecked = entries.reduce((n, e) => n + e.sets.filter((s) => !s.completed).length, 0);
            if (unchecked > 0) {
              const ok = await confirm({
                title: `${unchecked} série${unchecked > 1 ? 's' : ''} non validée${unchecked > 1 ? 's' : ''}`,
                message: 'Les séries non cochées seront supprimées : elles ne comptent pas dans vos statistiques.',
                confirmLabel: 'Terminer quand même',
              });
              if (!ok) return;
            }
            await finishWorkout(workout, entries, {
              durationMin: (values.durationMin as number | null) ?? null,
              rpe: (values.rpe as number | null) ?? null,
              notes: (values.notes as string) ?? '',
            });
            restTimer.stop();
            setFinishing(false);
            toast('Séance enregistrée.');
          }}
        >
          {() => (
            <p className="small muted">
              Les séries non validées seront retirées. Les statistiques ne prennent en compte que les séries cochées hors échauffement.
            </p>
          )}
        </EntityForm>
      </Sheet>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Informations de la séance">
        <EntityForm
          fields={[
            { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
            { name: 'category', label: 'Catégorie', type: 'select', required: true, options: WORKOUT_CATEGORIES.map((value) => ({ value, label: WORKOUT_CATEGORY_LABELS[value] })) },
            { name: 'date', label: 'Date', type: 'date', required: true },
            { name: 'durationMin', label: 'Durée', type: 'number', unit: 'min', integer: true, visible: () => !inProgress },
            { name: 'rpe', label: 'Difficulté (RPE 1–10)', type: 'number', visible: () => !inProgress },
            { name: 'notes', label: 'Notes', type: 'textarea' },
          ]}
          initial={{ ...workout }}
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            await saveRow('workouts', { ...workout, ...values } as LocalRow<'workouts'>);
            setEditing(false);
          }}
        />
      </Sheet>

      <Sheet open={templating} onClose={() => setTemplating(false)} title="Enregistrer comme modèle">
        <EntityForm
          fields={[{ name: 'name', label: 'Nom du modèle', type: 'text', required: true, full: true }]}
          initial={{ name: workout.name }}
          onCancel={() => setTemplating(false)}
          submitLabel="Créer le modèle"
          onSubmit={async (values) => {
            if (entries.length === 0) throw new Error('Ajoutez au moins un exercice avant de créer un modèle.');
            const templateId = await saveAsTemplate(workout, entries, String(values.name));
            setTemplating(false);
            toast('Modèle créé.', { action: { label: 'Voir', run: () => navigate(`/entrainement/modele/${templateId}`) } });
          }}
        />
      </Sheet>
    </Page>
  );
}
